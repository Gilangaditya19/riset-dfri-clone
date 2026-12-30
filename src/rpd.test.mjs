import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ExcelJS from 'exceljs'
import { applyRpdItemMarks, createRpdId, isRpdItemPurchasable, normalizeRpdItems, parseRpdAdminFee, rpdAdminFeeFor, rpdExportRows, rpdItemMarks, rpdItemsTotal, rpdHpsItemAmounts, rpdPurchasableTotal } from './rpd.mjs'
import { findRpdImportSheets, parseRpdImportRows, preferredRpdImportSheet, readRpdImportSheet, RPD_IMPORT_HEADERS } from './rpd-import.mjs'
import { excelImageToFile } from './rpd-image.mjs'

test('allows saved RPD images from the Supabase Storage origin in the Vercel policy', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
  const policy = config.headers.find(rule => rule.source === '/(.*)').headers
    .find(header => header.key === 'Content-Security-Policy').value
  const imageSources = policy.split(';').map(directive => directive.trim().split(/\s+/))
    .find(([name]) => name === 'img-src').slice(1)
  assert.deepEqual(new Set(imageSources), new Set(["'self'", 'data:', 'blob:', 'https://nredddwhfeeqvjthjhrh.supabase.co']))
})

const item = {
  item_id: 'item-1',
  item_name: 'Kabel pelangi',
  technical_specification: '40 PIN, 20 meter',
  brand_type: 'CNC Store',
  justification: 'Komponen prototipe subsistem satelit.',
  quantity: '20',
  unit: 'meter',
  estimated_unit_price: '32000',
  origin: 'domestic',
  receiving_location: 'Pusat Riset',
  reference_url: 'https://example.test/item',
}

test('creates UUID item IDs when randomUUID is unavailable', () => {
  const id = createRpdId({ getRandomValues: bytes => bytes.fill(1) })
  assert.equal(id, '01010101-0101-4101-8101-010101010101')
  assert.match(createRpdId({}), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})

test('prepares one Excel row per item with its RPD and proposal details', () => {
  const request = {
    id: 8, researcher_id: 2, proposal_id: 3, status: 'PENDING', updated_at: '2026-12-18T01:00:00Z',
    reviewer_note: 'Lengkapi detail',
    items: [
      { ...item, item_name: 'Kabel', quantity: 2, estimated_unit_price: 32000 },
      { ...item, item_name: 'Adaptor', quantity: 3, estimated_unit_price: 10000 },
    ],
  }
  const rows = rpdExportRows(
    [request],
    [{ id: 2, name: 'Periset A', proposal_id: 3, pusat_riset_id: 5, phone: '08123456789' }],
    [{ id: 3, title: 'Proposal A', contract_number: 'DFRI/003', researcher_name: 'Ketua A' }],
    [{ id: 5, name: 'Pusat Riset A' }],
  )
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[0], {
    request_id: 8,
    status: 'PENDING',
    updated_at: request.updated_at,
    center_name: 'Pusat Riset A',
    contract_number: 'DFRI/003',
    proposal_title: 'Proposal A',
    researcher_name: 'Periset A',
    contact: '08123456789',
    reviewer_note: 'Lengkapi detail',
    item_number: 1,
    item_name: 'Kabel',
    image_path: '',
    origin: 'domestic',
    technical_specification: item.technical_specification,
    brand_type: item.brand_type,
    justification: item.justification,
    quantity: 2,
    unit: item.unit,
    estimated_unit_price: 32000,
    estimated_total: 64000,
    receiving_location: item.receiving_location,
    reference_url: item.reference_url,
    output_description: '',
    output_image_path: '',
  })
  assert.equal(rows[1].item_number, 2)
  assert.equal(rows[1].item_name, 'Adaptor')
  assert.equal(rows[1].estimated_total, 30000)
  assert.equal(rpdItemsTotal(request.items), 94000)
})

test('exports blank metadata when researcher, proposal, or center details are unavailable', () => {
  const [row] = rpdExportRows([{ ...item, id: 9, researcher_id: 2, proposal_id: 3, items: [item] }], [], [], [])
  assert.equal(row.center_name, '')
  assert.equal(row.contract_number, '')
  assert.equal(row.proposal_title, '')
  assert.equal(row.researcher_name, '')
  assert.equal(row.contact, '')
})

test('normalizes RPD goods and derives their estimated total', () => {
  assert.deepEqual(normalizeRpdItems([item]), [{
    item_id: 'item-1',
    item_name: 'Kabel pelangi',
    image_path: null,
    technical_specification: '40 PIN, 20 meter',
    brand_type: 'CNC Store',
    justification: 'Komponen prototipe subsistem satelit.',
    quantity: 20,
    unit: 'meter',
    estimated_unit_price: 32000,
    estimated_total: 640000,
    origin: 'domestic',
    receiving_location: 'Pusat Riset',
    reference_url: 'https://example.test/item',
  }])
})

test('applies one selected receiving location to every RPD item', () => {
  const items = normalizeRpdItems([
    { ...item, item_id: 'item-1', receiving_location: 'Lokasi lama' },
    { ...item, item_id: 'item-2', receiving_location: 'Lokasi berbeda' },
  ], 'KST Jacob Salatun, Rumpin')
  assert.deepEqual(items.map(row => row.receiving_location), [
    'KST Jacob Salatun, Rumpin',
    'KST Jacob Salatun, Rumpin',
  ])
})

test('calculates HPS prices using the selected item origin without changing RPD prices', () => {
  const domesticItem = { ...item, quantity: 2, estimated_unit_price: 32000 }
  const foreignItem = { ...domesticItem, origin: 'foreign' }
  assert.deepEqual(rpdHpsItemAmounts(domesticItem), { hps_unit_price: 40000, hps_total: 80000 })
  assert.deepEqual(rpdHpsItemAmounts(foreignItem), { hps_unit_price: 54400, hps_total: 108800 })
  assert.equal(domesticItem.estimated_unit_price, 32000)
  assert.throws(() => rpdHpsItemAmounts({ ...item, origin: 'unknown' }), /Tentukan asal barang/)
})

test('exports legacy items with a missing HPS origin as domestic', () => {
  const items = [undefined, null, '', ' ', 'foreign'].map(origin => ({ ...item, origin }))
  const rows = rpdExportRows([{ items }], [], [], [])
  assert.deepEqual(rows.map(row => row.origin), ['domestic', 'domestic', 'domestic', 'domestic', 'foreign'])
  assert.deepEqual(items.slice(0, 4).map(row => rpdHpsItemAmounts(row).hps_unit_price), [40000, 40000, 40000, 40000])
})

test('rejects invalid quantities, unsafe totals, duplicate rows, and unsafe reference URLs', () => {
  assert.throws(() => normalizeRpdItems([]), /minimal satu barang/)
  assert.throws(() => normalizeRpdItems([{ ...item, quantity: '0' }]), /jumlah barang/)
  assert.throws(() => normalizeRpdItems([{ ...item, quantity: '1000000000', estimated_unit_price: '9007199254740991' }]), /melebihi batas/)
  assert.throws(() => normalizeRpdItems([
    { ...item, item_id: 'item-1', quantity: '1', estimated_unit_price: '4503599627370496' },
    { ...item, item_id: 'item-2', quantity: '1', estimated_unit_price: '4503599627370496' },
  ]), /Total perkiraan harga RPD melebihi/)
  assert.throws(() => normalizeRpdItems([item, item]), /ID unik/)
  assert.throws(() => normalizeRpdItems([{ ...item, reference_url: 'javascript:alert(1)' }]), /HTTP atau HTTPS/)
  assert.throws(() => normalizeRpdItems([{ ...item, origin: '' }]), /Pilih asal barang/)
})

test('imports item rows from the RPD spreadsheet template and normalizes Indonesian prices and origins', () => {
  const rows = parseRpdImportRows(RPD_IMPORT_HEADERS, [{
    rowNumber: 2,
    values: [
      1, 'Kabel pelangi', '', '40 PIN, 20 meter', 'CNC Store',
      'Komponen prototipe subsistem satelit.', 2, 'meter', 'Rp 32.000',
      'Dalam negeri / e-commerce', { text: 'Referensi', hyperlink: 'https://example.test/item' },
    ],
  }, {
    rowNumber: 3,
    values: Array(RPD_IMPORT_HEADERS.length).fill(''),
  }], 'KST Jacob Salatun, Rumpin')

  assert.equal(rows.length, 1)
  assert.equal(rows[0].source_row, 2)
  assert.equal(rows[0].item_name, 'Kabel pelangi')
  assert.equal(rows[0].estimated_unit_price, 32000)
  assert.equal(rows[0].origin, 'domestic')
  assert.equal(rows[0].receiving_location, 'KST Jacob Salatun, Rumpin')
  assert.equal(rows[0].reference_url, 'https://example.test/item')
})

test('reports spreadsheet import errors with the row number and missing template headers', () => {
  const invalidRows = [{
    rowNumber: 7,
    values: [
      1, 'Kabel pelangi', '', '40 PIN', 'CNC Store', 'Komponen prototipe.',
      2, 'meter', 32000, 'Asal tidak dikenal', '',
    ],
  }]
  assert.throws(() => parseRpdImportRows(RPD_IMPORT_HEADERS, invalidRows, 'Pusat Riset'), /Baris 7: Pilih asal barang/)
  assert.equal(parseRpdImportRows(RPD_IMPORT_HEADERS, invalidRows, 'Pusat Riset', false)[0].origin, '')
  assert.throws(() => parseRpdImportRows(['Nama Barang'], [], 'Pusat Riset'), /Kolom template tidak lengkap/)
})

test('defaults a blank HPS origin in the template and preserves foreign origins', () => {
  const rows = ['', 'Luar negeri'].map((origin, index) => ({
    rowNumber: index + 2,
    values: [index + 1, 'Kabel', '', '40 PIN', 'CNC Store', 'Komponen prototipe.', 2, 'meter', 32000, origin, ''],
  }))
  assert.deepEqual(parseRpdImportRows(RPD_IMPORT_HEADERS, rows, 'Pusat Riset').map(item => item.origin), ['domestic', 'foreign'])
})

function addRpdTestImage(workbook, sheet, col, row) {
  const image = workbook.addImage({
    extension: 'png',
    base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC1sAAAAASUVORK5CYII=',
  })
  sheet.addImage(image, { tl: { col, row }, ext: { width: 1, height: 1 } })
}

async function reloadRpdWorkbook(workbook) {
  return new ExcelJS.Workbook().xlsx.load(await workbook.xlsx.writeBuffer())
}

test('prefers the original Data Barang template and retains its item and photo handling', async () => {
  const workbook = new ExcelJS.Workbook()
  workbook.addWorksheet('Periset').addRow(['Item', 'Qty'])
  const template = workbook.addWorksheet('Data Barang')
  template.addRow(RPD_IMPORT_HEADERS)
  template.addRow([1, 'Kabel', '', '40 PIN', 'Merek A', 'Uji', 2, 'meter', 'Rp 32.000', 'Dalam negeri', ''])
  addRpdTestImage(workbook, template, 2, 1)
  const sheet = preferredRpdImportSheet(findRpdImportSheets(await reloadRpdWorkbook(workbook)))
  assert.equal(sheet.worksheet.name, 'Data Barang')
  const { items, images, missingFields } = readRpdImportSheet(sheet, 'KST Jacob Salatun, Rumpin')
  assert.equal(items.length, 1)
  assert.equal(items[0].estimated_total, 64000)
  assert.equal(items[0].origin, 'domestic')
  assert.deepEqual([...images.keys()], [2])
  assert.deepEqual(missingFields, [])
  assert.deepEqual(readRpdImportSheet(sheet).missingFields, ['Lokasi Penerimaan Barang'])
})

test('discovers the four researcher layouts, imports selected rows, and skips the recap', async () => {
  const workbook = new ExcelJS.Workbook()
  const retno = workbook.addWorksheet('retno')
  retno.getRow(7).values = [null, 'No', 'Nama Barang', 'Gambar Barang', 'Spesifikasi Teknis', 'Merek dan Tipe',
    'Justifikasi/Urgensi Kebutuhan', 'Jumlah', 'Satuan', { richText: [{ text: 'Perkiraan Harga Satuan\n' }, { text: '(Rp)' }] },
    'PPN 12%', 'Lokasi Penerimaan Barang', 'Link Referensi Barang', 'Dokumentasi']
  retno.getRow(8).values = [null, 1, 'Kabel', null, '40 PIN', 'Merek A', 'Uji', 2, 'pak', 32000, 64000, 'Lab A',
    { text: 'Toko', hyperlink: 'https://example.test/kabel' }]
  retno.mergeCells('B9:G9')
  retno.getCell('B9').value = 'TOTAL'
  retno.getCell('K9').value = { formula: 'SUM(K8:K8)', result: 64000 }
  retno.getRow(10).values = [null, 2, 'Tidak diimpor', null, null, null, null, 4]
  addRpdTestImage(workbook, retno, 3, 7)
  addRpdTestImage(workbook, retno, 13, 7)
  addRpdTestImage(workbook, retno, 3, 0)

  const ahmedi = workbook.addWorksheet('Ahmedi')
  ahmedi.getRow(8).values = [null, 'No', 'Nama barang, spesifikasi teknis, merek & type', 'Justifikasi / urgensi kebutuhan',
    'Volume', 'Harga satuan', 'Total', 'PPN (12%)', 'Link referensi barang', 'Dokumentasi']
  ahmedi.getRow(9).values = [null, 1, 'Karet lembaran 5 mm', 'Uji', 8, 'Rp 3.125', 25000, 28000]
  addRpdTestImage(workbook, ahmedi, 9, 8)

  const heru = workbook.addWorksheet('Heru')
  heru.getRow(3).values = ['Item', 'Qty']
  heru.getRow(16).values = [null, 'No', 'Nama Barang', 'Gambar Barang', 'Spesifikasi Teknis', 'Merek dan Tipe',
    'Justifikasi/Urgensi Kebutuhan ', 'Jumlah', 'Satuan', 'Perkiraan Harga Satuan (Rp)', 'PPN 11%',
    'Total Harga (Rp)', 'Lokasi Penerimaan Barang', 'Link Referensi Barang', 'Dokumentasi']
  heru.getRow(17).values = [null, 1, 'Obeng 1', null, 'Baja', null, 'Uji', 2, 'buah', { formula: '49000*1.2', result: 58800 },
    0, 117600, 'Lab B', 'Penawaran']
  heru.getRow(18).values = [null, null, 'Obeng 2', null, 'Baja', null, 'Uji', 1, 'buah', 64000.4, 0, 64000, 'Lab B']
  heru.mergeCells('B17:B18')
  heru.mergeCells('E17:E18')
  heru.getCell('E17').value = 'Baja'
  heru.getRow(19).values = [null, 'Total Harga', null, null, null, null, null, null, null, null, null, 181600]
  addRpdTestImage(workbook, heru, 14, 16)

  const idris = workbook.addWorksheet('idris')
  idris.getRow(6).values = ['No', 'Nama Barang', 'Gambar Barang', 'Spesifikasi Teknis', 'Merek dan Tipe',
    'Justifikasi/Urgensi\n Kebutuhan', 'Volume', 'Satuah', 'Harga Satuan', 'Total', 'PPN 12%',
    'Lokasi Penerimaan\n Barang', 'Link Referensi Barang', 'Dokumentasi']
  idris.getRow(7).values = [null, -1, -2, -3, -4, -5, -6, null, null, null, -9, -10, -11]
  idris.getRow(8).values = [1, 'Baut', null, 'M10', 'Merek B', 'Uji', 4, 'pcs', 25000, 100000, null, 'Lab C', 'Penawaran Quotation']
  idris.getCell('A10').value = 'Jumlah'
  idris.getCell('J10').value = 100000
  addRpdTestImage(workbook, idris, 13, 7)

  const recap = workbook.addWorksheet('JUMLAH')
  recap.getRow(2).values = [null, 'MEI']
  recap.getRow(3).values = [null, 1, 'Retno', 64000]
  recap.getRow(7).values = [null, null, 'JUMLAH', 445600]
  recap.getRow(8).values = [null, 'Uraian', 'Jumlah']

  const sheets = findRpdImportSheets(await reloadRpdWorkbook(workbook))
  assert.deepEqual(sheets.map(({ worksheet, rowNumber }) => [worksheet.name, rowNumber]),
    [['retno', 7], ['Ahmedi', 8], ['Heru', 16], ['idris', 6]])
  assert.equal(preferredRpdImportSheet(sheets), null)
  assert.equal(preferredRpdImportSheet([sheets[1]]), sheets[1])
  const [a, b, c, d] = sheets.map(sheet => readRpdImportSheet(sheet))
  assert.deepEqual(a.items.map(item => [item.source_row, item.receiving_location, item.reference_url]),
    [[8, 'Lab A', 'https://example.test/kabel']])
  assert.deepEqual([...a.images.keys()], [8])
  assert.deepEqual(a.missingFields, [])
  assert.deepEqual(b.items.map(item => [item.item_name, item.quantity, item.estimated_unit_price, item.unit]),
    [['Karet lembaran 5 mm', 8, 3125, '']])
  assert.deepEqual(b.missingFields, ['Spesifikasi Teknis', 'Merek dan Tipe', 'Satuan', 'Lokasi Penerimaan Barang'])
  assert.ok([a, b, c, d].every(result => result.items.every(item => item.origin === 'domestic')))
  assert.deepEqual(c.items.map(item => [item.source_row, item.technical_specification, item.estimated_unit_price, item.reference_url]),
    [[17, 'Baja', 58800, ''], [18, 'Baja', 64000.4, '']])
  assert.equal(c.fractionalPrices, 1)
  assert.deepEqual(d.items.map(item => [item.source_row, item.unit, item.receiving_location, item.reference_url]),
    [[8, 'pcs', 'Lab C', '']])
  assert.deepEqual([b.images.size, c.images.size, d.images.size], [0, 0, 0])
})

test('imports a minimal header using quantity or price and leaves absent values blank', () => {
  const [byQuantity] = parseRpdImportRows(['Uraian', 'Kuantitas'], [{ rowNumber: 2, values: ['Kabel', 3] }])
  const [byPrice] = parseRpdImportRows(['ITEM', 'Harga'], [{ rowNumber: 2, values: ['Kabel', 25000] }])
  assert.deepEqual([byQuantity.quantity, byQuantity.estimated_unit_price], [3, ''])
  assert.deepEqual([byPrice.quantity, byPrice.estimated_unit_price], ['', 25000])
})

test('skips rows with only vertical merge continuations but preserves shared fields on real items', async () => {
  const workbook = new ExcelJS.Workbook()
  const worksheet = workbook.addWorksheet('Barang')
  worksheet.addRows([
    ['Nama Barang', 'Jumlah', 'Spesifikasi'],
    ['Kabel', 2, '20 m'],
    [],
    ['Steker', 1],
  ])
  worksheet.mergeCells('A2:A3')
  worksheet.mergeCells('B2:B3')
  worksheet.mergeCells('C2:C4')
  const [sheet] = findRpdImportSheets(await reloadRpdWorkbook(workbook))
  const { items } = readRpdImportSheet(sheet)
  assert.deepEqual(items.map(item => [item.source_row, item.item_name, item.technical_specification]),
    [[2, 'Kabel', '20 m'], [4, 'Steker', '20 m']])
})

test('stops at a total label but not at a brand named Total before the item name', () => {
  const items = parseRpdImportRows(['No', 'Brand', 'Nama Barang', 'Qty'], [
    { rowNumber: 2, values: [1, 'Merk A', 'Kabel', 1] },
    { rowNumber: 3, values: [2, 'Total', 'Bor', 2] },
    { rowNumber: 4, values: [3, 'Merk B', 'Steker', 3] },
    { rowNumber: 5, values: ['Grand Total', '', '', 6] },
    { rowNumber: 6, values: [4, 'Merk C', 'Tidak diimpor', 4] },
  ])
  assert.deepEqual(items.map(item => item.item_name), ['Kabel', 'Bor', 'Steker'])
})

test('prefers explicit unit prices over generic Harga regardless of column order', () => {
  const headers = ['Nama Barang', 'Harga', 'Harga Satuan (Rp)', 'Jumlah']
  const values = ['Kabel', 60000, 20000, 3]
  const [forward] = parseRpdImportRows(headers, [{ rowNumber: 2, values }])
  const [reverse] = parseRpdImportRows([...headers].reverse(), [{ rowNumber: 2, values: [...values].reverse() }])
  assert.deepEqual([forward.estimated_unit_price, reverse.estimated_unit_price], [20000, 20000])
})

test('stops at a total footer to the right of a blank item name', () => {
  const items = parseRpdImportRows(['Nama Barang', 'Brand', 'Qty', 'Harga'], [
    { rowNumber: 2, values: ['Kabel', 'Total', 1, 5000] },
    { rowNumber: 3, values: ['', 'Grand Total', 1, 5000] },
    { rowNumber: 4, values: ['Tidak diimpor', '', 2, 10000] },
  ])
  assert.deepEqual(items.map(item => [item.source_row, item.item_name, item.brand_type]), [[2, 'Kabel', 'Total']])
})

test('assigns photos anchored in vertical merge continuations to their imported item rows', async () => {
  const workbook = new ExcelJS.Workbook()
  const worksheet = workbook.addWorksheet('Barang')
  worksheet.addRows([
    ['Nama Barang', 'Foto', 'Jumlah', 'Dokumentasi'],
    ['Kabel', null, 2],
    [],
    ['Steker', null, 1],
    [],
  ])
  worksheet.mergeCells('B2:B3')
  worksheet.mergeCells('A4:A5')
  addRpdTestImage(workbook, worksheet, 1, 2)
  addRpdTestImage(workbook, worksheet, 1, 4)
  addRpdTestImage(workbook, worksheet, 3, 2)
  const [sheet] = findRpdImportSheets(await reloadRpdWorkbook(workbook))
  const { items, images } = readRpdImportSheet(sheet)
  assert.deepEqual(items.map(item => item.source_row), [2, 4])
  assert.deepEqual([...images.keys()], [2, 4])
})

test('converts embedded RPD photos without fetching their blob URL', async t => {
  const workbook = new ExcelJS.Workbook()
  const worksheet = workbook.addWorksheet('Barang')
  addRpdTestImage(workbook, worksheet, 0, 0)
  const stored = await reloadRpdWorkbook(workbook)
  const [image] = stored.getWorksheet('Barang').getImages()
  assert.ok(image)
  const embedded = stored.getImage(Number(image.imageId))
  const png = Buffer.from(embedded.buffer)
  const objectUrl = 'blob:https://example.test/rpd-image'
  t.mock.method(globalThis, 'fetch', () => { throw new Error('Blocked by connect-src') })
  const createUrl = t.mock.method(URL, 'createObjectURL', blob => {
    assert.equal(blob.type, 'image/png')
    assert.equal(blob.size, png.length)
    return objectUrl
  })
  const revokeUrl = t.mock.method(URL, 'revokeObjectURL', () => {})
  t.after(() => {
    delete globalThis.Image
    delete globalThis.document
  })
  globalThis.Image = class {
    naturalWidth = 1
    naturalHeight = 1
    set src(value) {
      assert.equal(value, objectUrl)
      this.onload()
    }
  }
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({ drawImage() {} }),
      toDataURL: () => 'data:image/png;base64,' + png.toString('base64'),
    }),
  }
  const file = await excelImageToFile(stored, image)
  assert.equal(file.type, 'image/png')
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), png)
  assert.equal(createUrl.mock.callCount(), 1)
  assert.deepEqual(revokeUrl.mock.calls.map(call => call.arguments), [[objectUrl]])
})

test('RPD signature block uses the center head as approver and the team leader as proposer', async () => {
  const { normalizeNip, rpdSignatures } = await import('./rpd.mjs')
  const center = { id: 5, name: 'Pusat Riset Teknologi Penerbangan', head_name: 'Dr. Fadilah', head_nip: '197007231989111001', signature_city: 'Rumpin' }
  const researcher = { name: 'Dr. Dony, S.T., M.T.', nip: '19820527200801007' }
  const signatures = rpdSignatures({ request: { status: 'APPROVED', submitted_at: '2026-12-01T18:30:00Z', updated_at: '2026-12-20T03:00:00Z' }, researcher, center })
  assert.equal(signatures.place, 'Rumpin')
  // Submission date in Jakarta time, not the later review date.
  assert.equal(signatures.date, '2 Desember 2026')
  assert.deepEqual(signatures.approver, { role: 'Menyetujui,', title: 'Kepala Pusat Riset Teknologi Penerbangan', name: 'Dr. Fadilah', nip: '197007231989111001', rank: '' })
  const acting = rpdSignatures({ request: null, center: { ...center, head_title: 'Plt. Kepala Pusat Riset Teknologi Penerbangan', head_rank: 'Pembina (IV/a)' } })
  assert.deepEqual([acting.approver.title, acting.approver.rank], ['Plt. Kepala Pusat Riset Teknologi Penerbangan', 'Pembina (IV/a)'])
  assert.deepEqual(signatures.proposer, { role: 'Pengusul,', name: 'Dr. Dony, S.T., M.T.', nip: '19820527200801007' })
  assert.deepEqual(signatures.missing, [])

  const draft = rpdSignatures({ request: { status: 'DRAFT', updated_at: '2026-01-01T00:00:00Z' }, proposal: { researcher_name: 'Ketua' } }, new Date('2026-12-23T05:00:00Z'))
  assert.equal(draft.date, '23 Desember 2026')
  assert.equal(draft.proposer.name, 'Ketua')
  assert.deepEqual(draft.missing, ['nama Kepala Pusat Riset', 'NIP Kepala Pusat Riset', 'kota tanda tangan', 'NIP Ketua Tim Periset'])
  // Tanda TT Elektronik hanya untuk ajuan yang sudah disetujui.
  assert.equal(signatures.electronicSignature, true)
  assert.deepEqual(['DRAFT', 'PENDING', 'REJECTED'].map(status => rpdSignatures({ request: { status } }).electronicSignature), [false, false, false])
  assert.equal(acting.electronicSignature, false)

  assert.equal(normalizeNip(' 1982 0527 2008 01007 '), '19820527200801007')
  assert.equal(normalizeNip(''), null)
  assert.throws(() => normalizeNip('NIP-123'), /NIP harus/)
})

test('Excel images are centered over a range of columns', async () => {
  const { excelCenteredAnchor } = await import('./rpd.mjs')
  // Kolom 75 px + 75 px (lebar 10): gambar 50 px mulai 50 px dari kiri, di kolom pertama.
  assert.deepEqual(excelCenteredAnchor([{ width: 10 }, { width: 10 }], 0, 2, 50), { nativeCol: 0, nativeColOff: 50 * 9525 })
  // Mulai dari kolom ke-2 (indeks 1): offset (40 + 75 - 25) / 2 = 45 px melewati kolom 40 px.
  assert.deepEqual(excelCenteredAnchor([{ width: 1 }, { width: 5 }, { width: 10 }], 1, 2, 25), { nativeCol: 2, nativeColOff: 5 * 9525 })
  assert.deepEqual(excelCenteredAnchor([{ width: 1 }], 0, 1, 500), { nativeCol: 0, nativeColOff: 0 })
})

test('a number in the Satuan column is copied to the price when the price is empty', () => {
  const headers = ['No', 'Nama Barang', 'Jumlah', 'Satuan', 'Harga Perkiraan Sendiri [Rp]']
  const [moved, priced, unit] = parseRpdImportRows(headers, [
    { rowNumber: 14, values: [1, 'Raspberry Pi 4', 2, 2050200, 2562750] },
    { rowNumber: 15, values: [2, 'Kabel', 1, 'Rp 15.000', null] },
    { rowNumber: 16, values: [3, 'Baut', 4, 'pcs', null] },
  ], 'Pusat Riset', false)
  assert.deepEqual([moved.unit, moved.estimated_unit_price, moved.estimated_total, moved.price_from_unit], ['2050200', 2050200, 4100400, true])
  assert.deepEqual([priced.unit, priced.estimated_unit_price, priced.price_from_unit], ['Rp 15.000', 15000, true])
  assert.deepEqual([unit.unit, unit.estimated_unit_price, unit.price_from_unit], ['pcs', '', undefined])

  const [kept] = parseRpdImportRows(['Nama Barang', 'Jumlah', 'Satuan', 'Harga Satuan'],
    [{ rowNumber: 2, values: ['Sensor', 1, '2050200', 1800000] }], 'Pusat Riset', false)
  assert.deepEqual([kept.unit, kept.estimated_unit_price, kept.price_from_unit], ['2050200', 1800000, undefined])
})

test('verification marks: purchasable and modal/bahan per item', () => {
  const base = { item_id: 'a', item_name: 'A', technical_specification: 's', brand_type: 'b', justification: 'j', quantity: 2, unit: 'pcs', estimated_unit_price: 1000, origin: 'domestic', receiving_location: 'L' }
  const items = [base, { ...base, item_id: 'b', purchasable: false, category: 'modal' }, { ...base, item_id: 'c', purchasable: 'no', category: 'x' }]
  assert.deepEqual(items.map(rpdItemMarks), [{}, { purchasable: false, category: 'modal' }, {}])
  assert.deepEqual(items.map(isRpdItemPurchasable), [true, false, true])
  assert.equal(rpdPurchasableTotal(items), 4000)
  const marked = applyRpdItemMarks(items, { a: { purchasable: false, category: 'bahan' }, b: { category: null }, c: { category: 'modal' } })
  assert.deepEqual(marked.map(item => [item.purchasable, item.category]), [[false, 'bahan'], [false, undefined], [true, 'modal']])
  assert.equal(marked[0].item_name, 'A')
  const normalized = normalizeRpdItems(items)
  assert.deepEqual(normalized.map(item => [item.purchasable, item.category]), [[undefined, undefined], [false, 'modal'], [undefined, undefined]])
})

test('rejected items are left out of RPD/HPS exports and renumbered', () => {
  const base = { item_name: 'A', technical_specification: 's', brand_type: 'b', justification: 'j', quantity: 2, unit: 'pcs', estimated_unit_price: 1000, origin: 'domestic', receiving_location: 'L' }
  const request = { id: 1, researcher_id: 1, proposal_id: 1, status: 'APPROVED', items: [
    { ...base, item_id: 'a', purchasable: false }, { ...base, item_id: 'b', item_name: 'B' }, { ...base, item_id: 'c', item_name: 'C', purchasable: true }] }
  const rows = rpdExportRows([request], [], [], [])
  assert.deepEqual(rows.map(row => [row.item_number, row.item_name]), [[1, 'B'], [2, 'C']])
  assert.deepEqual(rpdExportRows([{ ...request, items: [request.items[0]] }], [], [], []), [])
})

test('RPD items keep an optional output description and sketch', () => {
  const base = { item_id: 'a', item_name: 'A', technical_specification: 's', brand_type: 'b', justification: 'j', quantity: 1, unit: 'pcs', estimated_unit_price: 1000, origin: 'domestic', receiving_location: 'L' }
  const [plain, filled] = normalizeRpdItems([base, { ...base, item_id: 'b', output_description: '  Dipasang di sirip roket  ', output_image_path: 'u/sketsa.png' }])
  assert.equal('output_description' in plain || 'output_image_path' in plain, false)
  assert.deepEqual([filled.output_description, filled.output_image_path], ['Dipasang di sirip roket', 'u/sketsa.png'])
  assert.throws(() => normalizeRpdItems([{ ...base, output_description: 'x'.repeat(2001) }]), /Keluaran/)
  const [imported] = parseRpdImportRows(['Nama Barang', 'Jumlah', 'Satuan', 'Harga Satuan', 'Peruntukan'],
    [{ rowNumber: 2, values: ['Sensor', 1, 'pcs', 1000, 'Modul telemetri roket'] }], 'Pusat Riset', false)
  assert.equal(imported.output_description, 'Modul telemetri roket')
})

test('admin fee is optional: blank or zero means no fee', () => {
  assert.equal(parseRpdAdminFee(''), null)
  assert.equal(parseRpdAdminFee(undefined), null)
  assert.equal(parseRpdAdminFee('0'), null)
  assert.equal(parseRpdAdminFee(' 6500 '), 6500)
  assert.throws(() => parseRpdAdminFee('6.500'), /angka rupiah bulat/)
  assert.throws(() => parseRpdAdminFee('-1'), /angka rupiah bulat/)
  assert.throws(() => parseRpdAdminFee('1000000000001'), /maksimal/)
  const fees = [{ rpd_request_id: 7, amount: 6500 }]
  assert.equal(rpdAdminFeeFor(fees, '7'), 6500)
  assert.equal(rpdAdminFeeFor(fees, 8), null)
  assert.equal(rpdAdminFeeFor(undefined, 7), null)
})
