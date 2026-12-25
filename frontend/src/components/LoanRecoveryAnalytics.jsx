import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import {
  CalendarDays,
  CalendarClock,
  AlertCircle,
  Wallet,
  RefreshCw
} from 'lucide-react'

import { getDuePayments } from '../services/api'

import '../styles/reports.css'

const agingBuckets = [
  '1-7',
  '8-30',
  '31-60',
  '61-90',
  '90+'
]

function money(value) {
  return Number(value ?? 0).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
}

function summaryValue(data, status) {
  return data?.summary?.find(
    row => row.due_status === status
  ) ?? {
    outstanding: '0.00',
    installment_count: 0
  }
}

export default function LoanRecoveryAnalytics() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    getDuePayments({
      status: 'ALL',
      limit: 1,
      offset: 0
    }, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) {
          setData(result)
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setData(null)
          setError(
            err.response?.data?.message ||
            'Unable to load recovery analytics.'
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      })

    return () => controller.abort()
  }, [refresh])

  function reload() {
    setLoading(true)
    setError('')
    setRefresh(value => value + 1)
  }

  const today = summaryValue(data, 'DUE_TODAY')
  const upcoming = summaryValue(data, 'UPCOMING')
  const overdue = summaryValue(data, 'OVERDUE')

  const cards = [
    {
      title: "Today's Due",
      amount: today.outstanding,
      count: `${today.installment_count} installments`,
      icon: CalendarDays,
      color: 'blue'
    },
    {
      title: 'Collected Today',
      amount: data?.collections?.collected_today,
      count: `${data?.collections?.receipt_count ?? 0} receipts`,
      icon: Wallet,
      color: 'green'
    },
    {
      title: 'Total Overdue',
      amount: overdue.outstanding,
      count: `${overdue.installment_count} installments`,
      icon: AlertCircle,
      color: 'red'
    },
    {
      title: 'Upcoming Due',
      amount: upcoming.outstanding,
      count: `${upcoming.installment_count} installments`,
      icon: CalendarClock,
      color: 'purple'
    }
  ]

  return <section className="fr-page">

    <div className="fr-heading">
      <div>
        <h2>Loan Recovery Overview</h2>
        <p>
          Current outstanding position
          {data?.server_date
            ? ` as of ${data.server_date}`
            : ''}
        </p>
      </div>

      <div className="fr-recovery-actions">
        <Link className="text-link" to="/dues">
          View Due Payments
        </Link>

        <button
          className="fr-button"
          onClick={reload}
          disabled={loading}
        >
          <RefreshCw size={15}/>
          Refresh
        </button>
      </div>
    </div>

    {loading &&
      <p role="status">Loading recovery analytics...</p>}

    {error &&
      <p className="fr-error" role="alert">{error}</p>}

    {!loading && !error && data && <>

      <div className="fr-grid">
        {cards.map(card => {
          const Icon = card.icon

          return <article
            className={`fr-card fr-recovery-card ${card.color}`}
            key={card.title}
          >
            <div className="fr-recovery-top">
              <span>{card.title}</span>
              <Icon size={22}/>
            </div>

            <strong>{money(card.amount)}</strong>
            <small>{card.count}</small>
          </article>
        })}
      </div>

      <section className="fr-panel">
        <h2>Overdue Aging Analysis</h2>

        <div className="fr-aging-grid">
          {agingBuckets.map(bucket => {
            const row = data.aging?.find(
              item => item.bucket === bucket
            )

            return <article
              className="fr-aging-card"
              key={bucket}
            >
              <span>
                {bucket === '90+'
                  ? 'Above 90 days'
                  : `${bucket} days`}
              </span>

              <strong>
                {money(row?.outstanding)}
              </strong>

              <small>
                {row?.installment_count ?? 0} installments
              </small>
            </article>
          })}
        </div>
      </section>

      {data.review_required > 0 &&
        <p className="fr-review-warning" role="alert">
          {data.review_required} installment(s) require
          financial review and are excluded from
          outstanding summaries.
        </p>}

      <p className="fr-note">
        Recovery figures show the current outstanding
        position. They are independent of the financial
        report date range.
      </p>

    </>}

  </section>
}
