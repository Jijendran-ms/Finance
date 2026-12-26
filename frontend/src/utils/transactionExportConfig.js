import {getTransactions} from '../services/api'

import {
  fetchAllPages,
  moneyValue,
  sumMoney
} from './moduleExport'

function paise(value) {
  const text = String(value)

  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) {
    throw new Error('Invalid transaction amount.')
  }

  const negative = text.startsWith('-')

  const [whole, fraction = ''] =
    text.replace(/^-/, '').split('.')

  const amount =
    BigInt(whole) * 100n +
    BigInt(fraction.padEnd(2, '0'))

  return negative ? -amount : amount
}

function decimal(value) {
  const negative = value < 0n
  const absolute = negative ? -value : value

  return (negative ? '-' : '') +
    String(absolute / 100n) + '.' +
    String(absolute % 100n).padStart(2, '0')
}

export async function loadTransactionReport(filters) {
  let summary = null

  const items = await fetchAllPages(
    async (limit, offset) => {
      const result = await getTransactions({
        ...filters,
        limit,
        offset
      })

      if (!result.summary) {
        throw new Error('Transaction summary unavailable.')
      }

      if (
        summary &&
        JSON.stringify(summary) !==
        JSON.stringify(result.summary)
      ) {
        throw new Error(
          'Transactions changed during export. Retry.'
        )
      }

      summary = result.summary

      return result
    },
    'transaction_id',
    25
  )

  if (!items.length) {
    throw new Error('No matching transactions.')
  }

  const inflows = items.filter(
    row => row.direction === 'INFLOW'
  )

  const outflows = items.filter(
    row => row.direction === 'OUTFLOW'
  )

  const expenses = items.filter(
    row => row.transaction_type === 'EXPENSE'
  )

  const disbursements = items.filter(
    row => row.transaction_type === 'LOAN_DISBURSEMENT'
  )

  const collections = items.filter(
    row => row.transaction_type === 'LOAN_COLLECTION'
  )

  for (const row of items) {
    if (
      !['INFLOW', 'OUTFLOW'].includes(row.direction) ||
      paise(row.amount) < 0n
    ) {
      throw new Error(
        'Invalid transaction: ' + row.transaction_id
      )
    }
  }

  const totalInflow = sumMoney(
    inflows.map(row => row.amount)
  )

  const totalOutflow = sumMoney(
    outflows.map(row => row.amount)
  )

  const totalExpenses = sumMoney(
    expenses.map(row => row.amount)
  )

  const totalDisbursements = sumMoney(
    disbursements.map(row => row.amount)
  )

  const principalReceived = sumMoney(
    items.map(row => row.principal_received)
  )

  const interestReceived = sumMoney(
    items.map(row => row.interest_received)
  )

  const processingFees = sumMoney(
    items.map(row => row.processing_fee)
  )

  const netCashFlow = decimal(
    paise(totalInflow) - paise(totalOutflow)
  )

  const checks = {
    total_inflow: totalInflow,
    total_outflow: totalOutflow,
    total_expenses: totalExpenses,
    total_disbursements: totalDisbursements,
    principal_received: principalReceived,
    interest_received: interestReceived,
    processing_fee: processingFees,
    net_cash_flow: netCashFlow
  }

  for (const [key, value] of Object.entries(checks)) {
    if (paise(summary[key]) !== paise(value)) {
      throw new Error(
        'Transaction reconciliation failed: ' + key
      )
    }
  }

  if (Number(summary.total) !== items.length) {
    throw new Error('Transaction count mismatch.')
  }

  return {
    title: 'Transactions and Cash Flow',

    filters:
      'Type: ' + (filters.direction || 'ALL') +
      ' | Search: ' + (filters.search || 'All') +
      ' | From: ' + (filters.from || 'All') +
      ' | To: ' + (filters.to || 'All'),

    sections: [
      {
        name: 'Summary',
        headers: ['Metric', 'Value'],
        money: [1],
        rows: [
          ['Total transactions', String(items.length)],
          ['Total inflow', totalInflow],
          ['Total outflow', totalOutflow],
          ['Net loan disbursements', totalDisbursements],
          ['Total expenses', totalExpenses],
          ['Principal received', principalReceived],
          ['Interest received', interestReceived],
          ['Processing fees withheld', processingFees],
          ['Net cash flow', Number(netCashFlow)]
        ]
      },
      {
        name: 'Transaction Analysis',
        headers: [
          'Transaction Type',
          'Count',
          'Inflow',
          'Outflow'
        ],
        money: [2, 3],
        rows: [
          [
            'Loan Collections',
            collections.length,
            sumMoney(collections.map(row => row.amount)),
            0
          ],
          [
            'Loan Disbursements',
            disbursements.length,
            0,
            totalDisbursements
          ],
          [
            'Expenses',
            expenses.length,
            0,
            totalExpenses
          ],
          [
            'Total',
            items.length,
            totalInflow,
            totalOutflow
          ]
        ]
      },
      {
        name: 'Transaction History',
        headers: [
          'Transaction ID',
          'Date',
          'Customer / Category',
          'Loan ID',
          'Transaction Type',
          'Direction',
          'Inflow',
          'Outflow',
          'Principal Received',
          'Interest Received',
          'Processing Fee',
          'Payment Mode',
          'Reference',
          'Recorded By'
        ],
        money: [6, 7, 8, 9, 10],
        rows: items.map(row => [
          row.transaction_id,
          row.transaction_date,
          row.customer_name || '',
          row.record_code || '',
          row.transaction_type,
          row.direction,

          row.direction === 'INFLOW'
            ? moneyValue(row.amount) : 0,

          row.direction === 'OUTFLOW'
            ? moneyValue(row.amount) : 0,

          moneyValue(row.principal_received),
          moneyValue(row.interest_received),
          moneyValue(row.processing_fee),
          row.payment_mode || '',
          row.transaction_reference || '',
          row.recorded_by || ''
        ])
      }
    ]
  }
}
