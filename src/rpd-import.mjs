import { createRpdId, normalizeRpdItems } from './rpd.mjs'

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
  return String(cellValue(value)).trim().toLocaleLowerCase('id-ID')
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

export function parseRpdImportRows(headers, rows, receivingLocation) {
  const headerIndexes = new Map(headers.map((header, index) => [headerKey(header), index]))
  const requiredHeaders = RPD_IMPORT_HEADERS.filter(header => header !== 'No')
  const missingHeaders = requiredHeaders.filter(header => !headerIndexes.has(headerKey(header)))
  if (missingHeaders.length) {
    throw new Error('Kolom template tidak lengkap: ' + missingHeaders.join(', ') + '.')
  }

  const headerIndex = header => headerIndexes.get(headerKey(header))
  const parsedRows = []
  for (const { rowNumber, values } of rows) {
    if (values.every(value => String(cellValue(value)).trim() === '')) continue
    const item = {
      item_id: createRpdId(),
      item_name: String(cellValue(values[headerIndex('Nama Barang')])).trim(),
      image_path: null,
      technical_specification: String(cellValue(values[headerIndex('Spesifikasi Teknis')])).trim(),
      brand_type: String(cellValue(values[headerIndex('Merek dan Tipe')])).trim(),
      justification: String(cellValue(values[headerIndex('Justifikasi/Urgensi Kebutuhan')])).trim(),
      quantity: numericValue(values[headerIndex('Jumlah')]),
      unit: String(cellValue(values[headerIndex('Satuan')])).trim(),
      estimated_unit_price: numericValue(values[headerIndex('Perkiraan Harga Satuan (Rp)')]),
      origin: originValue(values[headerIndex('Asal Barang untuk HPS')]),
      receiving_location: receivingLocation,
      reference_url: String(referenceValue(values[headerIndex('Link Referensi Barang')])).trim(),
    }
    try {
      parsedRows.push({ source_row: rowNumber, item: normalizeRpdItems([item], receivingLocation)[0] })
    } catch (error) {
      throw new Error('Baris ' + rowNumber + ': ' + error.message)
    }
  }
  if (!parsedRows.length) throw new Error('Tidak ada baris barang yang dapat diimpor.')

  const items = normalizeRpdItems(parsedRows.map(row => row.item), receivingLocation)
  return items.map((item, index) => ({ ...item, source_row: parsedRows[index].source_row }))
}
