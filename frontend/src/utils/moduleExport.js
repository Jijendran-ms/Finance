const BRAND = 'Senthur Murugan Finance'
const NAVY = '#172B45'
const GOLD = '#DFB34F'

export async function fetchAllPages(fetchPage, idKey, limit = 50) {
  const rows = []
  const ids = new Set()
  let total = null

  do {
    const page = await fetchPage(limit, rows.length)

    if (!Array.isArray(page?.items) ||
        !Number.isSafeInteger(page.total) ||
        page.total < 0 || page.total > 10000) {
      throw new Error('Invalid export response or export limit exceeded.')
    }

    if (total === null) total = page.total

    if (total !== page.total) {
      throw new Error('Records changed during export. Please retry.')
    }

    for (const row of page.items) {
      if (row[idKey] == null || ids.has(String(row[idKey]))) {
        throw new Error('Invalid or duplicate export record.')
      }

      ids.add(String(row[idKey]))
      rows.push(row)
    }

    if (rows.length > total ||
        (!page.items.length && rows.length < total)) {
      throw new Error('Incomplete export data.')
    }
  } while (rows.length < total)

  return rows
}

export function moneyValue(value) {
  if (value == null || value === '') return 'N/A'

  if (!/^-?\d+(\.\d{1,2})?$/.test(String(value))) {
    throw new Error('Invalid financial amount.')
  }

  const amount = Number(value)

  if (!Number.isSafeInteger(Math.round(amount * 100))) {
    throw new Error('Financial amount exceeds safe range.')
  }

  return amount
}

export function sumMoney(values) {
  let total = 0n

  for (const value of values) {
    const amount = moneyValue(value)

    if (typeof amount !== 'number') {
      throw new Error('Missing financial amount.')
    }

    total += BigInt(Math.round(amount * 100))
  }

  if (!Number.isSafeInteger(Number(total))) {
    throw new Error('Financial total exceeds safe range.')
  }

  return Number(total) / 100
}

function fileName(report) {
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata'
  }).format(new Date())

  return 'SM_Finance_' + report.title.replaceAll(' ', '_') + '_' + date
}

function generatedAt() {
  return new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata'
  })
}

export async function exportExcel(report) {
  const {default: writeXlsxFile} =
    await import('write-excel-file/browser')

  const sheets = report.sections.map(section => {
    const data = [
      [{value: BRAND, fontWeight: 'bold', fontSize: 16, textColor: NAVY}],
      [{value: report.title, fontWeight: 'bold', fontSize: 13}],
      [{value: 'Generated: ' + generatedAt()}],
      [{value: report.filters || 'All records'}],
      [{value: 'Confidential - Internal use only'}],
      [],
      section.headers.map(value => ({
        value,
        fontWeight: 'bold',
        backgroundColor: NAVY,
        textColor: '#FFFFFF'
      })),
      ...section.rows.map((row, index) =>
        row.map((value, col) => ({
          value: value ?? '',
          type: typeof value === 'number' ? Number : String,
          ...(typeof value === 'number'
            ? {format: section.money?.includes(col)
                ? '#,##0.00;[Red](#,##0.00)'
                : '#,##0'}
            : {}),
          backgroundColor: index % 2 ? '#F1F5F9' : '#FFFFFF'
        }))
      )
    ]

    return {
      sheet: section.name.slice(0, 31),
      data,
      columns: section.headers.map(() => ({width: 25}))
    }
  })

  await writeXlsxFile(sheets).toFile(fileName(report) + '.xlsx')
}

export async function exportPDF(report) {
  const {jsPDF} = await import('jspdf')
  const {default: autoTable} = await import('jspdf-autotable')

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  })

  let logo = null

  try {
    const response = await fetch(import.meta.env.BASE_URL + 'Vel.png')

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

  report.sections.forEach((section, index) => {
    if (index) doc.addPage()

    doc.setFontSize(12)
    doc.setTextColor(NAVY)
    doc.text(section.name, 14, 43)

    autoTable(doc, {
      startY: 48,
      head: [section.headers],
      body: section.rows.map(row =>
        row.map((value, col) =>
          typeof value === 'number' && section.money?.includes(col)
            ? value.toLocaleString('en-IN', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
              })
            : String(value ?? '')
        )
      ),
      theme: 'striped',
      margin: {top: 48, bottom: 20, left: 14, right: 14},
      styles: {fontSize: 8, overflow: 'linebreak'},
      headStyles: {fillColor: NAVY, textColor: '#FFFFFF'}
    })
  })

  const pages = doc.getNumberOfPages()

  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)

    const width = doc.internal.pageSize.getWidth()
    const height = doc.internal.pageSize.getHeight()

    doc.setFillColor(NAVY)
    doc.rect(0, 0, width, 27, 'F')
    doc.setFillColor(GOLD)
    doc.rect(0, 27, width, 1.5, 'F')

    if (logo) {
      try {
        doc.addImage(logo, 'PNG', 14, 4, 10, 19)
      } catch {
        // Branding text remains available.
      }
    }

    doc.setTextColor('#FFFFFF')
    doc.setFontSize(17)
    doc.text(BRAND, 29, 11)
    doc.setFontSize(11)
    doc.text(report.title, 29, 20)

    doc.setTextColor(NAVY)
    doc.setFontSize(8)
    doc.text('Generated: ' + generatedAt(), 14, 34)

    doc.setDrawColor(GOLD)
    doc.line(14, height - 15, width - 14, height - 15)
    doc.text('Confidential | Internal use only | Amounts in INR',
      14, height - 9)

    doc.text('Page ' + page + ' of ' + pages,
      width - 14, height - 9, {align: 'right'})
  }

  doc.save(fileName(report) + '.pdf')
}

export function exportCSV(report) {
  const escapeCell = value => {
    let text = String(value ?? '')

    if (typeof value !== 'number' &&
        ['=', '+', '-', '@'].includes(
          Array.from(text).find(
            char => char.charCodeAt(0) > 31 && char.trim() !== ''
          )
        )) {
      text = "'" + text
    }

    return '"' + text.replaceAll('"', '""') + '"'
  }

  const lines = []

  for (const section of report.sections) {
    lines.push(escapeCell(section.name))
    lines.push(section.headers.map(escapeCell).join(','))

    for (const row of section.rows) {
      lines.push(row.map(escapeCell).join(','))
    }

    lines.push('')
  }

  const blob = new Blob(
    ['\uFEFF', lines.join('\r\n')],
    {type: 'text/csv;charset=utf-8'}
  )

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = fileName(report) + '.csv'
  link.click()

  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
