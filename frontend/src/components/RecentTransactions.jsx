import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getTransactions } from '../services/api'

import '../styles/reports.css'

const labels = {
  LOAN_COLLECTION: 'Collection',
  LOAN_DISBURSEMENT: 'Disbursement',
  EXPENSE: 'Expense'
}

function money(value) {
  return Number(value ?? 0).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
}

export default function RecentTransactions() {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    getTransactions({
      direction: 'ALL',
      limit: 10,
      offset: 0
    }, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) {
          setItems(result.items ?? [])
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setError(
            err.response?.data?.message ||
            'Unable to load recent transactions.'
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      })

    return () => controller.abort()
  }, [])

  return <section className="fr-panel">

    <div className="fr-heading">
      <div>
        <h2>Recent Transactions</h2>
        <p>Latest 10 records by transaction date</p>
      </div>

      <Link className="text-link" to="/transactions">
        View All Transactions
      </Link>
    </div>

    {error &&
      <p className="fr-error" role="alert">{error}</p>}

    <div className="fr-table-wrap">
      <table className="fr-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Transaction ID</th>
            <th>Customer / Category</th>
            <th>Type</th>
            <th>Payment Mode</th>
            <th>Amount</th>
          </tr>
        </thead>

        <tbody>
          {loading ? <tr>
            <td colSpan={6}>Loading transactions...</td>
          </tr> : error ? <tr>
            <td colSpan={6}>Transactions unavailable.</td>
          </tr> : items.length === 0 ? <tr>
            <td colSpan={6}>No transactions found.</td>
          </tr> : items.map(row =>
            <tr key={row.transaction_id}>
              <td>{row.transaction_date}</td>
              <td>{row.transaction_id}</td>
              <td>{row.customer_name ?? '—'}</td>

              <td>
                {labels[row.transaction_type] ??
                  row.transaction_type}
              </td>

              <td>
                {row.payment_mode?.replaceAll('_', ' ') ??
                  '—'}
              </td>

              <td className={
                row.direction === 'INFLOW'
                  ? 'fr-positive'
                  : 'fr-negative'
              }>
                {row.direction === 'INFLOW' ? '+' : '-'}
                {money(row.amount)}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>

  </section>
}
