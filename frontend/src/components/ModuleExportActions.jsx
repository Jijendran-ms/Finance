import {useRef, useState} from 'react'
import {
  Download,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  FileDown
} from 'lucide-react'

import {
  exportExcel,
  exportPDF,
  exportCSV
} from '../utils/moduleExport'

import '../styles/disbursement-export.css'
import '../styles/module-export.css'

export default function ModuleExportActions({
  loadReport,
  disabled = false
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)

  async function run(format) {
    if (disabled || locked.current) return

    locked.current = true
    setOpen(false)
    setBusy(true)
    setError('')

    try {
      const report = await loadReport()

      if (!report?.sections?.some(section => section.rows.length)) {
        throw new Error('No matching records to export.')
      }

      if (format === 'excel') await exportExcel(report)
      if (format === 'pdf') await exportPDF(report)
      if (format === 'csv') exportCSV(report)
    } catch (err) {
      setError(
        err.response?.data?.message ||
        err.message ||
        'Unable to generate export.'
      )
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  return (
    <div className="module-export"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false)
        }
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') setOpen(false)
      }}>

      <button
        type="button"
        className="module-export-button"
        disabled={disabled || busy}
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}>
        <Download size={16}/>
        {busy ? 'Exporting...' : 'Export'}
        <ChevronDown size={14}/>
      </button>

      {open && (
        <div className="module-export-menu">
          <button type="button" onClick={() => run('excel')}>
            <FileSpreadsheet size={17}/> Download Excel
          </button>

          <button type="button" onClick={() => run('pdf')}>
            <FileText size={17}/> Download PDF
          </button>

          <button type="button" onClick={() => run('csv')}>
            <FileDown size={17}/> Download CSV
          </button>
        </div>
      )}

      {error && (
        <div className="module-export-error" role="alert">
          {error}
        </div>
      )}
    </div>
  )
}
