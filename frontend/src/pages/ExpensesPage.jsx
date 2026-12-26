import ModuleExportActions from '../components/ModuleExportActions'
import {loadExpenseReport} from '../utils/expenseExportConfig'


import { useEffect, useState } from 'react'
import {
  getExpenses,
  getExpenseCategories,
  createExpense,
  cancelExpense
} from '../services/api'

import '../styles/expenses.css'

const PAGE_SIZE = 25

const EMPTY_FILTERS = {
  search: '',
  status: 'ALL',
  from: '',
  to: ''
}

const PAYMENT_MODES = [
  'CASH',
  'UPI',
  'BANK_TRANSFER',
  'CHEQUE',
  'OTHER'
]

function today() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date())
}

function emptyForm() {
  return {
    category_id: '',
    expense_date: today(),
    amount: '',
    payment_mode: 'CASH',
    transaction_reference: '',
    description: ''
  }
}

function requestKey() {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(24)),
    value => value.toString(16).padStart(2, '0')
  ).join('')
}

function money(value) {
  return Number(value || 0).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR'
  })
}

function errorMessage(error) {
  return error.response?.data?.message ||
    'Unable to complete the request.'
}

export default function ExpensesPage() {
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [applied, setApplied] = useState(EMPTY_FILTERS)
  const [offset, setOffset] = useState(0)
  const [refresh, setRefresh] = useState(0)

  const [result, setResult] = useState({
    summary: {},
    items: [],
    total: 0
  })

  const [categories, setCategories] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const [error, setError] = useState('')
  const [formError, setFormError] = useState('')
  const [message, setMessage] = useState('')

  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [key, setKey] = useState('')
  const [attempted, setAttempted] = useState(false)

  const [cancelItem, setCancelItem] = useState(null)
  const [reason, setReason] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    async function load() {
      setLoading(true)
      setError('')

      try {
        const [expenseData, categoryData] =
          await Promise.all([
            getExpenses({
              ...applied,
              limit: PAGE_SIZE,
              offset
            }, controller.signal),
            getExpenseCategories(controller.signal)
          ])

        if (!controller.signal.aborted) {
          setResult(expenseData)
          setCategories(categoryData)
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setError(errorMessage(error))
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    }

    load()

    return () => controller.abort()
  }, [applied, offset, refresh])

  function reload() {
    setRefresh(value => value + 1)
  }

  function updateForm(event) {
    const { name, value } = event.target

    setForm(previous => ({
      ...previous,
      [name]: value
    }))
  }

  function openForm() {
    setForm(emptyForm())
    setKey(requestKey())
    setAttempted(false)
    setFormError('')
    setMessage('')
    setShowForm(true)
  }

  function applyFilters(event) {
    event.preventDefault()

    if (filters.from && filters.to &&
        filters.from > filters.to) {
      setError('From date cannot exceed to date.')
      return
    }

    setOffset(0)
    setApplied({ ...filters })
  }

  function clearFilters() {
    setFilters({ ...EMPTY_FILTERS })
    setApplied({ ...EMPTY_FILTERS })
    setOffset(0)
  }

  async function saveExpense(event) {
    event.preventDefault()

    if (saving) return

    setSaving(true)
    setAttempted(true)
    setFormError('')

    try {
      const response = await createExpense({
        ...form,
        request_key: key
      })

      setMessage(
        `${response.message} ${response.expense_code}`
      )

      setShowForm(false)
      setAttempted(false)
      setOffset(0)
      reload()

    } catch (error) {
      const status = error.response?.status

      if ([400, 401, 403].includes(status)) {
        setAttempted(false)
      }

      setFormError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  async function confirmCancellation(event) {
    event.preventDefault()

    if (!cancelItem || saving) return

    setSaving(true)
    setFormError('')

    try {
      const response = await cancelExpense(
        cancelItem.id,
        reason.trim()
      )

      setMessage(response.message)
      setCancelItem(null)
      setReason('')
      reload()

    } catch (error) {
      setFormError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const summary = result.summary || {}
  const items = result.items || []
  const total = Number(result.total || 0)

  const cards = [
    {
      label: 'Total Expenses',
      value: money(summary.total_expenses),
      color: 'red'
    },
    {
      label: 'Cash Expenses',
      value: money(summary.cash_expenses),
      color: 'blue'
    },
    {
      label: 'Non-Cash Expenses',
      value: money(summary.non_cash_expenses),
      color: 'green'
    },
    {
      label: 'Active Expenses',
      value: summary.active_count || 0,
      color: 'slate'
    },
    {
      label: 'Cancelled Expenses',
      value: summary.cancelled_count || 0,
      color: 'amber'
    }
  ]

  return (
    <section className="exp-page">

      <header className="exp-header">
        <div>
          <h1>Expenses</h1>
          <p>
            Manage business expenses and monitor
            operational cash outflow.
          </p>
        </div>

        <div className="exp-actions">
          <button
            className="exp-btn"
            onClick={reload}
            disabled={loading}
          >
            Refresh
          </button>

          <button
            className="exp-btn exp-primary"
            onClick={openForm}
            disabled={loading || !!error}
          >
            + Add Expense
          </button>

          <ModuleExportActions
            disabled={
              loading ||
              saving ||
              Boolean(error) ||
              showForm ||
              Boolean(cancelItem) ||
              !result.total
            }
            loadReport={() => loadExpenseReport(applied)}
          />
        </div>
      </header>

      {error && (
        <div className="exp-error" role="alert">
          {error}
        </div>
      )}

      {message && (
        <div className="exp-success" role="status">
          {message}
        </div>
      )}

      <div className="exp-cards">
        {cards.map(card => (
          <div
            key={card.label}
            className={`exp-card exp-${card.color}`}
          >
            <span>{card.label}</span>
            <strong>
              {loading || error ? '—' : card.value}
            </strong>
          </div>
        ))}
      </div>

      <div className="exp-panel">
        <h2>Expense History</h2>

        <form
          className="exp-filters"
          onSubmit={applyFilters}
        >
          <label>
            Search
            <input
              placeholder="Expense ID or category"
              maxLength={150}
              value={filters.search}
              onChange={event => setFilters({
                ...filters,
                search: event.target.value
              })}
            />
          </label>

          <label>
            Status
            <select
              value={filters.status}
              onChange={event => setFilters({
                ...filters,
                status: event.target.value
              })}
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="CANCELLED">
                Cancelled
              </option>
            </select>
          </label>

          <label>
            From Date
            <input
              type="date"
              value={filters.from}
              onChange={event => setFilters({
                ...filters,
                from: event.target.value
              })}
            />
          </label>

          <label>
            To Date
            <input
              type="date"
              value={filters.to}
              onChange={event => setFilters({
                ...filters,
                to: event.target.value
              })}
            />
          </label>

          <button
            className="exp-btn exp-primary"
            type="submit"
          >
            Apply
          </button>

          <button
            className="exp-btn"
            type="button"
            onClick={clearFilters}
          >
            Clear
          </button>
        </form>

        <div className="exp-table-wrap">
          <table className="exp-table">
            <thead>
              <tr>
                <th>Expense ID</th>
                <th>Date</th>
                <th>Category</th>
                <th>Description</th>
                <th>Amount</th>
                <th>Payment Mode</th>
                <th>Reference</th>
                <th>Recorded By</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {loading || error ? (
                <tr>
                  <td colSpan="10" className="exp-empty">
                    {loading
                      ? 'Loading expenses...'
                      : 'Unable to display expenses.'}
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan="10" className="exp-empty">
                    No expense records found.
                  </td>
                </tr>
              ) : items.map(item => (
                <tr key={item.id}>
                  <td>{item.expense_code}</td>
                  <td>{item.expense_date}</td>
                  <td>{item.category_name}</td>
                  <td>{item.description}</td>

                  <td className="exp-amount">
                    {money(item.amount)}
                  </td>

                  <td>
                    {item.payment_mode.replaceAll('_', ' ')}
                  </td>

                  <td>
                    {item.transaction_reference || '—'}
                  </td>

                  <td>{item.recorded_by_name}</td>

                  <td>
                    <span className={
                      item.status === 'ACTIVE'
                        ? 'exp-status exp-active'
                        : 'exp-status exp-cancelled'
                    }>
                      {item.status}
                    </span>
                  </td>

                  <td>
                    {item.status === 'ACTIVE' ? (
                      <button
                        className="exp-btn exp-danger"
                        onClick={() => {
                          setCancelItem(item)
                          setReason('')
                          setFormError('')
                        }}
                      >
                        Cancel
                      </button>
                    ) : (
                      <span title={
                        item.cancellation_reason || ''
                      }>
                        Cancelled
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <footer className="exp-pagination">
          <span>
            {total ? offset + 1 : 0}–
            {Math.min(offset + PAGE_SIZE, total)}
            {' '}of {total}
          </span>

          <div className="exp-actions">
            <button
              className="exp-btn"
              disabled={offset === 0 || loading}
              onClick={() => setOffset(
                value => Math.max(0, value - PAGE_SIZE)
              )}
            >
              Previous
            </button>

            <button
              className="exp-btn"
              disabled={
                offset + PAGE_SIZE >= total || loading
              }
              onClick={() => setOffset(
                value => value + PAGE_SIZE
              )}
            >
              Next
            </button>
          </div>
        </footer>
      </div>

      {showForm && (
        <div className="exp-overlay">
          <div
            className="exp-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="expense-form-title"
          >
            <h2 id="expense-form-title">
              Add Expense
            </h2>

            {formError && (
              <div className="exp-error" role="alert">
                {formError}
              </div>
            )}

            <form onSubmit={saveExpense}>
              <fieldset disabled={saving || attempted}>
                <div className="exp-form-grid">

                  <label>
                    Expense Category *
                    <select
                      name="category_id"
                      value={form.category_id}
                      onChange={updateForm}
                      required
                    >
                      <option value="">
                        Select Category
                      </option>

                      {categories.map(category => (
                        <option
                          key={category.id}
                          value={category.id}
                        >
                          {category.category_name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Expense Date *
                    <input
                      type="date"
                      name="expense_date"
                      value={form.expense_date}
                      onChange={updateForm}
                      required
                    />
                  </label>

                  <label>
                    Amount (₹) *
                    <input
                      type="number"
                      name="amount"
                      min="0.01"
                      step="0.01"
                      value={form.amount}
                      onChange={updateForm}
                      required
                    />
                  </label>

                  <label>
                    Payment Mode *
                    <select
                      name="payment_mode"
                      value={form.payment_mode}
                      onChange={updateForm}
                    >
                      {PAYMENT_MODES.map(mode => (
                        <option key={mode} value={mode}>
                          {mode.replaceAll('_', ' ')}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="exp-full">
                    Transaction Reference
                    <input
                      name="transaction_reference"
                      maxLength={150}
                      value={form.transaction_reference}
                      onChange={updateForm}
                      placeholder="UPI reference or bank details"
                    />
                  </label>

                  <label className="exp-full">
                    Description *
                    <textarea
                      name="description"
                      rows="3"
                      maxLength={500}
                      value={form.description}
                      onChange={updateForm}
                      required
                    />
                  </label>

                </div>
              </fieldset>

              {attempted && !saving && (
                <p>
                  Save result is uncertain. Retry the same
                  request without changing the details.
                </p>
              )}

              <div className="exp-modal-actions">
                <button
                  type="button"
                  className="exp-btn"
                  disabled={saving || attempted}
                  onClick={() => setShowForm(false)}
                >
                  Close
                </button>

                <button
                  type="submit"
                  className="exp-btn exp-primary"
                  disabled={saving}
                >
                  {saving
                    ? 'Saving...'
                    : attempted
                      ? 'Retry Save'
                      : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {cancelItem && (
        <div className="exp-overlay">
          <div
            className="exp-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="expense-cancel-title"
          >
            <h2 id="expense-cancel-title">
              Cancel Expense
            </h2>

            <p>
              {cancelItem.expense_code} — {' '}
              {money(cancelItem.amount)}
            </p>

            <p>
              Cancel only an incorrect expense record.
              Cancellation does not refund a payment.
              The original record will be retained.
            </p>

            {formError && (
              <div className="exp-error">
                {formError}
              </div>
            )}

            <form onSubmit={confirmCancellation}>
              <label>
                Cancellation Reason *
                <textarea
                  rows="3"
                  value={reason}
                  maxLength={500}
                  onChange={event =>
                    setReason(event.target.value)
                  }
                  required
                  disabled={saving}
                />
              </label>

              <div className="exp-modal-actions">
                <button
                  type="button"
                  className="exp-btn"
                  disabled={saving}
                  onClick={() => setCancelItem(null)}
                >
                  Close
                </button>

                <button
                  type="submit"
                  className="exp-btn exp-danger"
                  disabled={saving || !reason.trim()}
                >
                  {saving
                    ? 'Processing...'
                    : 'Confirm Cancellation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </section>
  )
}
