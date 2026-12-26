import {getExpenses} from '../services/api'

import {
  fetchAllPages,
  moneyValue,
  sumMoney
} from './moduleExport'

export async function loadExpenseReport(filters) {
  let summary = null

  const items = await fetchAllPages(
    async (limit, offset) => {
      const result = await getExpenses({
        ...filters,
        limit,
        offset
      })

      if (!result.summary) {
        throw new Error('Expense summary unavailable.')
      }

      if (
        summary &&
        JSON.stringify(summary) !==
        JSON.stringify(result.summary)
      ) {
        throw new Error(
          'Expenses changed during export. Please retry.'
        )
      }

      summary = result.summary

      return result
    },
    'id',
    25
  )

  if (!items.length) {
    throw new Error('No matching expense records.')
  }

  for (const row of items) {
    if (
      !['ACTIVE', 'CANCELLED'].includes(row.status) ||
      moneyValue(row.amount) <= 0 ||
      !['CASH', 'UPI', 'BANK_TRANSFER',
        'CHEQUE', 'OTHER'].includes(row.payment_mode)
    ) {
      throw new Error(
        'Invalid expense record: ' + row.expense_code
      )
    }
  }

  const active = items.filter(
    row => row.status === 'ACTIVE'
  )

  const cancelled = items.filter(
    row => row.status === 'CANCELLED'
  )

  const cash = active.filter(
    row => row.payment_mode === 'CASH'
  )

  const nonCash = active.filter(
    row => row.payment_mode !== 'CASH'
  )

  const totalExpenses = sumMoney(
    active.map(row => row.amount)
  )

  const cashExpenses = sumMoney(
    cash.map(row => row.amount)
  )

  const nonCashExpenses = sumMoney(
    nonCash.map(row => row.amount)
  )

  const cancelledAmount = sumMoney(
    cancelled.map(row => row.amount)
  )

  const checks = {
    total_expenses: totalExpenses,
    cash_expenses: cashExpenses,
    non_cash_expenses: nonCashExpenses
  }

  for (const [key, value] of Object.entries(checks)) {
    if (moneyValue(summary[key]) !== value) {
      throw new Error(
        'Expense reconciliation failed: ' + key
      )
    }
  }

  if (
    Number(summary.total) !== items.length ||
    Number(summary.active_count) !== active.length ||
    Number(summary.cancelled_count) !== cancelled.length
  ) {
    throw new Error('Expense count reconciliation failed.')
  }

  const categories = [
    ...new Set(items.map(row => row.category_name))
  ].sort((a, b) => a.localeCompare(b))

  const categoryRows = categories.map(category => {
    const matching = active.filter(
      row => row.category_name === category
    )

    const cancelledRows = cancelled.filter(
      row => row.category_name === category
    )

    return [
      category,
      matching.length,

      sumMoney(
        matching.filter(
          row => row.payment_mode === 'CASH'
        ).map(row => row.amount)
      ),

      sumMoney(
        matching.filter(
          row => row.payment_mode !== 'CASH'
        ).map(row => row.amount)
      ),

      sumMoney(matching.map(row => row.amount)),

      cancelledRows.length,

      sumMoney(cancelledRows.map(row => row.amount))
    ]
  })

  if (
    sumMoney(categoryRows.map(row => row[4])) !==
    totalExpenses
  ) {
    throw new Error('Category total reconciliation failed.')
  }

  return {
    title: 'Expenses and Operational Expenditure',

    filters:
      'Status: ' + (filters.status || 'ALL') +
      ' | Search: ' + (filters.search || 'All') +
      ' | From: ' + (filters.from || 'All') +
      ' | To: ' + (filters.to || 'All') +
      ' | Cancelled amounts excluded from expenditure',

    sections: [
      {
        name: 'Expense Summary',
        headers: ['Metric', 'Value'],
        money: [1],
        rows: [
          ['Total expense records',
            String(items.length)],

          ['Active expenses',
            String(active.length)],

          ['Cancelled expenses',
            String(cancelled.length)],

          ['Cash expenses', cashExpenses],

          ['Non-cash expenses', nonCashExpenses],

          ['Total actual expenses', totalExpenses],

          ['Cancelled amount - excluded',
            cancelledAmount]
        ]
      },
      {
        name: 'Category Analysis',
        headers: [
          'Expense Category',
          'Active Count',
          'Cash Expenses',
          'Non-Cash Expenses',
          'Actual Expenses',
          'Cancelled Count',
          'Cancelled Amount'
        ],
        money: [2, 3, 4, 6],
        rows: [
          ...categoryRows,
          [
            'Total',
            active.length,
            cashExpenses,
            nonCashExpenses,
            totalExpenses,
            cancelled.length,
            cancelledAmount
          ]
        ]
      },
      {
        name: 'Expense History',
        headers: [
          'Expense ID',
          'Expense Date',
          'Category',
          'Description',
          'Recorded Amount',
          'Actual Expense',
          'Payment Mode',
          'Reference',
          'Recorded By',
          'Status',
          'Cancellation Reason'
        ],
        money: [4, 5],
        rows: items.map(row => [
          row.expense_code,
          row.expense_date,
          row.category_name,
          row.description || '',
          moneyValue(row.amount),

          row.status === 'ACTIVE'
            ? moneyValue(row.amount) : 0,

          row.payment_mode,
          row.transaction_reference || '',
          row.recorded_by_name || '',
          row.status,
          row.cancellation_reason || ''
        ])
      }
    ]
  }
}
