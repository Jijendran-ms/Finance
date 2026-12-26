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

const AGING_BUCKETS = [
  '1-7',
  '8-30',
  '31-60',
  '61-90',
  '90+'
]

function recoveryRow(recovery, status, label) {
  const row = recovery.summary.find(
    item => item.due_status === status
  )

  return [
    label,
    Number(row?.installment_count ?? 0),
    amount(row?.outstanding ?? '0.00')
  ]
}

function agingRows(recovery) {
  return AGING_BUCKETS.map(bucket => {
    const row = recovery.aging.find(
      item => item.bucket === bucket
    )

    return [
      bucket === '90+'
        ? 'Above 90 days'
        : `${bucket} days`,
      Number(row?.installment_count ?? 0),
      amount(row?.outstanding ?? '0.00')
    ]
  })
}

function efficiencyRows(data) {
  if (!data || !data.available) {
    throw new Error(
      'Collection efficiency data is unavailable or requires review.'
    )
  }

  return [
    ['Scheduled Due', amount(data.scheduled_due)],
    ['Amount Recovered', amount(data.amount_recovered)],
    ['Pending Collection', amount(data.pending_collection)],
    [
      'Collection Efficiency (%)',
      data.collection_efficiency == null
        ? 'N/A'
        : amount(data.collection_efficiency)
    ],
    ['Early Collection', amount(data.early_collection)],
    ['On-time Collection', amount(data.on_time_collection)],
    ['Late Collection', amount(data.late_collection)],
    ['Scheduled Installments', Number(data.installment_count)],
    ['Fully Paid', Number(data.fully_paid_count)],
    ['Partially Paid', Number(data.partial_paid_count)],
    ['Unpaid', Number(data.unpaid_count)],
    ['Review Required', Number(data.review_required)]
  ]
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
    getPortfolioAnalytics(undefined, {
      mode: 'EXPORT'
    })
  ])

  if (
    !Array.isArray(recovery.summary) ||
    !Array.isArray(recovery.aging) ||
    !recovery.collections
  ) {
    throw new Error(
      'Loan recovery information is incomplete.'
    )
  }

  if (Number(recovery.review_required ?? 0) > 0) {
    throw new Error(
      'Some installments require financial review. ' +
      'Resolve these records before exporting.'
    )
  }

  if (
    portfolio.mode !== 'EXPORT' ||
    !Array.isArray(portfolio.loans) ||
    portfolio.has_more !== false ||
    Number(portfolio.total) !== portfolio.loans.length ||
    new Set(
      portfolio.loans.map(loan => String(loan.loan_id))
    ).size !== portfolio.loans.length
  ) {
    throw new Error(
      'Complete portfolio verification failed. Export stopped.'
    )
  }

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
      name: 'Collection Efficiency',
      note: `Due-date reporting period: ${data.from} to ${data.to}`,
      headers: ['Collection Metric', 'Value'],
      rows: efficiencyRows(data.collection_efficiency)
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
      headers: [
        'Recovery Metric',
        'Record Count',
        'Amount (INR)'
      ],
      rows: [
        recoveryRow(
          recovery,
          'DUE_TODAY',
          "Today's Due (Installments)"
        ),
        [
          'Collected Today (Receipts)',
          Number(recovery.collections.receipt_count),
          amount(recovery.collections.collected_today)
        ],
        recoveryRow(
          recovery,
          'OVERDUE',
          'Total Overdue (Installments)'
        ),
        recoveryRow(
          recovery,
          'UPCOMING',
          'Upcoming Due (Installments)'
        )
      ]
    },
    {
      name: 'Overdue Aging',
      note: `Current position: ${recovery.server_date}`,
      headers: [
        'Overdue Period',
        'Installments',
        'Amount (INR)'
      ],
      rows: agingRows(recovery)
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

const BRAND = {
  name: 'SENTHUR MURUGAN FINANCE',
  navy: '#172B45',
  gold: '#C49A45',
  muted: '#64748B',
  light: '#F1F5F9',
  white: '#FFFFFF',
  red: '#B91C1C',
  green: '#15803D'
}

function valueKind(section, row, column) {

  if (
    section.name === 'Collection Efficiency' &&
    column === 1
  ) {
    if (row[0] === 'Collection Efficiency (%)') {
      return 'percent'
    }

    if ([
      'Scheduled Installments',
      'Fully Paid',
      'Partially Paid',
      'Unpaid',
      'Review Required'
    ].includes(row[0])) {
      return 'count'
    }
  }

  if (section.name === 'Portfolio Summary' && column === 1) {
    if (row[0] === 'Principal Recovery Rate (%)') {
      return 'percent'
    }

    if (
      row[0] === 'Loans Without Schedule' ||
      row[0] === 'Review Required'
    ) {
      return 'count'
    }
  }

  if (
    ['Expense Breakdown', 'Loan Recovery', 'Overdue Aging']
      .includes(section.name) &&
    column === 1
  ) {
    return 'count'
  }

  return 'money'
}

function displayValue(section, row, column) {
  const value = row[column]

  if (typeof value !== 'number') {
    return String(value ?? '')
  }

  const kind = valueKind(section, row, column)

  if (kind === 'count') {
    return value.toLocaleString('en-IN', {
      maximumFractionDigits: 0
    })
  }

  const formatted = value.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })

  return kind === 'percent'
    ? `${formatted}%`
    : formatted
}

function generatedAt() {
  return new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata'
  })
}

function isTotalRow(row) {
  return [
    'Total Collections',
    'Total Outflow',
    'Net Cash Flow',
    'Net Operating Income',
    'Outstanding Principal'
  ].includes(row[0])
}

export async function exportExcel(data) {
  const { default: writeExcelFile } =
    await import('write-excel-file/browser')

  const sections = await buildReport(data)
  const generated = generatedAt()

  function textCell(value, style = {}) {
    return {
      type: String,
      value: String(value ?? ''),
      ...style
    }
  }

  const sheets = sections.map(section => ({
    sheet: section.name,

    columns: section.headers.map((_, index) => ({
      width: index === 0 ? 38 : 25
    })),

    data: [
      [{
        ...textCell(BRAND.name),
        fontWeight: 'bold',
        fontSize: 16,
        textColor: BRAND.navy
      }],

      [{
        ...textCell(section.name.toUpperCase()),
        fontWeight: 'bold',
        fontSize: 13,
        textColor: BRAND.gold
      }],

      [textCell(section.note)],

      [textCell(`Generated: ${generated} IST`)],

      [textCell('Confidential | All monetary values in INR')],

      [],

      section.headers.map(header => ({
        ...textCell(header),
        fontWeight: 'bold',
        backgroundColor: BRAND.navy,
        textColor: BRAND.white
      })),

      ...section.rows.map((row, rowIndex) =>
        row.map((value, column) => {
          const highlighted = isTotalRow(row)

          const style = {
            backgroundColor: highlighted
              ? '#E2E8F0'
              : rowIndex % 2 === 0
                ? BRAND.light
                : BRAND.white,

            fontWeight: highlighted
              ? 'bold'
              : 'normal'
          }

          if (typeof value !== 'number') {
            return textCell(value, {
              ...style,
              textColor: BRAND.navy
            })
          }

          const kind = valueKind(section, row, column)

          const format = kind === 'count'
            ? '#,##0'
            : kind === 'percent'
              ? '0.00%'
              : '#,##0.00;[Red](#,##0.00)'

          return {
            type: Number,

            value: kind === 'percent'
              ? value / 100
              : value,

            format,

            ...style,

            textColor: value < 0
              ? BRAND.red
              : BRAND.navy
          }
        })
      )
    ]
  }))

  await writeExcelFile(sheets).toFile(
    `SM_Finance_Report_${data.from}_${data.to}.xlsx`
  )
}

export async function exportPDF(data) {
  const { jsPDF } = await import('jspdf')

  const { default: autoTable } =
    await import('jspdf-autotable')

  const sections = await buildReport(data)

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  })

  const generated = generatedAt()

  let logo = null

  try {
    const response = await fetch(
      `${import.meta.env.BASE_URL}Vel.png`
    )

    if (response.ok) {
      const blob = await response.blob()

      logo = await new Promise((resolve, reject) => {
        const reader = new FileReader()

        reader.onload = () => resolve(reader.result)
        reader.onerror = reject

        reader.readAsDataURL(blob)
      })
    }
  } catch {
    logo = null
  }

  doc.setProperties({
    title: 'SM Finance Financial Report',
    author: BRAND.name,
    subject: `${data.from} to ${data.to}`,
    creator: 'SM Finance Management System'
  })

  function drawHeader(section) {
    doc.setFillColor(23, 43, 69)
    doc.rect(0, 0, 297, 27, 'F')

    doc.setFillColor(196, 154, 69)
    doc.rect(0, 27, 297, 1.2, 'F')

    let titleX = 14

    if (logo) {
      try {
        const props = doc.getImageProperties(logo)
        const scale = Math.min(
          17 / props.width,
          17 / props.height
        )

        doc.addImage(
          logo,
          'PNG',
          14,
          5,
          props.width * scale,
          props.height * scale
        )

        titleX = 36
      } catch {
        titleX = 14
      }
    }

    doc.setFont('helvetica', 'bold')
    doc.setTextColor(255, 255, 255)
    doc.setFontSize(18)
    doc.text(BRAND.name, titleX, 13)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.text(
      'FINANCIAL REPORT & ANALYTICS',
      titleX,
      20
    )

    doc.setTextColor(23, 43, 69)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(15)
    doc.text(section.name, 14, 37)

    doc.setFont('helvetica', 'normal')
    doc.setTextColor(100, 116, 139)
    doc.setFontSize(9)
    doc.text(section.note, 14, 44)

    doc.text(
      `Generated: ${generated} IST`,
      283,
      37,
      { align: 'right' }
    )
  }

  sections.forEach((section, index) => {
    if (index > 0) {
      doc.addPage()
    }

    autoTable(doc, {
      startY: 51,

      head: [section.headers],

      body: section.rows.map(row =>
        row.map((_, column) =>
          displayValue(section, row, column)
        )
      ),

      theme: 'striped',

      margin: {
        top: 51,
        left: 14,
        right: 14,
        bottom: 22
      },

      styles: {
        font: 'helvetica',
        fontSize: 9,
        cellPadding: 3,
        overflow: 'linebreak',
        textColor: [23, 43, 69]
      },

      headStyles: {
        fillColor: [23, 43, 69],
        textColor: [255, 255, 255],
        fontStyle: 'bold'
      },

      alternateRowStyles: {
        fillColor: [241, 245, 249]
      },

      didParseCell(cell) {
        if (cell.section !== 'body') return

        const row = section.rows[cell.row.index]
        if (!row) return

        const value = row[cell.column.index]

        if (typeof value === 'number') {
          cell.cell.styles.halign = 'right'

          if (value < 0) {
            cell.cell.styles.textColor = [185, 28, 28]
          }
        }

        if (isTotalRow(row)) {
          cell.cell.styles.fontStyle = 'bold'
          cell.cell.styles.fillColor = [226, 232, 240]
        }
      },

      willDrawPage() {
        drawHeader(section)
      }
    })

    if (section.rows.length === 0) {
      doc.setFontSize(10)
      doc.setTextColor(100, 116, 139)
      doc.text(
        'No records available for this section.',
        14,
        doc.lastAutoTable.finalY + 8
      )
    }
  })

  const pages = doc.getNumberOfPages()

  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)

    doc.setDrawColor(203, 213, 225)
    doc.line(14, 192, 283, 192)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(100, 116, 139)

    doc.text(
      'SM FINANCE | Confidential | All monetary values in INR',
      14,
      199
    )

    doc.text(
      `Page ${page} of ${pages}`,
      283,
      199,
      { align: 'right' }
    )
  }

  doc.save(
    `SM_Finance_Report_${data.from}_${data.to}.pdf`
  )
}
