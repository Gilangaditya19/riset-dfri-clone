import assert from 'node:assert/strict'
import test from 'node:test'
import { createRpdId, normalizeRpdItems, rpdExportRows, rpdItemsTotal, rpdHpsItemAmounts } from './rpd.mjs'
import { parseRpdImportRows, RPD_IMPORT_HEADERS } from './rpd-import.mjs'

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
  assert.throws(() => rpdHpsItemAmounts({ ...item, origin: '' }), /Tentukan asal barang/)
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
  assert.throws(() => parseRpdImportRows(['Nama Barang'], [], 'Pusat Riset'), /Kolom template tidak lengkap/)
})
