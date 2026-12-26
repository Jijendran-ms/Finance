import {getDuePayments} from '../services/api'

import {
  fetchAllPages,
  moneyValue,
  sumMoney
} from './moduleExport'

export async function loadDuePaymentReport(filters) {
  let serverDate = ''

  const items = await fetchAllPages(
    async (limit, offset) => {
      const result = await getDuePayments({
        ...filters,
        limit,
        offset
      })

      if (!result.server_date) {
        throw new Error('Missing server date.')
      }

      if (serverDate && serverDate !== result.server_date) {
        throw new Error(
          'Reporting date changed. Please retry.'
        )
      }

      serverDate = result.server_date

      return result
    },
    'installment_id',
    25
  )

  if (!items.length) {
    throw new Error('No matching due payment records.')
  }

  if (items.some(row =>
    row.due_status === 'REVIEW_REQUIRED' ||
    row.payment_status === 'REVIEW_REQUIRED'
  )) {
    throw new Error(
      'Selected installments require financial review.'
    )
  }

  for (const row of items) {
    if (
      sumMoney([
        row.paid_amount,
        row.outstanding_amount
      ]) !== moneyValue(row.total_due)
    ) {
      throw new Error(
        'Balance mismatch for ' + row.record_code
      )
    }
  }

  const totalDue = sumMoney(
    items.map(row => row.total_due)
  )

  const totalPaid = sumMoney(
    items.map(row => row.paid_amount)
  )

  const totalOutstanding = sumMoney(
    items.map(row => row.outstanding_amount)
  )

  const statuses = [
    ['DUE_TODAY', "Today's Due"],
    ['UPCOMING', 'Upcoming Due'],
    ['OVERDUE', 'Overdue'],
    ['PAID', 'Paid']
  ]

  const statusRows = statuses.map(([key, label]) => {
    const matching = items.filter(
      row => row.due_status === key
    )

    return [
      label,
      matching.length,
      sumMoney(matching.map(row => row.total_due)),
      sumMoney(matching.map(row => row.paid_amount)),
      sumMoney(
        matching.map(row => row.outstanding_amount)
      )
    ]
  })

  const overdue = items.filter(
    row => row.due_status === 'OVERDUE'
  )

  const agingRows = [
    '1-7', '8-30', '31-60', '61-90', '90+'
  ].map(bucket => {
    const matching = overdue.filter(
      row => row.aging_bucket === bucket
    )

    return [
      bucket + ' days',
      matching.length,
      sumMoney(
        matching.map(row => row.outstanding_amount)
      )
    ]
  })

  const agingTotal = sumMoney(
    agingRows.map(row => row[2])
  )

  const overdueTotal = sumMoney(
    overdue.map(row => row.outstanding_amount)
  )

  if (agingTotal !== overdueTotal) {
    throw new Error('Overdue aging reconciliation failed.')
  }

  return {
    title: 'Due Payments and Overdue Tracking',

    filters:
      'As of: ' + serverDate +
      ' | Status: ' + (filters.status || 'ALL') +
      ' | Search: ' + (filters.search || 'All') +
      ' | From: ' + (filters.from || 'All') +
      ' | To: ' + (filters.to || 'All'),

    sections: [
      {
        name: 'Summary',
        headers: ['Metric', 'Value'],
        money: [1],
        rows: [
          ['Total installments', String(items.length)],
          ['Paid installments', String(
            items.filter(
              row => row.due_status === 'PAID'
            ).length
          )],
          ['Overdue installments', String(overdue.length)],
          ['Total scheduled amount', totalDue],
          ['Total paid amount', totalPaid],
          ['Total outstanding', totalOutstanding],
          ['Total overdue', overdueTotal]
        ]
      },
      {
        name: 'Payment Status',
        headers: [
          'Status',
          'Installments',
          'Scheduled Amount',
          'Paid Amount',
          'Outstanding'
        ],
        money: [2, 3, 4],
        rows: statusRows
      },
      {
        name: 'Overdue Aging',
        headers: [
          'Aging Period',
          'Installments',
          'Outstanding Amount'
        ],
        money: [2],
        rows: agingRows
      },
      {
        name: 'Installment Details',
        headers: [
          'Loan ID',
          'Customer ID',
          'Customer Name',
          'Loan Product',
          'Installment No',
          'Due Date',
          'Due Amount',
          'Paid Amount',
          'Outstanding',
          'Overdue Days',
          'Aging Bucket',
          'Due Status',
          'Payment Status'
        ],
        money: [6, 7, 8],
        rows: items.map(row => [
          row.record_code,
          row.customer_code,
          row.customer_name,
          row.product,
          row.installment_no,
          row.due_date,
          moneyValue(row.total_due),
          moneyValue(row.paid_amount),
          moneyValue(row.outstanding_amount),
          row.overdue_days ?? 0,
          row.aging_bucket || '-',
          row.due_status,
          row.payment_status
        ])
      }
    ]
  }
}
