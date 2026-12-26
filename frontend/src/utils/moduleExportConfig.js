import {
  getLoanRepaymentSchedules,
  getSavedLoanRepaymentSchedule
} from '../services/api'

import {
  filterRepaymentPage,
  validSchedule
} from '../services/repaymentUi'

import {
  fetchAllPages,
  moneyValue,
  sumMoney
} from './moduleExport'

export async function loadRepaymentReport(query, status) {
  const accounts = await fetchAllPages(
    (limit, offset) =>
      getLoanRepaymentSchedules(limit, offset),
    'id'
  )

  const matching = filterRepaymentPage(accounts, query, status)

  if (!matching.length) {
    throw new Error('No matching repayment schedules.')
  }

  const accountRows = []
  const installmentRows = []
  const saved = []

  for (const loan of matching) {
    let schedule = null

    if (loan.repayment_status === 'GENERATED') {
      schedule = await getSavedLoanRepaymentSchedule(loan.id)

      if (!validSchedule(schedule, loan.id) ||
          schedule.schedule_id == null ||
          schedule.installments.length !== schedule.installment_count) {
        throw new Error('Invalid saved schedule: ' + loan.record_code)
      }

      saved.push(schedule)

      for (const item of schedule.installments) {
        installmentRows.push([
          loan.record_code,
          loan.customer_name,
          item.installment_no,
          item.due_date,
          moneyValue(item.opening_principal),
          moneyValue(item.principal_due),
          moneyValue(item.interest_due),
          moneyValue(item.total_due),
          moneyValue(item.closing_principal)
        ])
      }
    }

    accountRows.push([
      loan.record_code,
      loan.customer_code,
      loan.customer_name,
      loan.product,
      schedule ? moneyValue(schedule.principal_amount) : 'N/A',
      loan.repayment_status,
      schedule ? moneyValue(schedule.total_interest) : 'N/A',
      schedule ? moneyValue(schedule.total_payable) : 'N/A',
      schedule ? schedule.installment_count : 'N/A'
    ])
  }

  return {
    title: 'Repayment Schedule',
    filters: 'Status: ' + status + ' | Search: ' + (query || 'All'),
    sections: [
      {
        name: 'Summary',
        headers: ['Metric', 'Value'],
        money: [1],
        rows: [
          ['Matching loan accounts', String(matching.length)],
          ['Generated schedules', String(saved.length)],
          ['Pending or review', String(matching.length - saved.length)],
          ['Total installments', String(installmentRows.length)],
          ['Scheduled principal',
            sumMoney(saved.map(row => row.principal_amount))],
          ['Scheduled interest',
            sumMoney(saved.map(row => row.total_interest))],
          ['Total scheduled repayment',
            sumMoney(saved.map(row => row.total_payable))]
        ]
      },
      {
        name: 'Loan Accounts',
        headers: [
          'Loan ID', 'Customer ID', 'Customer Name',
          'Product', 'Scheduled Principal', 'Schedule Status',
          'Total Interest', 'Total Repayment', 'Installments'
        ],
        money: [4, 6, 7],
        rows: accountRows
      },
      {
        name: 'Installments',
        headers: [
          'Loan ID', 'Customer', 'Installment No', 'Due Date',
          'Opening Principal', 'Principal Due', 'Interest Due',
          'Total Due', 'Closing Principal'
        ],
        money: [4, 5, 6, 7, 8],
        rows: installmentRows
      }
    ]
  }
}
