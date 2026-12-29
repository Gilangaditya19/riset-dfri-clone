// Jenis belanja baku. Every proposal's RAB uses these pos names; a transaction's pos says which jenis
// belanja it is, while the money still comes from the researcher's pagu.
export const STANDARD_RAB_ITEMS = ['Belanja Bahan Riset', 'Belanja Jasa Lainnya', 'Jasa Profesi', 'Perjalanan Dinas Biasa/ Dalam Kota']

// Pos umum: satu pos untuk seluruh jenis belanja, bila pagu proposal tidak dirinci per jenis. Transaksi dengan
// jenis belanja yang tidak punya pos sendiri dicatat di pos ini; jenis belanjanya tetap tercatat di transaksi.
export const ALL_JENIS_BELANJA = 'Semua Jenis Belanja'

const sameName = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()

export function standardRabIndex(name) {
  const index = STANDARD_RAB_ITEMS.findIndex(standard => sameName(standard, name))
  return index < 0 ? STANDARD_RAB_ITEMS.length : index
}

// The standard spelling of a pos name, or the trimmed name when it is not one of the four.
export function jenisBelanja(name) {
  const index = standardRabIndex(name)
  return index < STANDARD_RAB_ITEMS.length ? STANDARD_RAB_ITEMS[index] : String(name ?? '').trim()
}

// The four standard pos for a new proposal.
export function defaultRabItems() {
  return STANDARD_RAB_ITEMS.map((name, index) => ({ id: index + 1, name, amount: '' }))
}

export const isAllJenis = name => sameName(name, ALL_JENIS_BELANJA)

// Names offered for one RAB row: the standard pos and Semua Jenis Belanja not used by another row, plus the row's own name.
export function rabNameOptions(items, current) {
  const taken = new Set(items.map(item => String(item.name ?? '').trim().toLowerCase()))
  const options = [...STANDARD_RAB_ITEMS, ALL_JENIS_BELANJA].filter(name => sameName(name, current) || !taken.has(name.toLowerCase()))
  const own = String(current ?? '').trim()
  return own && !options.some(name => sameName(name, own)) ? [...options, own] : options
}

// Name for a new RAB row: the next unused standard pos, then Semua Jenis Belanja; null when all are used.
export const nextStandardRabName = items => [...STANDARD_RAB_ITEMS, ALL_JENIS_BELANJA].find(name => !items.some(item => sameName(item.name, name))) ?? null

// A standard jenis belanja, or null for any other name.
export const standardJenis = name => {
  const index = standardRabIndex(name)
  return index < STANDARD_RAB_ITEMS.length ? STANDARD_RAB_ITEMS[index] : null
}

// The proposal pos a transaction of this jenis belanja is booked on: the pos with the same name, else the
// Semua Jenis Belanja pos, else the only pos when the RAB is not itemized. Null means the user picks the pos.
export function budgetItemForJenis(items, jenis) {
  if (!jenis) return null
  return items.find(item => sameName(item.name, jenis)) ?? items.find(item => isAllJenis(item.name)) ?? (items.length === 1 ? items[0] : null)
}
