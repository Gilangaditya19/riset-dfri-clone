import assert from 'node:assert/strict'
import test from 'node:test'
import ExcelJS from 'exceljs'
import { PURCHASE_EXPORT_COLUMNS, buildPurchaseWorkbook, purchaseExportData, purchaseExportFileName } from './purchase-export.mjs'

const item = (id, name, quantity, price) => ({ item_id: id, item_name: name, technical_specification: 'Spek ' + name, brand_type: 'Merek', quantity, unit: 'unit', estimated_unit_price: price, estimated_total: quantity * price })
const rows = [
  { id: 3, status: 'BELUM_DIBELI', purchased_at: null, item_snapshot: item('c', 'Baterai', 2, 1000) },
  { id: 1, status: 'SUDAH_DIBELI', purchased_at: '2026-03-10T09:00:00Z', item_snapshot: item('a', 'Motor', 4, 500) },
  { id: 2, status: 'DIBATALKAN', purchased_at: null, item_snapshot: item('b', 'Propeler', 1, 300) },
]
const cancellations = [
  { id: 9, purchase_item_id: 3, cancelled_at: '2026-03-12T08:00:00Z', note: 'Stok habis' },
  { id: 8, purchase_item_id: 3, cancelled_at: '2026-03-05T08:00:00Z', note: null },
]
const documents = [
  { id: 1, purchase_item_id: 1, cancellation_id: null, document_type: 'INVOICE', original_name: 'inv-motor.pdf' },
  { id: 2, purchase_item_id: 1, cancellation_id: null, document_type: 'TANDA_TERIMA', original_name: 'terima-motor.jpg' },
  { id: 3, purchase_item_id: 3, cancellation_id: 9, document_type: 'INVOICE', original_name: 'inv-batal.pdf' },
]

test('lists every item in RPD order with status, purchase date, documents and seller cancellations', () => {
  const data = purchaseExportData({ rows, cancellations, documents })
  assert.deepEqual(data.lines.map(line => [line.no, line.item_name, line.status, line.active]), [
    [1, 'Motor', 'Sudah Dibeli', true], [2, 'Propeler', 'Tidak Jadi Dibeli', false], [3, 'Baterai', 'Akan Dibeli', true],
  ])
  assert.equal(data.lines[0].purchased_at, '10 Mar 2026')
  assert.equal(data.lines[0].invoices, 'inv-motor.pdf')
  assert.equal(data.lines[0].receipts, 'terima-motor.jpg')
  // Invoice pesanan yang batal tidak tercampur dengan invoice barang sekarang.
  assert.equal(data.lines[2].invoices, '')
  assert.equal(data.lines[2].seller_cancellations, '5 Mar 2026; 12 Mar 2026: Stok habis (invoice: inv-batal.pdf)')
})

test('totals leave out Tidak Jadi Dibeli and add admin fee rows only when a fee is set', () => {
  const plain = purchaseExportData({ rows, cancellations, documents })
  assert.equal(plain.activeTotal, 4000)
  assert.deepEqual(plain.summary.map(row => row.label), ['Total (tanpa barang Tidak Jadi Dibeli)'])
  const withFee = purchaseExportData({ rows, adminFee: 6500 })
  assert.deepEqual(withFee.summary, [
    { label: 'Total (tanpa barang Tidak Jadi Dibeli)', value: 4000 },
    { label: 'Biaya Admin', value: 6500 },
    { label: 'Total + Biaya Admin', value: 10500 },
  ])
  assert.equal(purchaseExportData({ rows, adminFee: 0 }).summary.length, 1)
})

test('builds the Excel workbook with the ORPA letterhead, details, items and totals', async () => {
  const data = purchaseExportData({ rows, cancellations, documents, adminFee: 6500 })
  const meta = [['Pusat Riset', 'Pusat Riset Contoh'], ['Ajuan RPD', '#12']]
  const workbook = buildPurchaseWorkbook(ExcelJS, { title: 'REKAP PEMBELIAN RPD #12', meta, data, printedAt: new Date('2026-12-31T08:00:00Z') })
  const reread = new ExcelJS.Workbook()
  await reread.xlsx.load(await workbook.xlsx.writeBuffer())
  const sheet = reread.getWorksheet('Rekap Pembelian')
  assert.equal(sheet.getCell('D1').value, 'ORGANISASI RISET PENERBANGAN DAN ANTARIKSA')
  assert.equal(sheet.getCell('A8').value, 'REKAP PEMBELIAN RPD #12')
  assert.equal(sheet.getCell('A10').value, 'Pusat Riset')
  assert.equal(sheet.getCell('D11').value, '#12')
  const header = 13
  assert.deepEqual(PURCHASE_EXPORT_COLUMNS.map((_, index) => sheet.getRow(header).getCell(index + 1).value), PURCHASE_EXPORT_COLUMNS.map(column => column.header))
  assert.equal(sheet.getRow(header + 1).getCell(2).value, 'Motor')
  assert.equal(sheet.getRow(header + 2).getCell(2).font.strike, true)
  const totalColumn = PURCHASE_EXPORT_COLUMNS.findIndex(column => column.key === 'total') + 1
  assert.deepEqual([4, 5, 6].map(offset => [sheet.getRow(header + offset).getCell(1).value, sheet.getRow(header + offset).getCell(totalColumn).value]), [
    ['Total (tanpa barang Tidak Jadi Dibeli)', 4000], ['Biaya Admin', 6500], ['Total + Biaya Admin', 10500],
  ])
  assert.equal(purchaseExportFileName(12, new Date('2026-12-31T08:00:00Z')), 'Rekap_Pembelian_RPD_12_2026-12-31.xlsx')
})

test('links invoices and receipts stored in Google Drive', async () => {
  const link = 'https://drive.google.com/file/d/AbCdEfGhIjKlMn/view'
  const driveDocuments = documents.map(document => document.id === 2 ? { ...document, storage_provider: 'drive', drive_url: link } : document)
  const data = purchaseExportData({ rows, cancellations, documents: driveDocuments })
  assert.deepEqual(data.lines[0].links, { invoices: null, receipts: link })
  const meta = [['Pusat Riset', 'Pusat Riset Contoh'], ['Ajuan RPD', '#12']]
  const workbook = buildPurchaseWorkbook(ExcelJS, { title: 'REKAP PEMBELIAN RPD #12', meta, data, printedAt: new Date('2026-12-31T08:00:00Z') })
  const reread = new ExcelJS.Workbook()
  await reread.xlsx.load(await workbook.xlsx.writeBuffer())
  const motor = reread.getWorksheet('Rekap Pembelian').getRow(14)
  const column = key => PURCHASE_EXPORT_COLUMNS.findIndex(entry => entry.key === key) + 1
  assert.equal(motor.getCell(column('invoices')).value, 'inv-motor.pdf')
  assert.deepEqual(motor.getCell(column('receipts')).value, { text: 'terima-motor.jpg', hyperlink: link })
  assert.equal(motor.getCell(column('receipts')).font.underline, true)
})
