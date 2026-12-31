import { PURCHASE_STATUSES, isCancelledPurchase } from './purchase-rekap.mjs'

// Ekspor Rekap Pembelian satu ajuan RPD (Excel dan PDF memakai data yang sama).
export const PURCHASE_EXPORT_COLUMNS = [
  { key: 'no', header: 'No', width: 5 },
  { key: 'item_name', header: 'Nama Barang', width: 24 },
  { key: 'specification', header: 'Spesifikasi Teknis', width: 26 },
  { key: 'brand_type', header: 'Merek dan Tipe', width: 16 },
  { key: 'quantity', header: 'Jumlah', width: 8 },
  { key: 'unit', header: 'Satuan', width: 9 },
  { key: 'unit_price', header: 'Harga Satuan (Rp)', width: 15 },
  { key: 'total', header: 'Total Estimasi (Rp)', width: 16 },
  { key: 'status', header: 'Status', width: 15 },
  { key: 'purchased_at', header: 'Tanggal Dibeli', width: 14 },
  { key: 'seller_cancellations', header: 'Dibatalkan Penjual', width: 28 },
  { key: 'invoices', header: 'Invoice', width: 22 },
  { key: 'receipts', header: 'Tanda Terima', width: 22 },
]

export const formatExportDate = value => value
  ? new Date(value).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
  : ''

const names = documents => documents.map(document => document.original_name).join(', ')
// Dokumen di Google Drive (202612310002) diberi hyperlink di Excel: link dokumen Drive pertama pada sel itu.
const driveLink = documents => documents.find(document => document.drive_url)?.drive_url ?? null

/**
 * rows: purchaseRows() of one RPD request; cancellations: purchaseCancellationRows() of the same rows;
 * documents: state.purchaseDocuments; adminFee: rpdAdminFeeFor() or null.
 */
export function purchaseExportData({ rows, cancellations = [], documents = [], adminFee = null }) {
  const lines = [...rows].sort((a, b) => a.id - b.id).map((row, index) => {
    const item = row.item_snapshot
    const itemDocuments = documents.filter(document => document.purchase_item_id === row.id)
    const current = itemDocuments.filter(document => document.cancellation_id == null)
    const history = cancellations
      .filter(cancellation => cancellation.purchase_item_id === row.id)
      .sort((a, b) => String(a.cancelled_at).localeCompare(String(b.cancelled_at)))
      .map(cancellation => {
        const invoice = names(itemDocuments.filter(document => document.cancellation_id === cancellation.id && document.document_type === 'INVOICE'))
        return formatExportDate(cancellation.cancelled_at) + (cancellation.note ? ': ' + cancellation.note : '') + (invoice ? ' (invoice: ' + invoice + ')' : '')
      })
    return {
      id: row.id,
      no: index + 1,
      item_name: item.item_name ?? '',
      specification: item.technical_specification ?? '',
      brand_type: item.brand_type ?? '',
      quantity: Number(item.quantity) || 0,
      unit: item.unit ?? '',
      unit_price: Number(item.estimated_unit_price) || 0,
      total: Number(item.estimated_total ?? Math.round(Number(item.quantity) * Number(item.estimated_unit_price))) || 0,
      status: PURCHASE_STATUSES[row.status] ?? row.status,
      active: !isCancelledPurchase(row.status),
      purchased_at: row.purchased_at ? formatExportDate(row.purchased_at) : '',
      seller_cancellations: history.join('; '),
      invoices: names(current.filter(document => document.document_type === 'INVOICE')),
      receipts: names(current.filter(document => document.document_type === 'TANDA_TERIMA')),
      links: {
        invoices: driveLink(current.filter(document => document.document_type === 'INVOICE')),
        receipts: driveLink(current.filter(document => document.document_type === 'TANDA_TERIMA')),
      },
    }
  })
  const activeTotal = lines.filter(line => line.active).reduce((sum, line) => sum + line.total, 0)
  const fee = Number(adminFee) > 0 ? Number(adminFee) : null
  // Baris Biaya Admin hanya ada jika biaya admin diisi.
  const summary = [
    { label: 'Total (tanpa barang Tidak Jadi Dibeli)', value: activeTotal },
    ...(fee ? [{ label: 'Biaya Admin', value: fee }, { label: 'Total + Biaya Admin', value: activeTotal + fee }] : []),
  ]
  return { lines, activeTotal, adminFee: fee, summary }
}

export const purchaseExportFileName = (requestId, today = new Date()) =>
  'Rekap_Pembelian_RPD_' + requestId + '_' + today.toISOString().slice(0, 10) + '.xlsx'

const LAST = String.fromCharCode(64 + PURCHASE_EXPORT_COLUMNS.length)
const border = { style: 'thin', color: { argb: 'FF222222' } }
const font = (extra = {}) => ({ name: 'Arial', size: 9, ...extra })

/**
 * Builds the Excel workbook: ORPA letterhead, request details, item table and totals; no signature block.
 * meta: [[label, value], ...]; logo: { dataUrl } (optional, PNG data URL).
 */
export function buildPurchaseWorkbook(ExcelJS, { title, meta, data, logo, printedAt = new Date() }) {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'DFRI'
  const worksheet = workbook.addWorksheet('Rekap Pembelian')
  worksheet.columns = PURCHASE_EXPORT_COLUMNS.map(({ width }) => ({ width }))
  worksheet.pageSetup = {
    paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.1, footer: 0.1 },
  }
  const letterhead = [
    'ORGANISASI RISET PENERBANGAN DAN ANTARIKSA',
    'Jalan Raya Jakarta-Bogor KM. 46, Cibinong, Jawa Barat 16911',
    'Telepon/WA: 081110684678  |  Surel: orpa@brin.go.id',
    { text: 'Laman: https://www.brin.go.id', hyperlink: 'https://www.brin.go.id' },
  ]
  for (let rowNumber = 1; rowNumber <= 5; rowNumber += 1) {
    worksheet.mergeCells('D' + rowNumber + ':' + LAST + rowNumber)
    const cell = worksheet.getCell('D' + rowNumber)
    cell.value = letterhead[rowNumber - 1] ?? null
    cell.font = rowNumber === 1 ? font({ size: 13, bold: true }) : rowNumber === 4 ? font({ underline: true, color: { argb: 'FF0563C1' } }) : font()
    cell.alignment = { horizontal: 'center', vertical: 'middle' }
    worksheet.getRow(rowNumber).height = rowNumber === 1 ? 24 : 17
  }
  if (logo?.dataUrl) {
    const logoId = workbook.addImage({ base64: logo.dataUrl, extension: 'png' })
    worksheet.addImage(logoId, { tl: { col: 0.15, row: 0.35 }, ext: { width: 180, height: 70 } })
  }
  worksheet.getRow(6).height = 8
  for (let column = 1; column <= PURCHASE_EXPORT_COLUMNS.length; column += 1) {
    worksheet.getCell(6, column).border = { bottom: { style: 'medium', color: { argb: 'FF222222' } } }
  }

  worksheet.mergeCells('A8:' + LAST + '8')
  worksheet.getCell('A8').value = title
  worksheet.getCell('A8').font = font({ size: 12, bold: true })
  worksheet.getCell('A8').alignment = { horizontal: 'center', vertical: 'middle' }
  worksheet.getRow(8).height = 22

  const metaStart = 10
  meta.forEach(([label, value], index) => {
    const rowNumber = metaStart + index
    worksheet.mergeCells('A' + rowNumber + ':B' + rowNumber)
    worksheet.mergeCells('D' + rowNumber + ':' + LAST + rowNumber)
    worksheet.getCell('A' + rowNumber).value = label
    worksheet.getCell('C' + rowNumber).value = ':'
    worksheet.getCell('D' + rowNumber).value = value
    for (const column of ['A', 'C', 'D']) worksheet.getCell(column + rowNumber).font = font()
    worksheet.getRow(rowNumber).height = 18
  })

  const headerRowNumber = metaStart + meta.length + 1
  const headerRow = worksheet.getRow(headerRowNumber)
  PURCHASE_EXPORT_COLUMNS.forEach(({ header }, index) => {
    const cell = headerRow.getCell(index + 1)
    cell.value = header
    cell.font = font({ bold: true })
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } }
    cell.border = { top: border, right: border, bottom: border, left: border }
  })
  headerRow.height = 30
  worksheet.views = [{ state: 'frozen', ySplit: headerRowNumber }]

  const numeric = new Set(['quantity', 'unit_price', 'total'])
  for (const line of data.lines) {
    const row = worksheet.addRow(PURCHASE_EXPORT_COLUMNS.map(({ key }) => line[key]))
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      const key = PURCHASE_EXPORT_COLUMNS[column - 1].key
      cell.font = font(line.active ? {} : { strike: true, color: { argb: 'FF6B7280' } })
      cell.alignment = { vertical: 'top', wrapText: true, horizontal: numeric.has(key) ? 'right' : key === 'no' ? 'center' : 'left' }
      cell.border = { top: border, right: border, bottom: border, left: border }
      if (key === 'unit_price' || key === 'total') cell.numFmt = '#,##0'
      if (line.links?.[key]) {
        cell.value = { text: line[key], hyperlink: line.links[key] }
        cell.font = font({ underline: true, color: { argb: line.active ? 'FF0563C1' : 'FF6B7280' }, strike: !line.active })
      }
    })
  }

  const priceColumn = PURCHASE_EXPORT_COLUMNS.findIndex(column => column.key === 'unit_price') + 1
  const totalColumn = PURCHASE_EXPORT_COLUMNS.findIndex(column => column.key === 'total') + 1
  for (const { label, value } of data.summary) {
    const row = worksheet.addRow([])
    worksheet.mergeCells(row.number, 1, row.number, priceColumn)
    row.getCell(1).value = label
    row.getCell(totalColumn).value = value
    row.getCell(totalColumn).numFmt = '#,##0'
    for (const column of [1, totalColumn]) {
      const cell = row.getCell(column)
      cell.font = font({ bold: true })
      cell.alignment = { horizontal: 'right', vertical: 'middle' }
      cell.border = { top: border, right: border, bottom: border, left: border }
    }
    row.height = 20
  }

  worksheet.addRow([])
  const printed = worksheet.addRow(['Dicetak ' + printedAt.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })])
  printed.getCell(1).font = font({ italic: true, color: { argb: 'FF6B7280' } })
  worksheet.pageSetup.printArea = 'A1:' + LAST + worksheet.lastRow.number
  return workbook
}
