import ModuleExportActions from '../components/ModuleExportActions'
import {loadTransactionReport} from '../utils/transactionExportConfig'

import { useEffect, useState } from 'react'
import { getTransactions } from '../services/api'
import '../styles/transactions.css'

const LIMIT = 25

const initialFilters = {
  search: '',
  direction: 'ALL',
  from: '',
  to: '',
}

function money(value) {
  if (value == null || !/^-?\d+(\.\d{1,2})?$/.test(String(value))) {
    return '—'
  }

  const negative = String(value).startsWith('-')
  const [whole, fraction = ''] =
    String(value).replace(/^-/, '').split('.')

  return `${negative ? '−' : ''}₹${
    BigInt(whole).toLocaleString('en-IN')
  }.${fraction.padEnd(2, '0')}`
}

function SummaryCard({ title, value, type = '' }) {
  return (
    <div className={`txn-summary-card ${type}`}>
      <span>{title}</span>
      <strong>{value}</strong>
    </div>
  )
}

export default function TransactionsPage() {
  const [draft, setDraft] = useState(initialFilters)
  const [filters, setFilters] = useState(initialFilters)
  const [offset, setOffset] = useState(0)
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filterError, setFilterError] = useState('')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    getTransactions({
      ...filters,
      limit: LIMIT,
      offset,
    }, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return

        if (!data?.summary || !Array.isArray(data.items)) {
          throw new Error('Invalid transaction response.')
        }

        setResult(data)
      })
      .catch(err => {
        if (controller.signal.aborted) return

        setResult(null)
        setError(
          err.response?.data?.message ||
          err.message ||
          'Unable to load transactions.'
        )
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      })

    return () => controller.abort()
  }, [filters, offset, refresh])

  function prepareLoad() {
    setLoading(true)
    setError('')
    setResult(null)
  }

  function updateFilter(key, value) {
    setDraft(previous => ({
      ...previous,
      [key]: value,
    }))
    setFilterError('')
  }

  function applyFilters(event) {
    event.preventDefault()

    if (draft.from && draft.to && draft.from > draft.to) {
      setFilterError('From date cannot exceed To date.')
      return
    }

    prepareLoad()
    setOffset(0)
    setFilters({ ...draft })
  }

  function clearFilters() {
    prepareLoad()
    setFilterError('')
    setDraft({ ...initialFilters })
    setFilters({ ...initialFilters })
    setOffset(0)
  }

  function changePage(nextOffset) {
    prepareLoad()
    setOffset(nextOffset)
  }

  const summary = result?.summary
  const items = result?.items || []
  const total = result?.total || 0

  return (
    <section className="txn-page">
      <div className="txn-heading">
        <div>
          <h1>Transactions</h1>
          <p>
            Monitor loan disbursements, collections,
            expenses and business cash flow.
          </p>
        </div>

        <div className="module-heading-actions">
          <button
            className="txn-button"
            disabled={loading}
            onClick={() => {
              prepareLoad()
              setRefresh(value => value + 1)
            }}
          >
            Refresh
          </button>

          <ModuleExportActions
            disabled={loading || !result || Boolean(error)}
            loadReport={() => loadTransactionReport(filters)}
          />
        </div>
      </div>

      <div className="txn-summary-grid">
        <SummaryCard
          title="Total Inflow"
          value={money(summary?.total_inflow)}
          type="inflow"
        />
        <SummaryCard
          title="Total Outflow"
          value={money(summary?.total_outflow)}
          type="outflow"
        />
        <SummaryCard
          title="Total Expenses"
          value={money(summary?.total_expenses)}
          type="outflow"
        />
        <SummaryCard
          title="Net Cash Flow"
          value={money(summary?.net_cash_flow)}
          type="balance"
        />
        <SummaryCard
          title="Total Transactions"
          value={summary?.total ?? '—'}
        />
        <SummaryCard
          title="Principal Received"
          value={money(summary?.principal_received)}
        />
        <SummaryCard
          title="Interest Received"
          value={money(summary?.interest_received)}
          type="inflow"
        />
        <SummaryCard
          title="Processing Fees"
          value={money(summary?.processing_fee)}
        />
      </div>

      <div className="txn-panel">
        <h2>Transaction History</h2>

        <form
          className="txn-filters"
          onSubmit={applyFilters}
        >
          <label>
            Search
            <input
              value={draft.search}
              maxLength={150}
              placeholder="Customer, category or transaction ID"
              onChange={event =>
                updateFilter('search', event.target.value)
              }
            />
          </label>

          <label>
            Transaction Type
            <select
              value={draft.direction}
              onChange={event =>
                updateFilter('direction', event.target.value)
              }
            >
              <option value="ALL">All Transactions</option>
              <option value="INFLOW">Collections</option>
              <option value="LOAN_DISBURSEMENT">Disbursements</option>
              <option value="EXPENSE">Expenses</option>
              <option value="OUTFLOW">All Outflows</option>
            </select>
          </label>

          <label>
            From Date
            <input
              type="date"
              value={draft.from}
              onChange={event =>
                updateFilter('from', event.target.value)
              }
            />
          </label>

          <label>
            To Date
            <input
              type="date"
              value={draft.to}
              onChange={event =>
                updateFilter('to', event.target.value)
              }
            />
          </label>

          <button
            className="txn-button primary"
            type="submit"
          >
            Apply
          </button>

          <button
            className="txn-button"
            type="button"
            onClick={clearFilters}
          >
            Clear
          </button>
        </form>

        {filterError && (
          <div className="txn-error" role="alert">
            {filterError}
          </div>
        )}

        {error && (
          <div className="txn-error" role="alert">
            {error}
          </div>
        )}

        {loading ? (
          <p className="txn-empty" role="status">
            Loading transactions...
          </p>
        ) : !error && (
          <>
            <div className="txn-table-wrap">
              <table className="txn-table">
                <thead>
                  <tr>
                    <th>Transaction ID</th>
                    <th>Date</th>
                    <th>Customer / Category</th>
                    <th>Loan ID</th>
                    <th>Type</th>
                    <th>Amount</th>
                    <th>Principal</th>
                    <th>Interest</th>
                    <th>Processing Fee</th>
                    <th>Payment Mode</th>
                    <th>Reference</th>
                    <th>Recorded By</th>
                  </tr>
                </thead>

                <tbody>
                  {items.map(row => (
                    <tr key={row.transaction_id}>
                      <td>{row.transaction_id}</td>
                      <td>{row.transaction_date}</td>
                      <td>{row.customer_name || '—'}</td>
                      <td>{row.record_code || '—'}</td>
                      <td>
                        <span className={
                          `txn-badge ${
                            row.direction === 'INFLOW'
                              ? 'inflow'
                              : 'outflow'
                          }`
                        }>
                          {row.transaction_type === 'EXPENSE'
                            ? 'Expense'
                            : row.direction === 'INFLOW'
                              ? 'Collection'
                              : 'Disbursement'}
                        </span>
                      </td>
                      <td className={
                        row.direction === 'INFLOW'
                          ? 'txn-positive'
                          : 'txn-negative'
                      }>
                        {row.direction === 'INFLOW'
                          ? '+'
                          : '−'}
                        {money(row.amount)}
                      </td>
                      <td>{money(row.principal_received)}</td>
                      <td>{money(row.interest_received)}</td>
                      <td>{money(row.processing_fee)}</td>
                      <td>{row.payment_mode || '—'}</td>
                      <td>{row.transaction_reference || '—'}</td>
                      <td>{row.recorded_by || '—'}</td>
                    </tr>
                  ))}

                  {!items.length && (
                    <tr>
                      <td colSpan={12} className="txn-empty">
                        No transactions found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="txn-pagination">
              <span>
                {items.length ? offset + 1 : 0}
                {' – '}
                {offset + items.length} of {total}
              </span>

              <div>
                <button
                  className="txn-button"
                  disabled={offset === 0}
                  onClick={() =>
                    changePage(Math.max(0, offset - LIMIT))
                  }
                >
                  Previous
                </button>

                <button
                  className="txn-button"
                  disabled={offset + LIMIT >= total}
                  onClick={() => changePage(offset + LIMIT)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}

        <p className="txn-note">
          Summary reflects the applied filters.
          Processing fees are already reflected in net
          disbursement amounts. Cash flow includes active
          expenses but excludes cancelled expenses
          and other unrecorded cash movements.
        </p>
      </div>
    </section>
  )
}
