import { terbilang } from './kwitanku/utils/terbilang.js'
import { EMU_PER_PIXEL, excelCenteredAnchor } from './rpd.mjs'

// Kwitansi Pembelian N + Rekap Pembelian N per pembayaran (purchase-payments.mjs), satu file Excel untuk
// satu ajuan RPD. Susunan sel mengikuti public/kwitanku/template_kwitansi.xlsx, tetapi lembarnya dibuat
// dari kode agar beberapa pasang dapat masuk ke satu file.

// Data tetap kwitansi (tabel kwitansi_settings), diisi di Pengaturan Kwitansi dan dapat diubah sebelum unduh.
// Placeholder: {nama} periset, {kode} kode periset (CFC 2.4), {nomor_kode} nomor kode (2.4), {tahun} TA,
// {nomor} nomor pembelian, {judul} judul proposal, {pusat} pusat riset, {rpd} nomor ajuan RPD.
export const KWITANSI_SETTING_GROUPS = [
  ['Kwitansi', [
    { key: 'buktiFormat', label: 'Format nomor bukti', value: '{nomor_kode}/PRTP-ORPA/SBKU/KWT/{tahun}' },
    { key: 'kodeAkun', label: 'Mata anggaran / kode akun', value: '521211' },
    { key: 'jenisPengeluaran', label: 'Jenis pengeluaran', value: 'Belanja Barang Non Operasional Lainnya' },
    { key: 'terimaDari', label: 'Terima dari', value: 'Penanggung Jawab Anggaran SBK Risnov ORPA/Deputi Fasilitas Riset dan Inovasi - BRIN', multiline: true },
    { key: 'keperluan', label: 'Untuk keperluan', value: 'Pembelian bahan kegiatan risnov atas nama {nama} {kode}', multiline: true },
    { key: 'keterangan', label: 'Keterangan', value: 'Dokumen terlampir' },
    { key: 'kotaKwitansi', label: 'Kota kwitansi', value: 'Tangerang Selatan' },
    { key: 'penerima', label: 'Yang menerima', value: 'Terlampir' },
  ]],
  ['Rekap', [
    { key: 'judulRekap', label: 'Judul rekap', value: 'PENGADAAN BELANJA BAHAN' },
    { key: 'subjudulRekap', label: 'Subjudul rekap', value: '{judul} a.n. {nama}', multiline: true },
    { key: 'organisasi', label: 'Organisasi', value: 'ORGANISASI RISET PENERBANGAN DAN ANTARIKSA' },
    { key: 'kodeOutput', label: 'Kode output', value: '124.01.KB.6692.SDB' },
    { key: 'keteranganBarang', label: 'Keterangan barang', value: '{nama} {kode}' },
    { key: 'kotaRekap', label: 'Kota rekap', value: 'Serpong' },
  ]],
  ['Penanda tangan', [
    { key: 'penyetujuJabatan', label: 'Jabatan yang menyetujui (rekap)', value: 'a.n. Manager Program/Ketua Tim Keuangan\nBadan Riset dan Inovasi Nasional', multiline: true },
    { key: 'penyetujuNama', label: 'Nama yang menyetujui', value: '' },
    { key: 'penyetujuNip', label: 'NIP yang menyetujui', value: '' },
    { key: 'pembayarNama', label: 'Nama yang membayarkan (bendahara)', value: '' },
    { key: 'pembayarNip', label: 'NIP yang membayarkan', value: '' },
  ]],
]
export const KWITANSI_SETTING_FIELDS = KWITANSI_SETTING_GROUPS.flatMap(([, fields]) => fields)
export const maxKwitansiSettingLength = 500

// Nilai tersimpan digabung dengan bawaan; tte (gambar TT Elektronik) bawaannya aktif.
export function kwitansiSettingsValues(stored) {
  const value = stored && typeof stored === 'object' ? stored : {}
  return {
    ...Object.fromEntries(KWITANSI_SETTING_FIELDS.map(field =>
      [field.key, typeof value[field.key] === 'string' ? value[field.key] : field.value])),
    tte: value.tte !== false,
  }
}

export function cleanKwitansiSettings(input) {
  const values = {}
  for (const field of KWITANSI_SETTING_FIELDS) {
    const text = String(input?.[field.key] ?? '').replace(/\r\n?/g, '\n').trim()
    if (text.length > maxKwitansiSettingLength) throw new Error(field.label + ' maksimal ' + maxKwitansiSettingLength + ' karakter.')
    values[field.key] = text
  }
  values.tte = input?.tte !== false
  return values
}

// Kode periset CFC.2.4 → { kode: 'CFC 2.4', nomorKode: '2.4' }.
export function kwitansiKode(kode) {
  const text = String(kode ?? '').trim()
  if (!text) return { kode: '', nomorKode: '' }
  const dot = text.indexOf('.')
  return dot < 0 ? { kode: text, nomorKode: text } : { kode: text.slice(0, dot) + ' ' + text.slice(dot + 1), nomorKode: text.slice(dot + 1) }
}

export function fillKwitansiTemplate(text, vars) {
  return String(text ?? '').replace(/\{(\w+)\}/g, (match, key) => Object.hasOwn(vars, key) ? String(vars[key] ?? '') : match)
    .split('\n').map(line => line.replace(/[ \t]{2,}/g, ' ').trim()).join('\n').trim()
}

const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
export function formatLongDate(isoDate) {
  const [year, month, day] = String(isoDate ?? '').split('-').map(Number)
  return year && month && day ? day + ' ' + months[month - 1] + ' ' + year : ''
}
export function formatShortDate(isoDate) {
  const [year, month, day] = String(isoDate ?? '').split('-')
  return year && month && day ? day + '/' + month + '/' + year : ''
}
const nip = value => {
  const text = String(value ?? '').trim()
  return !text ? 'NIP.' : /^NIP\.?\s/i.test(text) ? text : 'NIP. ' + text
}
const numberOrText = value => /^\d{1,15}$/.test(String(value ?? '')) ? Number(value) : value || null

// Variabel placeholder untuk satu ajuan; nomor diisi per pembelian.
export function kwitansiVariables({ researcher, proposal, center, request, paidOn }) {
  const { kode, nomorKode } = kwitansiKode(researcher?.kode)
  return {
    nama: researcher?.name?.trim() || proposal?.researcher_name || '',
    kode, nomor_kode: nomorKode,
    tahun: proposal?.fiscal_year || String(paidOn ?? '').slice(0, 4) || '',
    judul: proposal?.title || '',
    pusat: center?.name || '',
    rpd: request?.id ?? '',
  }
}

export function kwitansiFileName(requestId, summaries) {
  const numbers = summaries.map(summary => summary.number)
  const suffix = numbers.length === 1 ? ' Pembelian ' + numbers[0] : ''
  return 'Kwitansi-Rekap-RPD-' + requestId + suffix.replace(/\s+/g, '-') + '.xlsx'
}

// Nama arsip di folder Kwitansi & Rekap Google Drive; diunduh ulang berarti file yang sama ditimpa.
export function kwitansiDriveFileName(summaries) {
  if (summaries.length !== 1) return 'Semua Pembelian.xlsx'
  const [year, month, day] = String(summaries[0].payment.paid_on).split('-')
  return 'Pembelian ' + summaries[0].number + ' - ' + day + '-' + month + '-' + year + '.xlsx'
}

// Baris rekap satu pembayaran: barang (termasuk yang dibatalkan penjual) lalu biaya admin bila ada.
// documents: state.purchaseDocuments. Kolom INVOICE berisi link Google Drive (dokumen di Drive) atau nama file
// (dokumen lama di Supabase Storage); link pertama juga menjadi hyperlink sel.
export function kwitansiRekapLines(summary, documents, defaultAdminLabel = 'Biaya Admin') {
  const invoiceDocuments = entry => (documents ?? []).filter(document => document.document_type === 'INVOICE'
    && document.purchase_item_id === entry.row.id
    && (entry.cancelled ? document.cancellation_id === entry.cancellation.id : document.cancellation_id == null))
  const invoices = entry => invoiceDocuments(entry).map(document => document.drive_url || document.original_name).join('\n')
  const invoiceLink = entry => invoiceDocuments(entry).find(document => document.drive_url)?.drive_url ?? null
  const lines = summary.entries.map(entry => {
    const item = entry.row.item_snapshot
    const quantity = Number(item.quantity) || 0
    return {
      name: item.item_name, quantity, unit: item.unit || '', amount: entry.amount,
      unitPrice: quantity ? entry.amount / quantity : entry.amount,
      invoice: invoices(entry), invoiceLink: invoiceLink(entry), cancelled: entry.cancelled,
      note: entry.cancelled ? 'Pembatalan Toko' + (entry.cancellation.note ? ': ' + entry.cancellation.note : '') : '',
    }
  })
  if (summary.adminFee > 0) lines.push({
    name: summary.payment.admin_fee_label || defaultAdminLabel, quantity: null, unit: '', amount: summary.adminFee,
    unitPrice: null, invoice: '', invoiceLink: null, cancelled: false, note: '', admin: true,
  })
  return lines
}

const FONT = 'Calibri'
const font = (extra = {}) => ({ name: FONT, size: 12, color: { argb: 'FF000000' }, ...extra })
const thin = { style: 'thin', color: { argb: 'FF000000' } }
const box = { top: thin, left: thin, bottom: thin, right: thin }
const amountFormat = '#,##0;(#,##0);"-"'
const rupiahFormat = '_-"Rp"* #,##0_-;-"Rp"* #,##0_-;_-"Rp"* "-"_-;_-@_-'
const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFA8D08D' } }

function addKwitansiSheet(workbook, { summary, text, settings, tteId }) {
  const sheet = workbook.addWorksheet('Kwitansi Pembelian ' + summary.number, {
    properties: { defaultRowHeight: 15 },
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1,
      margins: { left: 0.12, right: 0.12, top: 0.75, bottom: 0.75, header: 0, footer: 0 } },
    views: [{ showGridLines: false }],
  })
  const widths = [2.86, 4.57, 18, 3.71, 15.86, 9, 9, 17.86, 9, 9, 23.29]
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width })
  const put = (address, value, extra = {}, alignment = {}) => {
    const cell = sheet.getCell(address)
    cell.value = value
    cell.font = font(extra)
    cell.alignment = { vertical: 'middle', ...alignment }
    return cell
  }
  sheet.mergeCells('C2:K2')
  put('C2', 'KWITANSI', { size: 14, bold: true, underline: true }, { horizontal: 'center' })
  put('H4', 'Bukti No. ' + text.bukti)
  const fields = [[6, 'Tahun Anggaran', numberOrText(text.tahun)], [7, 'Mata Anggaran', numberOrText(settings.kodeAkun)],
    [8, 'Jenis Pengeluaran', settings.jenisPengeluaran], [11, 'Terima dari', text.terimaDari]]
  for (const [row, label, value] of fields) {
    put('C' + row, label)
    put('D' + row, ': ')
    put('E' + row, value, {}, { horizontal: 'left', wrapText: row === 11 })
  }
  sheet.mergeCells('E11:K11')
  put('C12', 'Uang Sejumlah')
  put('D12', ': ')
  put('E12', summary.success).numFmt = rupiahFormat
  sheet.mergeCells('F12:K12')
  put('F12', '(' + terbilang(summary.success) + ')', { italic: true }, { horizontal: 'left', wrapText: true })
  sheet.getRow(12).height = 36
  put('C13', 'Untuk Keperluan', {}, { vertical: 'top' })
  put('D13', ': ', {}, { vertical: 'top' })
  sheet.mergeCells('E13:K15')
  put('E13', text.keperluan, {}, { horizontal: 'left', vertical: 'top', wrapText: true })
  put('C16', 'Keterangan')
  put('D16', ': ' + text.keterangan)
  sheet.mergeCells('I18:K18')
  put('I18', text.kotaKwitansi + ', ' + text.tanggal, {}, { horizontal: 'center' })
  const signers = [['C', 'E', 'Menyetujui,', settings.penyetujuNama, nip(settings.penyetujuNip)],
    ['F', 'H', 'Yang membayarkan,', settings.pembayarNama, nip(settings.pembayarNip)],
    ['I', 'K', 'Yang menerima,', text.penerima, null]]
  for (const [first, last, title, name, number] of signers) {
    for (const row of [19, 24, 25]) sheet.mergeCells(first + row + ':' + last + row)
    put(first + '19', title, {}, { horizontal: 'center' })
    put(first + '24', name || null, { bold: Boolean(name) && number !== null, underline: Boolean(name) && number !== null }, { horizontal: 'center' })
    if (number !== null) put(first + '25', number, {}, { horizontal: 'center' })
  }
  for (const row of [20, 21, 22, 23]) sheet.getRow(row).height = 16
  if (tteId !== null) {
    // Tanda 139 × 28 px di tengah kolom C–E (Menyetujui) dan F–H (Yang membayarkan).
    const columns = widths.map(width => ({ width }))
    for (const first of [2, 5]) sheet.addImage(tteId, { tl: { ...excelCenteredAnchor(columns, first, 3, 139),
      nativeRow: 20, nativeRowOff: Math.round(10 * EMU_PER_PIXEL) }, ext: { width: 139, height: 28 } })
  }
  sheet.pageSetup.printArea = 'A1:K26'
}

function addRekapSheet(workbook, { summary, lines, text, settings, tteId, grandTotal }) {
  const sheet = workbook.addWorksheet('Rekap Pembelian ' + summary.number, {
    properties: { defaultRowHeight: 15 },
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
      margins: { left: 0.3, right: 0.3, top: 0.6, bottom: 0.6, header: 0, footer: 0 } },
    views: [{ showGridLines: false }],
  })
  const widths = [5, 19, 9, 34, 7, 7, 13.5, 14, 13, 24, 26, 18]
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width })
  const LAST = 'L'
  const titles = [[1, text.judulRekap, 11], [2, text.subjudulRekap, 12], [3, text.organisasi, 11]]
  for (const [row, value, size] of titles) {
    sheet.mergeCells('A' + row + ':' + LAST + row)
    const cell = sheet.getCell('A' + row)
    cell.value = value
    cell.font = font({ size, bold: true })
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    sheet.getRow(row).height = Math.max(16, Math.ceil(String(value ?? '').length / 120) * 16)
  }
  const headers = [['A', 'A', 'NO'], ['B', 'B', 'KODE OUTPUT'], ['C', 'C', 'KODE AKUN'], ['D', 'D', 'NAMA BARANG'], ['E', 'F', 'VOLUME'],
    ['G', 'G', 'HARGA SATUAN'], ['H', 'H', 'NOMINAL'], ['I', 'I', 'TANGGAL PEMBELIAN'], ['J', 'J', 'KETERANGAN'], ['K', 'K', 'INVOICE'], ['L', 'L', 'CATATAN']]
  for (const [first, last, label] of headers) {
    const double = first === 'G' || first === 'H'
    sheet.mergeCells(first + '5:' + last + (double ? 5 : 6))
    const cell = sheet.getCell(first + '5')
    cell.value = label
    if (double) sheet.getCell(first + '6').value = first === 'G' ? 'Rp.' : 'Rp'
  }
  for (const row of [5, 6]) for (let column = 1; column <= widths.length; column += 1) {
    const cell = sheet.getCell(row, column)
    cell.font = font({ size: 11, bold: true })
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    cell.border = box
    cell.fill = headerFill
  }
  sheet.getRow(5).height = 33.75
  sheet.getRow(6).height = 15.75

  const first = 7
  lines.forEach((line, index) => {
    const row = sheet.getRow(first + index)
    const values = [index + 1, settings.kodeOutput || null, numberOrText(settings.kodeAkun), line.name, line.quantity, line.unit || null,
      line.unitPrice, line.amount, text.tanggalRekap, text.keteranganBarang, line.invoice || null, line.note || null]
    values.forEach((value, column) => {
      const cell = row.getCell(column + 1)
      cell.value = value
      cell.font = font({ size: 11, ...(line.cancelled && column > 0 && { color: { argb: 'FFFF0000' } }) })
      cell.border = box
      cell.alignment = { vertical: 'middle', wrapText: true,
        horizontal: [0, 1, 2, 5, 8].includes(column) ? 'center' : [4, 6, 7].includes(column) ? 'right' : 'left' }
      if ([4, 6, 7].includes(column)) cell.numFmt = amountFormat
    })
    if (line.invoiceLink) {
      const cell = row.getCell(11)
      cell.value = { text: line.invoice, hyperlink: line.invoiceLink }
      cell.font = font({ size: 11, underline: true, color: { argb: line.cancelled ? 'FFFF0000' : 'FF0563C1' } })
    }
    const tallest = Math.max(1, Math.ceil(String(line.name ?? '').length / 34), Math.ceil(String(text.keteranganBarang ?? '').length / 24),
      String(line.invoice ?? '').split('\n').reduce((sum, name) => sum + Math.max(1, Math.ceil(name.length / 24)), 0),
      Math.ceil(String(line.note ?? '').length / 18))
    row.height = Math.min(409, Math.max(30, tallest * 15 + 4))
  })
  const last = first + lines.length - 1
  const totalRow = sheet.getRow(last + 1)
  sheet.mergeCells('A' + totalRow.number + ':D' + totalRow.number)
  totalRow.getCell(1).value = 'JUMLAH TOTAL'
  const volume = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0)
  totalRow.getCell(5).value = lines.length ? { formula: 'SUM(E' + first + ':E' + last + ')', result: volume } : 0
  totalRow.getCell(8).value = lines.length ? { formula: 'SUM(H' + first + ':H' + last + ')', result: summary.total } : 0
  for (let column = 1; column <= widths.length; column += 1) {
    const cell = totalRow.getCell(column)
    cell.font = font({ size: 11, bold: true })
    cell.fill = headerFill
    cell.border = box
    cell.alignment = { vertical: 'middle', horizontal: 'right' }
    if (column === 5 || column === 8) cell.numFmt = amountFormat
  }
  // Sel gabungan A:D berbagi gaya dengan A, jadi perataan tengah label diatur setelahnya.
  totalRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' }
  totalRow.height = 24

  const totals = []
  if (summary.refund > 0) totals.push(['Jumlah Pengembalian Saldo', summary.refund], ['Jumlah total pembelian berhasil', summary.success])
  if (grandTotal !== null) totals.push(['Jumlah total pengeluaran', grandTotal])
  totals.forEach(([label, value], index) => {
    const rowNumber = totalRow.number + 1 + index
    sheet.mergeCells('E' + rowNumber + ':G' + rowNumber)
    const labelCell = sheet.getCell('E' + rowNumber)
    labelCell.value = label
    labelCell.font = font({ size: 11, bold: true })
    labelCell.alignment = { horizontal: 'right', vertical: 'middle' }
    const valueCell = sheet.getCell('H' + rowNumber)
    valueCell.value = value
    valueCell.numFmt = amountFormat
    valueCell.font = font({ size: 11, bold: true })
    valueCell.alignment = { horizontal: 'right', vertical: 'middle' }
    valueCell.border = box
    sheet.getRow(rowNumber).height = 18
  })

  let rowNumber = totalRow.number + totals.length + 2
  const signLine = (value, extra = {}) => {
    sheet.mergeCells('I' + rowNumber + ':' + LAST + rowNumber)
    const cell = sheet.getCell('I' + rowNumber)
    cell.value = value
    cell.font = font(extra)
    cell.alignment = { horizontal: 'left', vertical: 'middle' }
    sheet.getRow(rowNumber).height = 16
    rowNumber += 1
  }
  signLine(text.kotaRekap + ', ' + text.tanggal)
  for (const line of String(settings.penyetujuJabatan ?? '').split('\n').filter(Boolean)) signLine(line, { size: 11 })
  if (tteId !== null) sheet.addImage(tteId, { tl: { col: 8.1, row: rowNumber - 1 + 0.3 }, ext: { width: 139, height: 28 } })
  for (let index = 0; index < 3; index += 1) sheet.getRow(rowNumber + index).height = 15
  rowNumber += 3
  signLine(settings.penyetujuNama || null, { bold: Boolean(settings.penyetujuNama), underline: Boolean(settings.penyetujuNama) })
  signLine(nip(settings.penyetujuNip))
  sheet.pageSetup.printArea = 'A1:' + LAST + (rowNumber - 1)
}

// summaries: purchasePaymentSummaries(); vars: kwitansiVariables(); settings: kwitansiSettingsValues();
// documents: state.purchaseDocuments; tte: { dataUrl } gambar TT Elektronik atau null.
export function buildKwitansiWorkbook(ExcelJS, { summaries, vars, settings, documents, tte }) {
  if (!summaries.length) throw new Error('Belum ada pembayaran untuk dibuatkan kwitansi.')
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'DFRI'
  const tteId = settings.tte && tte?.dataUrl ? workbook.addImage({ base64: tte.dataUrl, extension: 'png' }) : null
  // Jumlah total pengeluaran (semua pembelian di file) tercetak di rekap terakhir; untuk satu pembelian
  // tanpa pengembalian nilainya sama dengan jumlah total, dan dengan pengembalian cukup "pembelian berhasil".
  const showGrandTotal = summaries.length > 1 || summaries[0].refund === 0
  const grandTotal = summaries.reduce((sum, summary) => sum + summary.success, 0)
  summaries.forEach((summary, index) => {
    const local = { ...vars, nomor: summary.number }
    const fill = value => fillKwitansiTemplate(value, local)
    const text = {
      bukti: fill(settings.buktiFormat), tahun: local.tahun, terimaDari: fill(settings.terimaDari), keperluan: fill(settings.keperluan),
      keterangan: fill(settings.keterangan), kotaKwitansi: fill(settings.kotaKwitansi), penerima: fill(settings.penerima),
      judulRekap: fill(settings.judulRekap), subjudulRekap: fill(settings.subjudulRekap), organisasi: fill(settings.organisasi),
      keteranganBarang: fill(settings.keteranganBarang), kotaRekap: fill(settings.kotaRekap),
      tanggal: formatLongDate(summary.payment.paid_on), tanggalRekap: formatShortDate(summary.payment.paid_on),
    }
    addKwitansiSheet(workbook, { summary, text, settings, tteId })
    addRekapSheet(workbook, { summary, lines: kwitansiRekapLines(summary, documents), text, settings, tteId,
      grandTotal: showGrandTotal && index === summaries.length - 1 ? grandTotal : null })
  })
  return workbook
}
