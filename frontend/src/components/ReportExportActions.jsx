import { useState } from 'react'

import {
  FileSpreadsheet,
  FileText,
  Download
} from 'lucide-react'

import {
  exportExcel,
  exportPDF
} from '../utils/reportExport'

export default function ReportExportActions({
  data,
  loading,
  onCSV
}) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const disabled = !data || loading || Boolean(busy)

  async function run(type) {
    setBusy(type)
    setError('')

    try {
      if (type === 'excel') {
        await exportExcel(data)
      } else {
        await exportPDF(data)
      }
    } catch (err) {
      setError(err.message || 'Report export failed.')
    } finally {
      setBusy('')
    }
  }

  return <div className="fr-export-container">

    <div className="fr-export-actions">

      <button
        type="button"
        className="fr-export-button excel"
        disabled={disabled}
        onClick={() => run('excel')}
      >
        <FileSpreadsheet size={17}/>
        {busy === 'excel'
          ? 'Generating...'
          : 'Download Excel'}
      </button>

      <button
        type="button"
        className="fr-export-button pdf"
        disabled={disabled}
        onClick={() => run('pdf')}
      >
        <FileText size={17}/>
        {busy === 'pdf'
          ? 'Generating...'
          : 'Download PDF'}
      </button>

      

      <button
        type="button"
        className="fr-export-button csv"
        disabled={disabled}
        onClick={onCSV}
      >
        <Download size={17}/>
        Download CSV
      </button>

    </div>

    {error &&
      <p className="fr-error" role="alert">{error}</p>}

  </div>
}
