import assert from 'node:assert/strict'
import test from 'node:test'
import ExcelJS from 'exceljs'
import { isIsoDate, normalizePaymentInput, payableRows, paymentsForRequest, paymentsGrandTotal, purchasePaymentSummaries, rpdAdminFeeTotal } from './purchase-payments.mjs'
import {
  buildKwitansiWorkbook, cleanKwitansiSettings, fillKwitansiTemplate, formatLongDate, formatShortDate, kwitansiDriveFileName, kwitansiFileName,
  kwitansiKode, kwitansiRekapLines, kwitansiSettingsValues, kwitansiVariables,
} from './kwitansi-export.mjs'

const item = (id, name, quantity, total) => ({ item_id: id, item_name: name, quantity, unit: 'pcs', estimated_total: total })
const rows = [
  { id: 1, rpd_request_id: 7, status: 'SUDAH_DIBELI', item_snapshot: item('a', 'Motor', 2, 1000) },
  { id: 2, rpd_request_id: 7, status: 'BELUM_DIBELI', item_snapshot: item('b', 'Baterai', 1, 500) },
  { id: 3, rpd_request_id: 7, status: 'SUDAH_DIBELI', item_snapshot: item('c', 'Kabel', 4, 400) },
  { id: 4, rpd_request_id: 7, status: 'DIBATALKAN', item_snapshot: item('d', 'Propeler', 1, 300) },
  { id: 5, rpd_request_id: 7, status: 'BELUM_DIBELI', item_snapshot: item('e', 'Sensor', 1, 700) },
]
const payments = [
  { id: 11, rpd_request_id: 7, paid_on: '2026-11-10', admin_fee: 0, admin_fee_label: null, version: 1 },
  { id: 10, rpd_request_id: 7, paid_on: '2026-11-05', admin_fee: 2500, admin_fee_label: 'Biaya Admin Tokopedia', version: 2 },
  { id: 12, rpd_request_id: 8, paid_on: '2026-11-01', admin_fee: 900, admin_fee_label: null, version: 1 },
]
const paymentItems = [
  { purchase_item_id: 1, payment_id: 10, amount: 950 },
  { purchase_item_id: 3, payment_id: 11, amount: 420 },
]
// Baterai (id 2) pernah dibayar pada Pembelian 1 lalu dibatalkan penjual.
const cancellations = [{ id: 30, purchase_item_id: 2, payment_id: 10, refund_amount: 480, note: 'Stok habis', row: rows[1] }]
const documents = [
  { id: 1, purchase_item_id: 1, cancellation_id: null, document_type: 'INVOICE', original_name: 'inv-motor.pdf' },
  { id: 2, purchase_item_id: 1, cancellation_id: null, document_type: 'TANDA_TERIMA', original_name: 'terima.jpg' },
  { id: 3, purchase_item_id: 2, cancellation_id: 30, document_type: 'INVOICE', original_name: 'inv-batal.pdf' },
  { id: 4, purchase_item_id: 2, cancellation_id: null, document_type: 'INVOICE', original_name: 'inv-baru.pdf' },
]

test('validates the Catat Pembayaran form into save_purchase_payment parameters', () => {
  assert.deepEqual(normalizePaymentInput({ paidOn: '2026-11-05', adminFee: '2500', adminFeeLabel: '  Biaya Admin Tokopedia ', items: [{ id: '1', amount: '950' }, { id: 3, amount: '0' }] }), {
    p_paid_on: '2026-11-05', p_admin_fee: 2500, p_admin_fee_label: 'Biaya Admin Tokopedia', p_items: [{ id: 1, amount: 950 }, { id: 3, amount: 0 }],
  })
  assert.deepEqual(normalizePaymentInput({ paidOn: '2026-11-05', adminFee: '', adminFeeLabel: '', items: [{ id: 1, amount: '1' }] }).p_admin_fee, 0)
  assert.throws(() => normalizePaymentInput({ paidOn: '2026-02-30', items: [{ id: 1, amount: '1' }] }), /tanggal/)
  assert.throws(() => normalizePaymentInput({ paidOn: '2026-11-05', items: [] }), /minimal satu/)
  assert.throws(() => normalizePaymentInput({ paidOn: '2026-11-05', items: [{ id: 1, amount: '1' }, { id: 1, amount: '2' }] }), /tidak valid/)
  assert.throws(() => normalizePaymentInput({ paidOn: '2026-11-05', items: [{ id: 1, amount: '', name: 'Motor' }] }), /Isi nominal "Motor"/)
  assert.throws(() => normalizePaymentInput({ paidOn: '2026-11-05', items: [{ id: 1, amount: '1.5' }] }), /rupiah bulat/)
  assert.throws(() => normalizePaymentInput({ paidOn: '2026-11-05', adminFee: '1000000000001', items: [{ id: 1, amount: '1' }] }), /maksimal/)
  assert.throws(() => normalizePaymentInput({ paidOn: '2026-11-05', adminFeeLabel: 'x'.repeat(121), items: [{ id: 1, amount: '1' }] }), /120/)
  assert.equal(isIsoDate('2026-12-31'), true)
  assert.equal(isIsoDate('1999-12-31'), false)
})

test('numbers payments per RPD by payment date and totals each one', () => {
  assert.deepEqual(paymentsForRequest(payments, 7).map(payment => [payment.id, payment.number]), [[10, 1], [11, 2]])
  const summaries = purchasePaymentSummaries({ payments, paymentItems, rows, cancellations, requestId: 7 })
  assert.deepEqual(summaries.map(summary => [summary.number, summary.entries.map(entry => [entry.row.id, entry.amount, entry.cancelled])]), [
    [1, [[1, 950, false], [2, 480, true]]],
    [2, [[3, 420, false]]],
  ])
  const [first, second] = summaries
  // Jumlah total = barang (termasuk yang dibatalkan) + biaya admin; berhasil = jumlah total - pengembalian.
  assert.deepEqual([first.itemsTotal, first.adminFee, first.total, first.refund, first.success], [1430, 2500, 3930, 480, 3450])
  assert.deepEqual([second.total, second.refund, second.success], [420, 0, 420])
  assert.equal(paymentsGrandTotal(summaries), 3870)
})

test('only offers items that are not cancelled or paid elsewhere', () => {
  assert.deepEqual(payableRows(rows, paymentItems).map(row => row.id), [2, 5])
  assert.deepEqual(payableRows(rows, paymentItems, 10).map(row => row.id), [1, 2, 5])
})

test('prints the sum of payment admin fees on the RPD, falling back to the per-RPD fee', () => {
  const state = { purchasePayments: payments, rpdAdminFees: [{ rpd_request_id: 7, amount: 9999 }, { rpd_request_id: 9, amount: 1500 }] }
  assert.equal(rpdAdminFeeTotal(state, 7), 2500)
  assert.equal(rpdAdminFeeTotal(state, 8), 900)
  assert.equal(rpdAdminFeeTotal(state, 9), 1500)
  assert.equal(rpdAdminFeeTotal(state, 10), null)
  assert.equal(rpdAdminFeeTotal({ purchasePayments: [{ id: 1, rpd_request_id: 7, admin_fee: 0 }], rpdAdminFees: state.rpdAdminFees }, 7), null)
})

test('fills kwitansi settings, placeholders, kode periset and dates', () => {
  const defaults = kwitansiSettingsValues(null)
  assert.equal(defaults.kodeAkun, '521211')
  assert.equal(defaults.tte, true)
  assert.equal(kwitansiSettingsValues({ kotaRekap: 'Bandung', tte: false, unknown: 1 }).kotaRekap, 'Bandung')
  assert.equal(kwitansiSettingsValues({ tte: false }).tte, false)
  assert.deepEqual(cleanKwitansiSettings({ ...defaults, penyetujuNama: '  Nama Contoh ', terimaDari: 'A\r\nB' }).penyetujuNama, 'Nama Contoh')
  assert.equal(cleanKwitansiSettings({ terimaDari: 'A\r\nB' }).terimaDari, 'A\nB')
  assert.throws(() => cleanKwitansiSettings({ keperluan: 'x'.repeat(501) }), /500/)
  assert.deepEqual(kwitansiKode('CFC.2.4'), { kode: 'CFC 2.4', nomorKode: '2.4' })
  assert.deepEqual(kwitansiKode(''), { kode: '', nomorKode: '' })
  const vars = kwitansiVariables({ researcher: { name: 'Peneliti Contoh', kode: 'CFC.2.4' }, proposal: { title: 'Perancangan', fiscal_year: 2026 }, request: { id: 7 } })
  assert.equal(fillKwitansiTemplate(defaults.buktiFormat, vars), '2.4/PRTP-ORPA/SBKU/KWT/2026')
  assert.equal(fillKwitansiTemplate(defaults.keperluan, vars), 'Pembelian bahan kegiatan risnov atas nama Peneliti Contoh CFC 2.4')
  assert.equal(fillKwitansiTemplate('{nama} {kode} {lain}', { ...vars, kode: '' }), 'Peneliti Contoh {lain}')
  assert.equal(formatLongDate('2026-11-05'), '5 November 2026')
  assert.equal(formatShortDate('2026-11-05'), '05/11/2026')
  assert.equal(kwitansiFileName(7, [{ number: 2 }]), 'Kwitansi-Rekap-RPD-7-Pembelian-2.xlsx')
  assert.equal(kwitansiFileName(7, [{ number: 1 }, { number: 2 }]), 'Kwitansi-Rekap-RPD-7.xlsx')
})

test('lists paid, seller-cancelled and admin-fee lines with their invoices', () => {
  const [first] = purchasePaymentSummaries({ payments, paymentItems, rows, cancellations, requestId: 7 })
  assert.deepEqual(kwitansiRekapLines(first, documents).map(line => [line.name, line.quantity, line.amount, line.unitPrice, line.invoice, line.note]), [
    ['Motor', 2, 950, 475, 'inv-motor.pdf', ''],
    ['Baterai', 1, 480, 480, 'inv-batal.pdf', 'Pembatalan Toko: Stok habis'],
    ['Biaya Admin Tokopedia', null, 2500, null, '', ''],
  ])
})

test('builds one Kwitansi + Rekap sheet pair per payment', async () => {
  const summaries = purchasePaymentSummaries({ payments, paymentItems, rows, cancellations, requestId: 7 })
  const settings = { ...kwitansiSettingsValues(null), penyetujuNama: 'Penyetuju Contoh', penyetujuNip: '000000000000000001', pembayarNama: 'Bendahara Contoh', pembayarNip: 'NIP. 000000000000000002' }
  const vars = kwitansiVariables({ researcher: { name: 'Peneliti Contoh', kode: 'CFC.2.4' }, proposal: { title: 'Perancangan', fiscal_year: 2026 }, request: { id: 7 } })
  const workbook = buildKwitansiWorkbook(ExcelJS, { summaries, vars, settings, documents, tte: null })
  const loaded = new ExcelJS.Workbook()
  await loaded.xlsx.load(await workbook.xlsx.writeBuffer())
  assert.deepEqual(loaded.worksheets.map(sheet => sheet.name), ['Kwitansi Pembelian 1', 'Rekap Pembelian 1', 'Kwitansi Pembelian 2', 'Rekap Pembelian 2'])

  const kwitansi = loaded.getWorksheet('Kwitansi Pembelian 1')
  assert.equal(kwitansi.getCell('H4').value, 'Bukti No. 2.4/PRTP-ORPA/SBKU/KWT/2026')
  assert.equal(kwitansi.getCell('E6').value, 2026)
  assert.equal(kwitansi.getCell('E7').value, 521211)
  assert.equal(kwitansi.getCell('E12').value, 3450)
  assert.equal(kwitansi.getCell('F12').value, '(Tiga Ribu Empat Ratus Lima Puluh Rupiah)')
  assert.equal(kwitansi.getCell('E13').value, 'Pembelian bahan kegiatan risnov atas nama Peneliti Contoh CFC 2.4')
  assert.equal(kwitansi.getCell('I18').value, 'Tangerang Selatan, 5 November 2026')
  assert.deepEqual(['C24', 'C25', 'F24', 'F25', 'I24'].map(address => kwitansi.getCell(address).value),
    ['Penyetuju Contoh', 'NIP. 000000000000000001', 'Bendahara Contoh', 'NIP. 000000000000000002', 'Terlampir'])

  const rekap = loaded.getWorksheet('Rekap Pembelian 1')
  assert.equal(rekap.getCell('A2').value, 'Perancangan a.n. Peneliti Contoh')
  assert.deepEqual([7, 8, 9].map(row => [rekap.getCell('D' + row).value, rekap.getCell('H' + row).value, rekap.getCell('K' + row).value, rekap.getCell('L' + row).value]), [
    ['Motor', 950, 'inv-motor.pdf', null], ['Baterai', 480, 'inv-batal.pdf', 'Pembatalan Toko: Stok habis'], ['Biaya Admin Tokopedia', 2500, null, null],
  ])
  assert.deepEqual([rekap.getCell('B7').value, rekap.getCell('C7').value, rekap.getCell('I7').value, rekap.getCell('J7').value], ['124.01.KB.6692.SDB', 521211, '05/11/2026', 'Peneliti Contoh CFC 2.4'])
  assert.equal(rekap.getCell('D8').font.color.argb, 'FFFF0000')
  assert.equal(rekap.getCell('A10').value, 'JUMLAH TOTAL')
  assert.deepEqual(rekap.getCell('H10').value, { formula: 'SUM(H7:H9)', result: 3930 })
  assert.deepEqual([11, 12].map(row => [rekap.getCell('E' + row).value, rekap.getCell('H' + row).value]),
    [['Jumlah Pengembalian Saldo', 480], ['Jumlah total pembelian berhasil', 3450]])
  assert.equal(rekap.getCell('E13').value, null)
  assert.equal(rekap.getCell('I14').value, 'Serpong, 5 November 2026')
  assert.equal(rekap.getCell('I15').value, 'a.n. Manager Program/Ketua Tim Keuangan')

  // Rekap terakhir memuat jumlah total pengeluaran semua pembelian dalam file.
  const last = loaded.getWorksheet('Rekap Pembelian 2')
  assert.deepEqual([last.getCell('A8').value, last.getCell('E9').value, last.getCell('H9').value], ['JUMLAH TOTAL', 'Jumlah total pengeluaran', 3870])

  // Satu pembelian dengan pengembalian cukup menampilkan pembelian berhasil.
  const single = buildKwitansiWorkbook(ExcelJS, { summaries: [summaries[0]], vars, settings, documents, tte: null }).getWorksheet('Rekap Pembelian 1')
  assert.equal(single.getCell('E13').value, null)
  assert.throws(() => buildKwitansiWorkbook(ExcelJS, { summaries: [], vars, settings, documents }), /Belum ada pembayaran/)
})

test('links Drive invoices in the rekap and names the Drive copy of each kwitansi', async () => {
  const summaries = purchasePaymentSummaries({ payments, paymentItems, rows, cancellations, requestId: 7 })
  const link = 'https://drive.google.com/file/d/AbCdEfGhIjKlMn/view'
  const driveDocuments = documents.map(document => document.id === 1 ? { ...document, storage_provider: 'drive', drive_url: link } : document)
  const [motor, baterai, admin] = kwitansiRekapLines(summaries[0], driveDocuments)
  assert.deepEqual([motor.invoice, motor.invoiceLink, baterai.invoiceLink, admin.invoiceLink], [link, link, null, null])
  const vars = kwitansiVariables({ researcher: { name: 'Peneliti Contoh', kode: 'CFC.2.4' }, proposal: { title: 'Perancangan', fiscal_year: 2026 }, request: { id: 7 } })
  const workbook = buildKwitansiWorkbook(ExcelJS, { summaries, vars, settings: kwitansiSettingsValues(null), documents: driveDocuments, tte: null })
  const loaded = new ExcelJS.Workbook()
  await loaded.xlsx.load(await workbook.xlsx.writeBuffer())
  const rekap = loaded.getWorksheet('Rekap Pembelian 1')
  assert.deepEqual(rekap.getCell('K7').value, { text: link, hyperlink: link })
  assert.equal(rekap.getCell('K8').value, 'inv-batal.pdf')

  assert.equal(kwitansiDriveFileName([summaries[0]]), 'Pembelian 1 - 05-11-2026.xlsx')
  assert.equal(kwitansiDriveFileName(summaries), 'Semua Pembelian.xlsx')
  // Nama arsip harus lolos pemeriksaan nama file di purchase_kwitansi_files.
  for (const name of [kwitansiDriveFileName([summaries[1]]), kwitansiDriveFileName(summaries)]) assert.match(name, /^[A-Za-z0-9 .,#&()_-]{1,150}\.xlsx$/)
})
