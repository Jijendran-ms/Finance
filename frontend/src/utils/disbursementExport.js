const BRAND = 'SENTHUR MURUGAN FINANCE'
const NAVY = '#172B45'
const GOLD = '#C49A45'

const headers = [
  'Loan ID',
  'Customer ID',
  'Customer Name',
  'Loan Product',
  'Approved Principal (INR)',
  'Processing Fee (INR)',
  'Net Amount (INR)',
  'Status',
  'Amount Type',
  'Payment Date',
  'Payment Mode',
  'Transaction Reference',
  'Recorded By',
  'Remarks'
]

const moneyColumns = new Set([4, 5, 6])

function money(value) {
  if (value == null || value === '') return 'N/A'

  const number = Number(value)

  if (!Number.isFinite(number) || number < 0) {
    throw new Error('Invalid financial amount in loan records.')
  }

  return number
}

function label(value) {
  return String(value ?? '')
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/\b\w/g, c => c.toUpperCase())
}

function dateValue(value) {
  return value ? String(value).slice(0, 10) : ''
}

function generatedAt() {
  return new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata'
  })
}

function filename(extension) {
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date())

  return `SM_Finance_Loan_Disbursement_${date}.${extension}`
}

function buildReport(loans, filters = {}) {
  if (!Array.isArray(loans) || !loans.length) {
    throw new Error('No matching loan records to export.')
  }

  const rows = loans.map(loan => {
    const recorded =
      loan.disbursement_status === 'DISBURSED'

    return [
      String(loan.record_code ?? ''),
      String(loan.customer_code ?? ''),
      loan.customer_name ?? '',
      loan.product ?? '',
      money(loan.approved_amount),
      money(loan.processing_fee_amount),
      money(loan.net_disbursement_amount),
      label(loan.disbursement_status),
      recorded ? 'Recorded payment' : 'Preview only',
      recorded ? dateValue(loan.disbursement_date) : '',
      recorded ? label(loan.payment_mode) : '',
      recorded ? loan.transaction_reference ?? '' : '',
      recorded ? loan.disbursed_by_name ?? '' : '',
      recorded
        ? loan.disbursement_remarks ?? ''
        : loan.review_reason ?? ''
    ]
  })

  const ready = loans.filter(
    row => row.disbursement_status === 'READY'
  )

  const disbursed = loans.filter(
    row => row.disbursement_status === 'DISBURSED'
  )

  const review = loans.filter(
    row => row.disbursement_status === 'REVIEW_REQUIRED'
  )

  function total(records, key) {
    let paise = 0n

    for (const record of records) {
      const value = money(record[key])

      if (typeof value !== 'number') return 'N/A'

      const minor = Math.round(value * 100)

      if (!Number.isSafeInteger(minor)) {
        throw new Error('Amount exceeds safe reporting range.')
      }

      paise += BigInt(minor)
    }

    if (paise > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error('Total exceeds safe reporting range.')
    }

    return Number(paise) / 100
  }

  const summary = [
    ['Matching applications', loans.length, 'count'],
    ['Ready for disbursement', ready.length, 'count'],
    ['Disbursed applications', disbursed.length, 'count'],
    ['Review required', review.length, 'count'],
    [
      'Ready approved principal',
      total(ready, 'approved_amount'),
      'money'
    ],
    [
      'Ready net payable',
      total(ready, 'net_disbursement_amount'),
      'money'
    ],
    [
      'Recorded disbursed principal',
      total(disbursed, 'approved_amount'),
      'money'
    ],
    [
      'Recorded processing fees',
      total(disbursed, 'processing_fee_amount'),
      'money'
    ],
    [
      'Actual net disbursement',
      total(disbursed, 'net_disbursement_amount'),
      'money'
    ]
  ]

  return {
    rows,
    summary,
    generated: generatedAt(),
    filterNote:
      `Status: ${label(filters.status || 'ALL')} | ` +
      `Search: ${filters.query || 'None'}`
  }
}

function displayMoney(value) {
  if (typeof value !== 'number') return String(value)

  return value.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
}

function textCell(value, style = {}) {
  return {
    type: String,
    value: String(value ?? ''),
    ...style
  }
}

function excelCell(value, kind, style = {}) {
  if (typeof value !== 'number') {
    return textCell(value, style)
  }

  return {
    type: Number,
    value,
    format: kind === 'count' ? '#,##0' : '#,##0.00',
    ...style
  }
}

function excelHeader(value) {
  return textCell(value, {
    fontWeight: 'bold',
    backgroundColor: NAVY,
    textColor: '#FFFFFF'
  })
}

function excelIntro(title, report) {
  return [
    [textCell(BRAND, {
      fontSize: 16,
      fontWeight: 'bold',
      textColor: NAVY
    })],
    [textCell(title, {
      fontSize: 13,
      fontWeight: 'bold',
      textColor: GOLD
    })],
    [textCell(`Generated: ${report.generated} IST`)],
    [textCell(report.filterNote)],
    [textCell('Confidential | All amounts in INR')],
    [textCell('Unrecorded amounts are previews only.')],
    []
  ]
}

export async function exportDisbursementExcel(
  loans, filters
) {
  const report = buildReport(loans, filters)

  const { default: writeExcelFile } =
    await import('write-excel-file/browser')

  const sheets = [
    {
      sheet: 'Disbursement Summary',
      columns: [{ width: 42 }, { width: 24 }],
      data: [
        ...excelIntro('DISBURSEMENT SUMMARY', report),
        ['Metric', 'Value'].map(excelHeader),

        ...report.summary.map(([name, value, kind], i) => {
          const style = {
            backgroundColor: i % 2
              ? '#FFFFFF'
              : '#F1F5F9',
            textColor: NAVY
          }

          return [
            textCell(name, style),
            excelCell(value, kind, style)
          ]
        })
      ]
    },
    {
      sheet: 'Loan Disbursements',
      columns: headers.map((_, i) => ({
        width: i === 13 ? 50 : i === 2 ? 28 : 24
      })),
      data: [
        ...excelIntro('LOAN DISBURSEMENT DETAILS', report),
        headers.map(excelHeader),

        ...report.rows.map((row, index) =>
          row.map((value, column) => {
            const style = {
              backgroundColor: index % 2
                ? '#FFFFFF'
                : '#F1F5F9',
              textColor: NAVY
            }

            if (column === 7) {
              style.fontWeight = 'bold'

              if (value === 'Disbursed') {
                style.backgroundColor = '#DCFCE7'
                style.textColor = '#166534'
              } else if (value === 'Ready') {
                style.backgroundColor = '#FEF3C7'
                style.textColor = '#92400E'
              } else if (value === 'Review Required') {
                style.backgroundColor = '#FEE2E2'
                style.textColor = '#B91C1C'
              }
            }

            return excelCell(value, 'money', style)
          })
        )
      ]
    }
  ]

  await writeExcelFile(sheets).toFile(filename('xlsx'))
}

async function loadLogo() {
  try {
    const response = await fetch(
      `${import.meta.env.BASE_URL}Vel.png`
    )

    if (!response.ok) return null

    const blob = await response.blob()

    return await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

export async function exportDisbursementPDF(
  loans, filters
) {
  const report = buildReport(loans, filters)

  const { jsPDF } = await import('jspdf')
  const { default: autoTable } =
    await import('jspdf-autotable')

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  })

  const logo = await loadLogo()

  doc.setProperties({
    title: 'SM Finance Loan Disbursement Report',
    author: BRAND
  })

  function drawHeader(title) {
    doc.setFillColor(23, 43, 69)
    doc.rect(0, 0, 297, 27, 'F')

    doc.setFillColor(196, 154, 69)
    doc.rect(0, 27, 297, 1.2, 'F')

    let x = 14

    if (logo) {
      try {
        const props = doc.getImageProperties(logo)
        const scale = Math.min(
          17 / props.width,
          17 / props.height
        )

        doc.addImage(
          logo, 'PNG', 14, 5,
          props.width * scale,
          props.height * scale
        )

        x = 36
      } catch {
        x = 14
      }
    }

    doc.setTextColor(255, 255, 255)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(17)
    doc.text(BRAND, x, 13)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    doc.text('LOAN DISBURSEMENT REPORT', x, 20)

    doc.setTextColor(23, 43, 69)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(14)
    doc.text(title, 14, 37)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.text(
      `Generated: ${report.generated} IST`,
      283, 37, { align: 'right' }
    )

    doc.setFontSize(8)

    const filterText = doc.splitTextToSize(
      report.filterNote, 269
    )

    doc.text(filterText.slice(0, 2), 14, 44)
  }

  const common = {
    startY: 54,
    theme: 'striped',
    margin: {
      top: 54,
      left: 14,
      right: 14,
      bottom: 22
    },
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2,
      overflow: 'linebreak',
      textColor: [23, 43, 69]
    },
    headStyles: {
      fillColor: [23, 43, 69],
      textColor: [255, 255, 255]
    },
    alternateRowStyles: {
      fillColor: [241, 245, 249]
    }
  }

  autoTable(doc, {
    ...common,
    head: [['Disbursement Metric', 'Value']],
    body: report.summary.map(([name, value, kind]) => [
      name,
      kind === 'count'
        ? String(value)
        : displayMoney(value)
    ]),
    columnStyles: {
      1: { halign: 'right' }
    },
    willDrawPage() {
      drawHeader('Disbursement Summary')
    }
  })

  doc.addPage()

  autoTable(doc, {
    ...common,
    head: [[
      'Loan ID', 'Customer ID', 'Customer',
      'Product', 'Principal', 'Fee',
      'Net Amount', 'Status', 'Amount Type'
    ]],
    body: report.rows.map(row =>
      row.slice(0, 9).map((value, index) =>
        moneyColumns.has(index)
          ? displayMoney(value)
          : String(value)
      )
    ),
    columnStyles: {
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' }
    },
    willDrawPage() {
      drawHeader('Loan Disbursement Details')
    }
  })

  doc.addPage()

  autoTable(doc, {
    ...common,
    head: [[
      'Loan ID', 'Customer', 'Status',
      'Payment Date', 'Payment Mode',
      'Reference', 'Recorded By', 'Remarks'
    ]],
    body: report.rows.map(row => [
      row[0], row[2], row[7], row[9],
      row[10], row[11], row[12], row[13]
    ]),
    willDrawPage() {
      drawHeader('Payment Records and Review Remarks')
    }
  })

  const pages = doc.getNumberOfPages()

  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)
    doc.setDrawColor(203, 213, 225)
    doc.line(14, 190, 283, 190)

    doc.setFontSize(8)
    doc.setTextColor(100, 116, 139)

    doc.text(
      'Confidential | Amounts in INR | Unrecorded amounts are previews only',
      14, 197
    )

    doc.text(
      `Page ${page} of ${pages}`,
      283, 197, { align: 'right' }
    )
  }

  doc.save(filename('pdf'))
}

function csvCell(value) {
  let text = String(value ?? '')

  // Prevent spreadsheet formula injection.
  if (
    typeof value !== 'number' &&
    ['=', '+', '-', '@'].includes(
      Array.from(text).find(
        char => char.charCodeAt(0) > 31 && char.trim() !== ''
      )
    )
  ) {
    text = "'" + text
  }

  return '"' + text.replaceAll('"', '""') + '"'
}

export function exportDisbursementCSV(loans, filters) {
  const report = buildReport(loans, filters)

  const csv = [
    headers,
    ...report.rows
  ].map(row => row.map(csvCell).join(',')).join('\r\n')

  const blob = new Blob(
    ['\uFEFF', csv],
    { type: 'text/csv;charset=utf-8;' }
  )

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = filename('csv')

  document.body.appendChild(link)
  link.click()
  link.remove()

  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
