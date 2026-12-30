import { createRpdId, normalizeRpdItems, rpdHpsOrigin, RPD_HPS_ORIGINS } from './rpd.mjs'

export const RPD_IMPORT_HEADERS = [
  'No',
  'Nama Barang',
  'Gambar Barang',
  'Spesifikasi Teknis',
  'Merek dan Tipe',
  'Justifikasi/Urgensi Kebutuhan',
  'Jumlah',
  'Satuan',
  'Perkiraan Harga Satuan (Rp)',
  'Asal Barang untuk HPS',
  'Link Referensi Barang',
]

const fieldHeaders = {
  number: ['No', 'Nomor'],
  item_name: ['Nama Barang', 'Nama', 'Uraian', 'Uraian Barang', 'Item', 'Nama barang, spesifikasi teknis, merek & type'],
  image: ['Gambar Barang', 'Gambar', 'Foto', 'Foto Barang'],
  technical_specification: ['Spesifikasi Teknis', 'Spesifikasi', 'Spec'],
  brand_type: ['Merek dan Tipe', 'Merk dan Tipe', 'Merek', 'Merk', 'Brand', 'Merek Tipe', 'Merk Tipe', 'Merek Type', 'Merk Type'],
  justification: ['Justifikasi/Urgensi Kebutuhan', 'Justifikasi', 'Urgensi', 'Urgensi Kebutuhan', 'Alasan Kebutuhan'],
  quantity: ['Jumlah', 'Volume', 'Qty', 'Kuantitas'],
  unit: ['Satuan', 'Satuah', 'Unit'],
  estimated_unit_price: ['Perkiraan Harga Satuan (Rp)', 'Perkiraan Harga Satuan', 'Harga Satuan (Rp)', 'Harga Satuan', 'Harga (Rp)', 'Harga'],
  origin: ['Asal Barang untuk HPS', 'Asal Barang', 'Asal HPS', 'Asal', 'Origin'],
  receiving_location: ['Lokasi Penerimaan Barang', 'Lokasi Penerimaan', 'Lokasi'],
  output_description: ['Keluaran / Peruntukan Barang', 'Keluaran Barang', 'Peruntukan Barang', 'Keluaran', 'Peruntukan', 'Output', 'Kegunaan', 'Hasil Akhir'],
  reference_url: ['Link Referensi Barang', 'Link Referensi', 'Referensi Barang', 'Referensi', 'Link', 'URL'],
}
const fieldByHeader = new Map(Object.entries(fieldHeaders).flatMap(([field, labels]) =>
  labels.map(label => [headerKey(label), field])))
const genericPriceHeaders = new Set(['Harga', 'Harga (Rp)'].map(headerKey))
const totalHeaders = new Set(['Jumlah', 'Total', 'Grand Total', 'Total Harga', 'Total Harga (Rp)', 'Jumlah Harga'].map(headerKey))
const summarySheets = new Set(['jumlah', 'rekap', 'ringkasan', 'summary'])
const requiredFields = ['item_name', 'technical_specification', 'brand_type', 'justification',
  'quantity', 'unit', 'estimated_unit_price', 'origin', 'receiving_location']

function cellValue(value) {
  if (value == null) return ''
  if (typeof value !== 'object') return value
  if (typeof value.text === 'string') return value.text
  if (typeof value.result === 'string' || typeof value.result === 'number') return value.result
  if (Array.isArray(value.richText)) return value.richText.map(part => part.text).join('')
  return ''
}

function referenceValue(value) {
  if (value && typeof value === 'object' && typeof value.hyperlink === 'string') return value.hyperlink
  return cellValue(value)
}

function headerKey(value) {
  return String(cellValue(value)).toLocaleLowerCase('id-ID').replace(/[^\p{L}\p{N}]/gu, '')
}

function mapHeaders(headers) {
  const columns = {}
  headers.forEach((value, index) => {
    const key = headerKey(value)
    const field = fieldByHeader.get(key)
    if (!field) return
    const previous = columns[field]
    if (previous === undefined || (field === 'estimated_unit_price' &&
      genericPriceHeaders.has(headerKey(headers[previous])) && !genericPriceHeaders.has(key))) columns[field] = index
  })
  return columns
}

function hasItemHeaders(columns) {
  return columns.item_name !== undefined &&
    (columns.quantity !== undefined || columns.estimated_unit_price !== undefined)
}

function isTemplate(headers) {
  const keys = new Set(headers.map(value => String(cellValue(value)).trim().toLocaleLowerCase('id-ID')))
  return RPD_IMPORT_HEADERS.slice(1).every(header => keys.has(header.toLocaleLowerCase('id-ID')))
}

function worksheetValues(row, includeVerticalMerges = false) {
  const values = []
  row.eachCell(cell => {
    if (!cell.isMerged || (cell.master.col === cell.col && (includeVerticalMerges || cell.master.row === cell.row))) {
      values[cell.col - 1] = cell.value
    }
  })
  return values
}

export function findRpdImportSheets(workbook) {
  return workbook.worksheets.flatMap(worksheet => {
    if (summarySheets.has(headerKey(worksheet.name))) return []
    let best = null
    for (let rowNumber = 1; rowNumber <= Math.min(30, worksheet.rowCount); rowNumber += 1) {
      const headers = worksheetValues(worksheet.getRow(rowNumber))
      const columns = mapHeaders(headers)
      if (!hasItemHeaders(columns)) continue
      const score = Object.keys(columns).length
      if (!best || score > best.score) best = { worksheet, rowNumber, headers, columns, score }
    }
    return best ? [best] : []
  })
}

export function preferredRpdImportSheet(sheets) {
  return sheets.find(({ worksheet }) => worksheet.name === 'Data Barang') ?? (sheets.length === 1 ? sheets[0] : null)
}

function numericValue(value) {
  const rawValue = cellValue(value)
  if (typeof rawValue === 'number') return rawValue
  const text = String(rawValue).trim().replace(/^Rp\.?\s*/i, '').replace(/\s/g, '')
  if (!text) return ''
  if (/^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) {
    return Number(text.replace(/\./g, '').replace(',', '.'))
  }
  if (text.includes(',') && !text.includes('.')) return Number(text.replace(',', '.'))
  return Number(text)
}

function originValue(value) {
  const origin = String(cellValue(value)).trim().toLocaleLowerCase('id-ID')
  if (origin === 'domestic' || origin.includes('dalam negeri') || origin.includes('e-commerce') || origin.includes('ecommerce')) {
    return 'domestic'
  }
  if (origin === 'foreign' || origin.includes('luar negeri')) return 'foreign'
  return origin
}

function isNumberingGuide(values, columns) {
  const entries = Object.entries(columns)
    .filter(([field]) => field !== 'number')
    .map(([, index]) => [index, String(cellValue(values[index])).trim()])
    .filter(([, value]) => value)
    .sort(([a], [b]) => a - b)
  return entries.length >= 3 && entries.every(([column, value], index) => {
    if (!/^[+-]?\d+$/.test(value)) return false
    const number = Math.abs(Number(value))
    if (index === 0) return number === 1 || number === 2
    const [previousColumn, previousValue] = entries[index - 1]
    const difference = number - Math.abs(Number(previousValue))
    return difference > 0 && difference <= column - previousColumn
  })
}

export function parseRpdImportRows(headers, rows, receivingLocation, strict = isTemplate(headers)) {
  const columns = mapHeaders(headers)
  if (!hasItemHeaders(columns)) {
    throw new Error('Kolom template tidak lengkap: diperlukan Nama Barang serta Jumlah atau Harga Satuan.')
  }

  const parsedRows = []
  for (const { rowNumber, values } of rows) {
    const read = field => values[columns[field]]
    const text = field => String(cellValue(read(field))).trim()
    if (totalHeaders.has(headerKey(read('item_name'))) ||
      (!text('item_name') && values.some(value => totalHeaders.has(headerKey(value))))) break
    const quantity = numericValue(read('quantity'))
    // Bila kolom harga kosong dan Satuan berisi angka saja, angka itu disalin ke Perkiraan Harga Satuan.
    // Satuan tetap seperti yang diisi.
    const unitNumber = !strict && /^(Rp\.?\s*)?[\d.,\s]+$/i.test(text('unit')) ? numericValue(read('unit')) : ''
    const unitIsPrice = Number.isFinite(unitNumber) && unitNumber > 0
    const columnPrice = numericValue(read('estimated_unit_price'))
    const priceFromUnit = unitIsPrice && !(Number.isFinite(columnPrice) && columnPrice > 0)
    const price = priceFromUnit ? unitNumber : columnPrice
    const origin = rpdHpsOrigin(originValue(read('origin')))
    const reference = String(referenceValue(read('reference_url'))).trim()
    if (Object.keys(columns).every(field => field === 'image' || field === 'number' || !text(field))) continue
    if (isNumberingGuide(values, columns)) continue
    if (!strict && !text('item_name') && !(quantity > 0 || price > 0)) continue
    const item = {
      item_id: createRpdId(),
      item_name: text('item_name'),
      image_path: null,
      technical_specification: text('technical_specification'),
      brand_type: text('brand_type'),
      justification: text('justification'),
      quantity: strict || (Number.isFinite(quantity) && quantity > 0) ? quantity : '',
      unit: text('unit'),
      estimated_unit_price: strict || (Number.isFinite(price) && price > 0) ? price : '',
      estimated_total: quantity > 0 && price > 0 ? Math.round(quantity * price) : '',
      origin: strict || Object.hasOwn(RPD_HPS_ORIGINS, origin) ? origin : '',
      receiving_location: receivingLocation || text('receiving_location'),
      reference_url: strict || /^https?:\/\//i.test(reference) ? reference : '',
    }
    if (text('output_description')) item.output_description = text('output_description')
    if (priceFromUnit) item.price_from_unit = true
    try {
      parsedRows.push({ source_row: rowNumber, item: strict ? normalizeRpdItems([item], receivingLocation)[0] : item })
    } catch (error) {
      throw new Error('Baris ' + rowNumber + ': ' + error.message)
    }
  }
  if (!parsedRows.length) throw new Error('Tidak ada baris barang yang dapat diimpor.')

  const items = parsedRows.map(row => row.item)
  if (strict) normalizeRpdItems(items, receivingLocation)
  return items.map((item, index) => ({ ...item, source_row: parsedRows[index].source_row }))
}

export function readRpdImportSheet({ worksheet, rowNumber, headers, columns }, receivingLocation) {
  const rows = []
  worksheet.eachRow(row => {
    if (row.number <= rowNumber || !worksheetValues(row).some(value => String(cellValue(value)).trim())) return
    rows.push({ rowNumber: row.number, values: worksheetValues(row, true) })
  })
  const items = parseRpdImportRows(headers, rows, receivingLocation, false)
  const pricesFromUnit = items.filter(item => item.price_from_unit).length
  for (const item of items) delete item.price_from_unit
  const itemRows = new Set(items.map(item => item.source_row))
  const images = new Map()
  if (columns.image !== undefined) {
    for (const image of worksheet.getImages()) {
      const { nativeRow, nativeCol } = image.range.tl
      if (nativeCol !== columns.image) continue
      const anchorRow = nativeRow + 1
      const row = worksheet.findRow(anchorRow)
      const photoMasterRow = row?.findCell(columns.image + 1)?.master.row
      const nameMasterRow = row?.findCell(columns.item_name + 1)?.master.row
      const sourceRow = [photoMasterRow, anchorRow, nameMasterRow].find(rowNumber => itemRows.has(rowNumber))
      if (sourceRow === undefined) continue
      if (images.has(sourceRow)) {
        throw new Error('Ada lebih dari satu gambar pada baris ' + sourceRow + '. Gunakan maksimal satu gambar per barang.')
      }
      images.set(sourceRow, image)
    }
  }
  const missingFields = requiredFields.filter(field => items.some(item => item[field] === ''))
    .map(field => fieldHeaders[field][0])
  const fractionalPrices = items.filter(item => item.estimated_unit_price !== '' &&
    !Number.isInteger(item.estimated_unit_price)).length
  return { items, images, missingFields, fractionalPrices, pricesFromUnit }
}
