import { useState, useRef } from 'react'

import {
  Download,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  FileDown
} from 'lucide-react'

import {
  exportDisbursementExcel,
  exportDisbursementPDF,
  exportDisbursementCSV
} from '../utils/disbursementExport'

import '../styles/disbursement-export.css'

export default function DisbursementExportActions({
  loans,
  filters,
  disabled = false
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const locked = useRef(false)

  const unavailable =
    disabled || !loans?.length || Boolean(busy)

  async function run(type) {
    if (unavailable || locked.current) return

    locked.current = true
    setBusy(type)
    setOpen(false)
    setError('')

    try {
      if (type === 'excel') {
        await exportDisbursementExcel(loans, filters)
      } else if (type === 'pdf') {
        await exportDisbursementPDF(loans, filters)
      } else {
        exportDisbursementCSV(loans, filters)
      }
    } catch (err) {
      setError(err.message || 'Export failed.')
    } finally {
      locked.current = false
      setBusy('')
    }
  }

  return (
    <div
      className="disbursement-export"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false)
        }
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') setOpen(false)
      }}
    >
      <button
        type="button"
        className="disbursement-export-button"
        disabled={unavailable}
        aria-expanded={open && !unavailable}
        onClick={() => setOpen(value => !value)}
      >
        <Download size={16}/>
        {busy ? 'Generating...' : 'Export'}
        <ChevronDown size={15}/>
      </button>

      {open && !unavailable && (
        <div className="disbursement-export-menu">
          <button
            type="button"
            onClick={() => run('excel')}
          >
            <FileSpreadsheet size={18} color="#15803d"/>
            Download Excel
          </button>

          <button
            type="button"
            onClick={() => run('pdf')}
          >
            <FileText size={18} color="#b91c1c"/>
            Download PDF
          </button>

          <button
            type="button"
            onClick={() => run('csv')}
          >
            <FileDown size={18} color="#475569"/>
            Download CSV
          </button>
        </div>
      )}

      {error && (
        <p className="disbursement-export-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
