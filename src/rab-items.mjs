// Jenis belanja baku. Every proposal's RAB uses these pos names; a transaction's pos says which jenis
// belanja it is, while the money still comes from the researcher's pagu.
export const STANDARD_RAB_ITEMS = ['Belanja Bahan Riset', 'Belanja Jasa Lainnya', 'Jasa Profesi', 'Perjalanan Dinas Biasa/ Dalam Kota']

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

// Names offered for one RAB row: the standard pos not used by another row, plus the row's own name.
export function rabNameOptions(items, current) {
  const taken = new Set(items.map(item => String(item.name ?? '').trim().toLowerCase()))
  const options = STANDARD_RAB_ITEMS.filter(name => sameName(name, current) || !taken.has(name.toLowerCase()))
  const own = String(current ?? '').trim()
  return own && !options.some(name => sameName(name, own)) ? [...options, own] : options
}

export const nextStandardRabName = items => STANDARD_RAB_ITEMS.find(name => !items.some(item => sameName(item.name, name))) ?? null

// A standard jenis belanja, or null for any other name.
export const standardJenis = name => {
  const index = standardRabIndex(name)
  return index < STANDARD_RAB_ITEMS.length ? STANDARD_RAB_ITEMS[index] : null
}

// The proposal pos a transaction of this jenis belanja is booked on: the pos with the same name, or the
// only pos when the proposal's RAB is not itemized per jenis. Null means the user has to pick the pos.
export function budgetItemForJenis(items, jenis) {
  if (!jenis) return null
  return items.find(item => sameName(item.name, jenis)) ?? (items.length === 1 ? items[0] : null)
}
