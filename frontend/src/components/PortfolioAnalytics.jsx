import { useEffect, useState } from 'react'

import {
  Banknote,
  Wallet,
  Landmark,
  Coins,
  TrendingUp,
  AlertCircle
} from 'lucide-react'

import { getPortfolioAnalytics } from '../services/api'
import '../styles/reports.css'

function money(value) {
  if (value === null || value === undefined) {
    return 'Not available'
  }

  return Number(value).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
}

const statusLabels = {
  SCHEDULE_GENERATED: 'Generated',
  SCHEDULE_PENDING: 'Schedule Pending',
  REVIEW_REQUIRED: 'Review Required'
}

export default function PortfolioAnalytics() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [refresh, setRefresh] = useState(0)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('ALL')
  const [limit, setLimit] = useState(25)
  const [offset, setOffset] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    getPortfolioAnalytics(controller.signal, {
      limit,
      offset,
      search,
      status
    })
      .then(result => {
        if (!controller.signal.aborted) {
          if (offset > 0 && offset >= Number(result.total)) {
            setOffset(
              Math.max(
                0,
                Math.floor((Number(result.total) - 1) / limit) * limit
              )
            )
            return
          }

          setData(result)
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setData(null)
          setError(
            err.response?.data?.message ||
            'Unable to load portfolio analytics.'
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      })

    return () => controller.abort()
  }, [refresh, limit, offset, search, status])

  function reload() {
    setLoading(true)
    setError('')
    setRefresh(value => value + 1)
  }

  function changeFilters(update) {
    setError('')
    setLoading(true)
    setOffset(0)
    update()
    setRefresh(value => value + 1)
  }

  function changePage(nextOffset) {
    setError('')
    setLoading(true)
    setOffset(Math.max(0, nextOffset))
  }

  function resetFilters() {
    changeFilters(() => {
      setSearch('')
      setStatus('ALL')
      setLimit(25)
    })
  }

  const total = Number(data?.total ?? 0)

  const currentPage = Math.floor(offset / limit) + 1

  const totalPages = Math.max(
    1,
    Math.ceil(total / limit)
  )

  const summary = data?.summary

  const rate = summary?.principal_recovery_rate == null ||
    Number(summary?.review_required) > 0
    ? null
    : Number(summary.principal_recovery_rate)

  const cards = summary ? [
    {
      label: 'Total Disbursed Principal',
      value: money(summary.disbursed_principal),
      icon: Banknote,
      color: 'blue'
    },
    {
      label: 'Recovered Principal',
      value: money(summary.recovered_principal),
      icon: Wallet,
      color: 'green'
    },
    {
      label: 'Outstanding Principal',
      value: money(summary.outstanding_principal),
      icon: Landmark,
      color: 'purple'
    },
    {
      label: 'Known Outstanding Interest',
      value: money(summary.known_outstanding_interest),
      icon: Coins,
      color: 'purple'
    },
    {
      label: 'Principal Recovery Rate',
      value: rate === null
        ? 'N/A'
        : `${rate.toFixed(2)}%`,
      icon: TrendingUp,
      color: 'green'
    },
    {
      label: 'Loans Without Schedule',
      value: summary.schedule_pending,
      icon: AlertCircle,
      color: 'red'
    }
  ] : []

  return <section className="fr-page">

    <div className="fr-heading">
      <div>
        <h2>Loan Portfolio Performance</h2>
        <p>All-time disbursement and principal recovery</p>
      </div>

      <button
        className="fr-button"
        onClick={reload}
        disabled={loading}
      >
        Refresh
      </button>
    </div>

    {loading && !data &&
      <p role="status">Loading portfolio analytics...</p>}

    {error &&
      <p className="fr-error" role="alert">{error}</p>}

    {!error && summary && <>

      <div className="fr-grid">
        {cards.map(card => {
          const Icon = card.icon

          return <article
            key={card.label}
            className={`fr-card fr-recovery-card ${card.color}`}
          >
            <div className="fr-recovery-top">
              <span>{card.label}</span>
              <Icon size={22}/>
            </div>

            <strong>{card.value}</strong>
          </article>
        })}
      </div>

      {Number(summary.schedule_pending) > 0 &&
        <div className="fr-review-warning">
          <strong>Repayment Schedule Pending</strong>
          <p>
            {summary.schedule_pending} disbursed loan(s)
            do not have a repayment schedule.
            Their principal is included in the portfolio,
            but their outstanding interest is unknown.
          </p>
        </div>}

      {Number(summary.review_required) > 0 &&
        <div className="fr-error" role="alert">
          {summary.review_required} loan(s) require
          financial review. Principal totals are provisional
          until these records are reconciled.
        </div>}

      <section className="fr-panel">
        <h2>Principal Recovery Progress</h2>

        {rate === null ? <p>
          Recovery percentage is unavailable.
        </p> : <>
          <div className="fr-portfolio-progress">
            <div style={{
              width: `${Math.max(0, Math.min(100, rate))}%`
            }}/>
          </div>

          <div className="fr-portfolio-labels">
            <span>Recovered: {rate.toFixed(2)}%</span>
            <span>
              Outstanding: {(100 - rate).toFixed(2)}%
            </span>
          </div>
        </>}
      </section>

      <section className="fr-panel">
        <h2>Loan-wise Outstanding Report</h2>

        <div className="fr-portfolio-filters">

          <label>
            Search Loan ID
            <input
              type="text"
              inputMode="numeric"
              maxLength={20}
              placeholder="Enter Loan ID"
              value={search}
              onChange={event => {
                const value = event.target.value

                if (/^[0-9]*$/.test(value)) {
                  changeFilters(() => setSearch(value))
                }
              }}
            />
          </label>

          <label>
            Schedule Status
            <select
              value={status}
              onChange={event => {
                const value = event.target.value
                changeFilters(() => setStatus(value))
              }}
            >
              <option value="ALL">All Statuses</option>
              <option value="SCHEDULE_GENERATED">
                Generated
              </option>
              <option value="SCHEDULE_PENDING">
                Schedule Pending
              </option>
              <option value="REVIEW_REQUIRED">
                Review Required
              </option>
            </select>
          </label>

          <label>
            Records per page
            <select
              value={limit}
              onChange={event => {
                const value = Number(event.target.value)
                changeFilters(() => setLimit(value))
              }}
            >
              {[10, 25, 50, 100].map(size =>
                <option key={size} value={size}>
                  {size} records
                </option>
              )}
            </select>
          </label>

          <button
            type="button"
            className="fr-button"
            onClick={resetFilters}
          >
            Reset Filters
          </button>

        </div>

        {loading &&
          <p role="status">Loading loan records...</p>}



        {!loading && <div className="fr-table-wrap">
          <table className="fr-table">
            <thead>
              <tr>
                <th>Loan ID</th>
                <th>Disbursed Principal</th>
                <th>Recovered Principal</th>
                <th>Outstanding Principal</th>
                <th>Outstanding Interest</th>
                <th>Schedule Status</th>
              </tr>
            </thead>

            <tbody>
              {data.loans.map(loan =>
                <tr key={loan.loan_id}>
                  <td>{loan.loan_id}</td>
                  <td>{money(loan.disbursed_principal)}</td>
                  <td className="fr-positive">
                    {money(loan.recovered_principal)}
                  </td>
                  <td>
                    {money(loan.outstanding_principal)}
                  </td>
                  <td>
                    {money(loan.outstanding_interest)}
                  </td>
                  <td>
                    <span className={
                      'fr-portfolio-status ' +
                      loan.schedule_status.toLowerCase()
                    }>
                      {statusLabels[loan.schedule_status] ??
                        loan.schedule_status}
                    </span>
                  </td>
                </tr>
              )}

              {data.loans.length === 0 &&
                <tr>
                  <td colSpan={6}>No matching loans found.</td>
                </tr>}
            </tbody>
          </table>
        </div>}

        {!loading && <div className="fr-portfolio-pagination">

          <span role="status">
            Showing {total ? offset + 1 : 0}
            {' - '}
            {total ? offset + data.loans.length : 0}
            {' of '}{total} loans
          </span>

          <div className="fr-portfolio-page-buttons">

            <button
              type="button"
              className="fr-button"
              disabled={loading || offset === 0}
              onClick={() => changePage(offset - limit)}
            >
              Previous
            </button>

            <span>
              Page {currentPage} of {totalPages}
            </span>

            <button
              type="button"
              className="fr-button"
              disabled={loading || !data.has_more}
              onClick={() => changePage(offset + limit)}
            >
              Next
            </button>

          </div>
        </div>}

        <p className="fr-note">
          Portfolio totals include all disbursed loans,
          independent of search, filters and pagination.
        </p>
      </section>

      <p className="fr-note">
        Principal recovery rate measures recovered principal
        against total disbursed principal. It is not the
        due-date collection efficiency rate.
        Portfolio figures are independent of report date filters.
      </p>

    </>}

  </section>
}
