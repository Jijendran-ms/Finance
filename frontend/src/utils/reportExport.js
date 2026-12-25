import {
  getDuePayments,
  getPortfolioAnalytics
} from '../services/api'

const metrics = [
  ['Total Collections', 'total_inflow'],
  ['Net Loan Disbursements', 'total_disbursements'],
  ['Principal Received', 'principal_received'],
  ['Interest Received', 'interest_received'],
  ['Processing Fees', 'processing_fee'],
  ['Operating Expenses', 'total_expenses'],
  ['Total Outflow', 'total_outflow'],
  ['Net Cash Flow', 'net_cash_flow'],
  ['Net Operating Income', 'net_operating_income']
]

function amount(value) {
  if (value == null) return 'Not available'

  const number = Number(value)

  if (!Number.isFinite(number)) {
    throw new Error('Invalid financial value.')
  }

  return number
}

async function buildReport(data) {
  if (!data?.summary) {
    throw new Error('Financial report is unavailable.')
  }

  const [recovery, portfolio] = await Promise.all([
    getDuePayments({
      status: 'ALL',
      limit: 1,
      offset: 0
    }),
    getPortfolioAnalytics()
  ])

  const p = portfolio.summary

  if (
    Number(p.total_disbursed_loans) !==
    portfolio.loans.length
  ) {
    throw new Error(
      'Complete portfolio records are unavailable. ' +
      'Export stopped to prevent an incomplete report.'
    )
  }

  if (Number(p.review_required) > 0) {
    throw new Error(
      'Portfolio contains records requiring financial review.'
    )
  }

  const generated = new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata'
  })

  return [
    {
      name: 'Financial Summary',
      note: `Period: ${data.from} to ${data.to}`,
      headers: ['Financial Metric', 'Amount (INR)'],
      rows: metrics.map(([label, key]) => [
        label,
        amount(data.summary[key])
      ])
    },
    {
      name: 'Monthly Performance',
      note: `Period: ${data.from} to ${data.to}`,
      headers: [
        'Month', 'Collections', 'Disbursements',
        'Expenses', 'Interest', 'Fees', 'Net Cash Flow'
      ],
      rows: data.monthly.map(row => [
        row.report_month,
        amount(row.collections),
        amount(row.disbursements),
        amount(row.expenses),
        amount(row.interest),
        amount(row.processing_fees),
        amount(row.net_cash_flow)
      ])
    },
    {
      name: 'Expense Breakdown',
      note: `Period: ${data.from} to ${data.to}`,
      headers: ['Category', 'Transactions', 'Amount (INR)'],
      rows: data.expense_categories.map(row => [
        row.category_name,
        Number(row.expense_count),
        amount(row.amount)
      ])
    },
    {
      name: 'Loan Recovery',
      note: `Current position: ${recovery.server_date}`,
      headers: ['Due Status', 'Installments', 'Amount (INR)'],
      rows: [
        ...recovery.summary.map(row => [
          row.due_status,
          Number(row.installment_count),
          amount(row.outstanding)
        ]),
        [
          'Collected Today',
          Number(recovery.collections.receipt_count),
          amount(recovery.collections.collected_today)
        ]
      ]
    },
    {
      name: 'Overdue Aging',
      note: `Current position: ${recovery.server_date}`,
      headers: ['Days', 'Installments', 'Amount (INR)'],
      rows: recovery.aging.map(row => [
        row.bucket,
        Number(row.installment_count),
        amount(row.outstanding)
      ])
    },
    {
      name: 'Portfolio Summary',
      note: `All-time balances. Generated: ${generated}`,
      headers: ['Portfolio Metric', 'Value'],
      rows: [
        ['Disbursed Principal', amount(p.disbursed_principal)],
        ['Recovered Principal', amount(p.recovered_principal)],
        ['Outstanding Principal', amount(p.outstanding_principal)],
        ['Known Outstanding Interest', amount(p.known_outstanding_interest)],
        ['Principal Recovery Rate (%)', amount(p.principal_recovery_rate)],
        ['Loans Without Schedule', Number(p.schedule_pending)],
        ['Review Required', Number(p.review_required)]
      ]
    },
    {
      name: 'Loan-wise Outstanding',
      note: 'Interest is unknown for loans without schedules.',
      headers: [
        'Loan ID', 'Disbursed Principal',
        'Recovered Principal', 'Outstanding Principal',
        'Outstanding Interest', 'Schedule Status'
      ],
      rows: portfolio.loans.map(row => [
        String(row.loan_id),
        amount(row.disbursed_principal),
        amount(row.recovered_principal),
        amount(row.outstanding_principal),
        amount(row.outstanding_interest),
        row.schedule_status
      ])
    }
  ]
}

export async function exportExcel(data) {
  const { default: writeExcelFile } =
    await import('write-excel-file/browser')

  const sections = await buildReport(data)

  function textCell(value) {
    return {
      type: String,
      value: String(value ?? '')
    }
  }

  const sheets = sections.map(section => ({
    sheet: section.name,

    columns: section.headers.map((_, index) => ({
      width: index === 0 ? 36 : 24
    })),

    data: [
      [{
        ...textCell('SENTHUR MURUGAN FINANCE'),
        fontWeight: 'bold',
        fontSize: 16,
        color: '#172B45'
      }],

      [textCell(section.name)],

      [textCell(section.note)],

      [],

      section.headers.map(header => ({
        ...textCell(header),
        fontWeight: 'bold',
        backgroundColor: '#172B45',
        color: '#FFFFFF'
      })),

      ...section.rows.map(row =>
        row.map(value =>
          typeof value === 'number'
            ? {
                type: Number,
                value,
                format: '#,##0.00'
              }
            : textCell(value)
        )
      )
    ]
  }))

  const filename =
    `SM_Finance_Report_${data.from}_${data.to}.xlsx`

  await writeExcelFile(sheets).toFile(filename)
}

export async function exportPDF(data, print = false) {
  const { jsPDF } = await import('jspdf')
  const { default: autoTable } =
    await import('jspdf-autotable')

  const sections = await buildReport(data)

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  })

  function display(value) {
    return typeof value === 'number'
      ? value.toLocaleString('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        })
      : String(value ?? '')
  }

  sections.forEach((section, index) => {
    if (index > 0) doc.addPage()

    doc.setFillColor(23, 43, 69)
    doc.rect(0, 0, 297, 24, 'F')

    doc.setTextColor(255, 255, 255)
    doc.setFontSize(18)
    doc.text('SENTHUR MURUGAN FINANCE', 14, 15)

    doc.setTextColor(23, 43, 69)
    doc.setFontSize(14)
    doc.text(section.name, 14, 34)

    doc.setFontSize(10)
    doc.text(section.note, 14, 41)

    autoTable(doc, {
      startY: 47,
      head: [section.headers],
      body: section.rows.map(row => row.map(display)),
      theme: 'striped',
      margin: {
        top: 15,
        bottom: 20
      },
      styles: {
        fontSize: 9,
        cellPadding: 3,
        overflow: 'linebreak'
      },
      headStyles: {
        fillColor: [23, 43, 69],
        textColor: [255, 255, 255]
      },
      alternateRowStyles: {
        fillColor: [243, 246, 250]
      }
    })
  })

  const pages = doc.getNumberOfPages()

  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)
    doc.setFontSize(9)
    doc.setTextColor(100, 116, 139)

    doc.text(
      'SM FINANCE | Confidential | All monetary values in INR',
      14, 199
    )

    doc.text(
      `Page ${page} of ${pages}`,
      282, 199,
      { align: 'right' }
    )
  }

  if (print) doc.autoPrint()

  doc.save(
    `SM_Finance_Report_${data.from}_${data.to}.pdf`
  )
}
