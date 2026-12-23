import { useEffect, useState } from 'react'
import {
  Button, DataTable, Field, PageHeading, Panel
} from '../components/ui'

import {
  getLoanProducts,
  createLoanProduct,
  updateLoanProduct
} from '../services/api'

const fields = [
  { key:'product_code', label:'Product code', required:true, maxLength:20 },
  { key:'product_name', label:'Product name', required:true, maxLength:100 },
  { key:'category', label:'Category', options:['LOAN','GOLD'], required:true },
  { key:'description', label:'Description', maxLength:255 },

  { key:'min_amount', label:'Minimum amount (₹)', step:'0.01' },
  { key:'max_amount', label:'Maximum amount (₹)', step:'0.01' },
  { key:'interest_rate', label:'Interest rate (%)', step:'0.0001' },

  { key:'interest_period', label:'Interest period',
    options:['DAILY','WEEKLY','MONTHLY','ANNUAL'] },

  { key:'interest_method', label:'Interest method',
    options:['FLAT','REDUCING_BALANCE'] },

  { key:'repayment_frequency', label:'Repayment frequency',
    options:['DAILY','WEEKLY','MONTHLY','AT_MATURITY'] },

  { key:'min_tenure', label:'Minimum tenure', step:'1', min:1 },
  { key:'max_tenure', label:'Maximum tenure', step:'1', min:1 },

  { key:'tenure_unit', label:'Tenure unit',
    options:['DAYS','WEEKS','MONTHS'] },

  { key:'processing_fee_type', label:'Processing fee type',
    options:['FIXED','PERCENTAGE'] },

  { key:'processing_fee',
    label:'Processing fee value (₹ or %)', step:'0.01' },

  { key:'status', label:'Status',
    options:['DRAFT','ACTIVE','INACTIVE'], required:true }
]

const newProduct = {
  ...Object.fromEntries(fields.map(f => [f.key, ''])),
  category: 'LOAN',
  status: 'DRAFT'
}

const money = value => value == null
  ? 'Not configured'
  : Number(value).toLocaleString('en-IN', {
      style:'currency',
      currency:'INR'
    })

function errorMessage(error) {
  return error.response?.data?.message ||
    'Unable to complete the request.'
}

export default function LoanProductMasterPage({ user }) {
  const canEdit = user?.role === 'ADMIN' || user?.permissions?.loanProducts?.includes('edit')

  const [rows, setRows] = useState([])
  const [form, setForm] = useState(null)
  const [editingId, setEditingId] = useState(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    getLoanProducts(controller.signal)
      .then(data => {
        if (!controller.signal.aborted) setRows(data)
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(errorMessage(err))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [])

  function openForm(row) {
    setError('')
    setMessage('')
    setEditingId(row?.id ?? null)

    setForm(row
      ? Object.fromEntries(fields.map(f => [f.key, row[f.key] ?? '']))
      : { ...newProduct })
  }

  async function refresh() {
    setLoading(true)

    try {
      setRows(await getLoanProducts())
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')

    try {
      if (editingId === null) {
        await createLoanProduct(form)
      } else {
        await updateLoanProduct(editingId, form)
      }

      setForm(null)
      setMessage('Loan product saved successfully.')
      await refresh()

    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const filtered = rows.filter(row =>
    (!status || row.status === status) &&
    `${row.product_code} ${row.product_name}`
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  )

  const columns = [
    { key:'product_code', label:'Code' },
    { key:'product_name', label:'Product name' },
    { key:'category', label:'Category' },

    { key:'min_amount', label:'Min amount',
      render:r => money(r.min_amount) },

    { key:'max_amount', label:'Max amount',
      render:r => money(r.max_amount) },

    { key:'interest_rate', label:'Interest',
      render:r => r.interest_rate == null
        ? 'Not configured'
        : `${r.interest_rate}% / ${r.interest_period || 'Not configured'}` },

    { key:'status', label:'Status',
      render:r => <span className={
        'badge ' + (
          r.status === 'ACTIVE' ? 'green' :
          r.status === 'DRAFT' ? 'amber' : 'red'
        )
      }>{r.status}</span> },

    ...(canEdit ? [{ key:'actions', label:'Action',
      render:r => <Button
        variant="secondary"
        disabled={saving}
        onClick={() => openForm(r)}
      >Edit</Button> }] : [])
  ]

  return <>
    <PageHeading
      title="Loan Product Master"
      description="Configure loan terms and manage product availability."
      action={
        canEdit &&
        <Button disabled={saving} onClick={() => openForm(null)}>
          + Add Product
        </Button>
      }
    />

    {message &&
      <div className="notice" role="status">{message}</div>}

    {error &&
      <div className="notice" role="alert">{error}</div>}

    {form &&
      <Panel title={editingId === null ? 'Add Product' : 'Edit Product'}>

        <form className="form-grid" onSubmit={save}>

          {fields.map(f => {
            const locked = saving || (
              editingId !== null &&
              ['product_code','category'].includes(f.key)
            )

            const change = event => setForm(previous => ({
              ...previous,
              [f.key]: event.target.value
            }))

            return <Field key={f.key} label={f.label}>

              {f.options
                ? <select
                    value={form[f.key]}
                    onChange={change}
                    required={f.required}
                    disabled={locked}
                  >
                    <option value="">Select</option>

                    {f.options.map(value =>
                      <option key={value} value={value}>
                        {value.replaceAll('_',' ')}
                      </option>
                    )}
                  </select>

                : <input
                    type={f.step ? 'number' : 'text'}
                    step={f.step}
                    min={f.step ? (f.min ?? 0) : undefined}
                    maxLength={f.maxLength}
                    required={f.required}
                    disabled={locked}
                    value={form[f.key]}
                    onChange={change}
                  />}

            </Field>
          })}

          <div className="notice">
            Keep incomplete products in DRAFT status.
            All terms are required before activation.
          </div>

          <div className="form-actions">
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save Product'}
            </Button>

            <Button
              variant="secondary"
              disabled={saving}
              onClick={() => setForm(null)}
            >
              Cancel
            </Button>
          </div>

        </form>
      </Panel>
    }

    <Panel
      title="Loan products"
      subtitle={loading ? 'Loading…' : `${filtered.length} products`}
    >

      <div className="filters">

        <input
          type="search"
          aria-label="Search products"
          placeholder="Search code or product name"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />

        <select
          aria-label="Filter by status"
          value={status}
          onChange={e => setStatus(e.target.value)}
        >
          <option value="">All statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
        </select>

        <Button
          variant="secondary"
          disabled={loading || saving}
          onClick={() => { setError(''); refresh() }}
        >
          Refresh
        </Button>

      </div>

      {loading
        ? <div className="notice" role="status">Loading products…</div>
        : <DataTable
            rows={filtered}
            columns={columns}
            empty="No products found."
          />}

    </Panel>
  </>
}
