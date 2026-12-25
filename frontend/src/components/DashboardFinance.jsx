import PortfolioAnalytics from './PortfolioAnalytics'
import LoanRecoveryAnalytics from './LoanRecoveryAnalytics'
import RecentTransactions from './RecentTransactions'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getReports } from '../services/api'
import { FinancialOverview } from '../pages/ReportsPage'

export default function DashboardFinance() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    getReports({}, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) {
          setData(result)
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setError(
            err.response?.data?.message ||
            'Unable to load financial analytics.'
          )
        }
      })

    return () => controller.abort()
  }, [])

  return <section className="fr-page">
    <div className="fr-heading">
      <div>
        <h2>Monthly Financial Analytics</h2>
        <p>
          {data
            ? `${data.from} to ${data.to}`
            : 'Current month financial performance'}
        </p>
      </div>
      <Link className="text-link" to="/reports">
        View Financial Reports
      </Link>
    </div>

    {error && <p className="fr-error">{error}</p>}

    {!data && !error &&
      <p role="status">Loading financial analytics...</p>}

    {data && <FinancialOverview data={data}/>}

    <LoanRecoveryAnalytics/>
      <PortfolioAnalytics/>
    <RecentTransactions/>
  </section>
}
