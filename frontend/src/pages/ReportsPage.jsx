import CollectionEfficiency from '../components/CollectionEfficiency'
import ReportExportActions from '../components/ReportExportActions'
import PortfolioAnalytics from '../components/PortfolioAnalytics'
import LoanRecoveryAnalytics from '../components/LoanRecoveryAnalytics'
import { useEffect, useState } from 'react'
import { getReports } from '../services/api'
import '../styles/reports.css'

const metrics = [
  ['Total Collections', 'total_inflow'],
  ['Net Loan Disbursements', 'total_disbursements'],
  ['Principal Received', 'principal_received'],
  ['Interest Received', 'interest_received'],
  ['Processing Fees', 'processing_fee'],
  ['Operating Expenses', 'total_expenses'],
  ['Total Outflow', 'total_outflow'],
  ['Net Cash Flow', 'net_cash_flow'],
  ['Net Operating Income', 'net_operating_income'],
]

function money(value) {
  return Number(value ?? 0).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function todayIST() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function downloadCSV(data) {
  const rows = [
    ['SM FINANCE - Financial Report'],
    ['From', data.from],
    ['To', data.to],
    [],
    ['Financial Metric', 'Amount (INR)'],
    ...metrics.map(([label, key]) => [
      label, data.summary[key]
    ]),
    [],
    ['Month', 'Collections', 'Disbursements',
      'Expenses', 'Interest', 'Fees', 'Net Cash Flow'],
    ...data.monthly.map(row => [
      row.report_month,
      row.collections,
      row.disbursements,
      row.expenses,
      row.interest,
      row.processing_fees,
      row.net_cash_flow
    ]),
    [],
    ['Expense Category', 'Count', 'Amount'],
    ...data.expense_categories.map(row => [
      row.category_name,
      row.expense_count,
      row.amount
    ])
  ]

  const csv = rows.map(row =>
    row.map(value => {
      let text = String(value ?? '')
      if (/^[\s]*[=+@\t\r\n-]/.test(text)
          && !/^-?\d+(\.\d+)?$/.test(text)) {
        text = "'" + text
      }
      return '"' + text.replace(/"/g, '""') + '"'
    }).join(',')
  ).join('\r\n')

  const url = URL.createObjectURL(
    new Blob(['\uFEFF', csv], {
      type: 'text/csv;charset=utf-8'
    })
  )

  const link = document.createElement('a')
  link.href = url
  link.download = `SM_Finance_Report_${data.from}_${data.to}.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function FinancialOverview({ data }) {
  const maxAmount = Math.max(
    1,
    ...data.monthly.flatMap(row => [
      Number(row.collections),
      Number(row.disbursements),
      Number(row.expenses)
    ])
  )

  return <div className="fr-overview">
    <div className="fr-grid">
      {metrics.map(([label, key]) =>
        <article className="fr-card" key={key}>
          <span>{label}</span>
          <strong className={
            Number(data.summary[key]) < 0
              ? 'fr-negative' : ''
          }>
            {money(data.summary[key])}
          </strong>
        </article>
      )}
    </div>

    <CollectionEfficiency
      data={data.collection_efficiency}
    />

    <section className="fr-panel">
      <h2>Monthly Financial Performance</h2>
      <div className="fr-legend">
        <span>Collections</span>
        <span>Disbursements</span>
        <span>Expenses</span>
      </div>

      {data.monthly.length === 0 &&
        <p>No transactions in this period.</p>}

      {data.monthly.map(row =>
        <div className="fr-month" key={row.report_month}>
          <h3>{row.report_month}</h3>

          {[
            ['collections', 'Collections'],
            ['disbursements', 'Disbursements'],
            ['expenses', 'Expenses']
          ].map(([key, label]) =>
            <div className="fr-bar-row" key={key}>
              <span>{label}</span>
              <div className="fr-track">
                <div
                  className={'fr-fill ' + key}
                  style={{
                    width: `${100 * Number(row[key]) / maxAmount}%`
                  }}
                />
              </div>
              <strong>{money(row[key])}</strong>
            </div>
          )}
        </div>
      )}
    </section>

    <section className="fr-panel">
      <h2>Expense Category Breakdown</h2>
      <div className="fr-table-wrap">
        <table className="fr-table">
          <thead>
            <tr>
              <th>Category</th>
              <th>Transactions</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {data.expense_categories.map((row, index) =>
              <tr key={index}>
                <td>{row.category_name}</td>
                <td>{row.expense_count}</td>
                <td>{money(row.amount)}</td>
              </tr>
            )}
            {data.expense_categories.length === 0 &&
              <tr>
                <td colSpan="3">No expenses recorded.</td>
              </tr>}
          </tbody>
        </table>
      </div>
    </section>

    <p className="fr-note">
      Net operating income represents recorded interest
      and processing fees less active expenses.
      It is not audited net profit.
    </p>
  </div>
}

export default function ReportsPage() {
  const today = todayIST()
  const [from, setFrom] = useState(today.slice(0, 7) + '-01')
  const [to, setTo] = useState(today)
  const [filters, setFilters] = useState({
    from: today.slice(0, 7) + '-01',
    to: today
  })
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const controller = new AbortController()

    getReports(filters, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) {
          setData(result)
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setError(
            err.response?.data?.message ||
            'Unable to load financial reports.'
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      })

    return () => controller.abort()
  }, [filters])

  function apply(start, end) {
    setLoading(true)
    setError('')
    setData(null)
    setFrom(start)
    setTo(end)
    setFilters({ from: start, to: end })
  }

  return <div className="fr-page">
    <header className="fr-heading">
      <div>
        <small>FINANCIAL ANALYTICS</small>
        <h1>Financial Reports</h1>
        <p>Collections, disbursements, income and expenses.</p>
      </div>
      <ReportExportActions
        data={data}
        loading={loading}
        onCSV={() => downloadCSV(data)}
      />
    </header>

    <section className="fr-panel">
      <div className="fr-actions">
        <button onClick={() => apply(today, today)}>
          Today
        </button>
        <button onClick={() =>
          apply(today.slice(0, 7) + '-01', today)
        }>
          This Month
        </button>
        <button onClick={() =>
          apply(today.slice(0, 4) + '-01-01', today)
        }>
          This Year
        </button>
      </div>

      <form className="fr-filters" onSubmit={event => {
        event.preventDefault()
        apply(from, to)
      }}>
        <label>
          From Date
          <input type="date" value={from}
            max={to} required
            onChange={event => setFrom(event.target.value)}
          />
        </label>
        <label>
          To Date
          <input type="date" value={to}
            min={from} max={today} required
            onChange={event => setTo(event.target.value)}
          />
        </label>
        <button className="fr-button" type="submit">
          Apply Filters
        </button>
      </form>
    </section>

    {loading && <p role="status">Loading financial reports...</p>}
    {error && <p className="fr-error" role="alert">{error}</p>}

    {!loading && !error && data && <>
      <p className="fr-note">
        Report period: {data.from} to {data.to}
      </p>
      <FinancialOverview data={data}/>
      <LoanRecoveryAnalytics/>
      <PortfolioAnalytics/>
    </>}
  </div>
}
