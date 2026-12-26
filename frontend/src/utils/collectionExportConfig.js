import {
  getLoanCollections,
  getLoanCollectionReceipts
} from '../services/api'

import {
  fetchAllPages,
  moneyValue,
  sumMoney
} from './moduleExport'

export async function loadCollectionReport(query, filter) {
  const accounts = await fetchAllPages(
    (limit, offset) => getLoanCollections(limit, offset),
    'loan_id',
    25
  )

  const needle = query.trim().toLowerCase()

  const matching = accounts.filter(row =>
    (filter === 'ALL' || row.status === filter) &&
    [
      row.record_code,
      row.customer_name,
      row.customer_code,
      row.product
    ].join(' ').toLowerCase().includes(needle)
  )

  if (!matching.length) {
    throw new Error('No matching collection accounts.')
  }

  if (matching.some(row => row.status === 'REVIEW_REQUIRED')) {
    throw new Error(
      'Selected accounts require financial review before export.'
    )
  }

  const accountRows = []
  const receiptRows = []
  const receipts = []
  const receiptIds = new Set()

  for (const loan of matching) {
    const history = await fetchAllPages(
      (limit, offset) =>
        getLoanCollectionReceipts(
          loan.loan_id, limit, offset
        ),
      'receipt_id',
      25
    )

    const received = sumMoney(
      history.map(row => row.amount_received)
    )

    if (received !== moneyValue(loan.total_received)) {
      throw new Error(
        'Receipt reconciliation failed for ' +
        loan.record_code + '. Refresh and retry.'
      )
    }

    if (
      sumMoney([
        loan.total_received,
        loan.outstanding
      ]) !== moneyValue(loan.total_payable)
    ) {
      throw new Error(
        'Outstanding balance mismatch: ' +
        loan.record_code
      )
    }

    accountRows.push([
      loan.record_code,
      loan.customer_code,
      loan.customer_name,
      loan.product,
      moneyValue(loan.total_payable),
      moneyValue(loan.total_received),
      moneyValue(loan.outstanding),
      loan.status,
      history.length
    ])

    for (const row of history) {
      const receiptId = String(row.receipt_id)

      if (receiptIds.has(receiptId)) {
        throw new Error('Duplicate receipt detected.')
      }

      receiptIds.add(receiptId)

      if (
        sumMoney([
          row.principal_received,
          row.interest_received
        ]) !== moneyValue(row.amount_received)
      ) {
        throw new Error(
          'Invalid receipt allocation: ' +
          row.receipt_no
        )
      }

      receipts.push(row)

      receiptRows.push([
        row.receipt_no,
        loan.record_code,
        loan.customer_name,
        row.installment_no,
        String(row.receipt_date || '').slice(0, 10),
        moneyValue(row.principal_received),
        moneyValue(row.interest_received),
        moneyValue(row.amount_received),
        row.payment_mode,
        row.transaction_reference || '',
        row.received_by_name || '',
        row.remarks || ''
      ])
    }
  }

  const totalScheduled = sumMoney(
    matching.map(row => row.total_payable)
  )

  const totalReceived = sumMoney(
    receipts.map(row => row.amount_received)
  )

  const totalOutstanding = sumMoney(
    matching.map(row => row.outstanding)
  )

  return {
    title: 'Loan Collections',
    filters:
      'Status: ' + filter +
      ' | Search: ' + (query || 'All'),

    sections: [
      {
        name: 'Summary',
        headers: ['Metric', 'Value'],
        money: [1],
        rows: [
          ['Matching loan accounts',
            String(matching.length)],

          ['Outstanding accounts',
            String(matching.filter(
              row => row.status === 'OUTSTANDING'
            ).length)],

          ['Fully paid accounts',
            String(matching.filter(
              row => row.status === 'FULLY_PAID'
            ).length)],

          ['Total receipts',
            String(receipts.length)],

          ['Total scheduled', totalScheduled],

          ['Principal received',
            sumMoney(receipts.map(
              row => row.principal_received
            ))],

          ['Interest received',
            sumMoney(receipts.map(
              row => row.interest_received
            ))],

          ['Total received', totalReceived],

          ['Total outstanding', totalOutstanding]
        ]
      },
      {
        name: 'Loan Accounts',
        headers: [
          'Loan ID',
          'Customer ID',
          'Customer Name',
          'Loan Product',
          'Total Scheduled',
          'Received',
          'Outstanding',
          'Collection Status',
          'Receipts'
        ],
        money: [4, 5, 6],
        rows: accountRows
      },
      {
        name: 'Receipt History',
        headers: [
          'Receipt ID',
          'Loan ID',
          'Customer',
          'Installment',
          'Receipt Date',
          'Principal',
          'Interest',
          'Amount Received',
          'Payment Mode',
          'Reference',
          'Recorded By',
          'Remarks'
        ],
        money: [5, 6, 7],
        rows: receiptRows
      }
    ]
  }
}
