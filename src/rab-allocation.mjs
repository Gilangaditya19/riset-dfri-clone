import { isDebit } from './transaction-ledger.mjs'

// Jenis belanja baku. Every proposal's RAB uses these pos names, and each researcher's pagu is divided over
// the pos of their proposal (researchers.budget_allocations: [{ budget_item_id, amount }]).
export const STANDARD_RAB_ITEMS = ['Belanja Bahan Riset', 'Belanja Jasa Lainnya', 'Jasa Profesi', 'Perjalanan Dinas Biasa/ Dalam Kota']

const committedStatuses = ['APPROVED', 'PENDING']
const amountOf = value => Number(value) || 0
const sameName = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()

export function standardRabIndex(name) {
  const index = STANDARD_RAB_ITEMS.findIndex(standard => sameName(standard, name))
  return index < 0 ? STANDARD_RAB_ITEMS.length : index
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

export const hasAllocations = researcher => Array.isArray(researcher?.budget_allocations) && researcher.budget_allocations.length > 0

export function allocationOf(researcher, itemId) {
  const entry = (researcher?.budget_allocations ?? []).find(row => Number(row.budget_item_id) === Number(itemId))
  return entry ? amountOf(entry.amount) : 0
}

const committedOn = (transactions, predicate) => transactions
  .filter(t => !isDebit(t) && committedStatuses.includes(t.status) && predicate(t))
  .reduce((sum, t) => sum + amountOf(t.amount), 0)

// What a researcher already uses on one pos (pending + approved Kredit).
export const researcherItemCommitted = (researcher, itemId, transactions, editingId) =>
  committedOn(transactions, t => t.researcher_id === researcher.id && Number(t.budget_item_id) === Number(itemId) && t.id !== editingId)

// Remaining allocation of a researcher on one pos, or null when the pagu is not divided yet.
export function researcherItemRemaining(researcher, itemId, transactions, editingId) {
  if (!hasAllocations(researcher)) return null
  return allocationOf(researcher, itemId) - researcherItemCommitted(researcher, itemId, transactions, editingId)
}

// How much of a pos the other researchers of the proposal have not taken yet.
export function itemAllocationAllowance(item, researchers, editingId) {
  return amountOf(item.amount) - researchers
    .filter(researcher => researcher.proposal_id === item.proposal_id && researcher.id !== editingId)
    .reduce((sum, researcher) => sum + allocationOf(researcher, item.id), 0)
}

// Form values ({ [itemId]: amount }) to the stored array; zero pos are left out.
export function normalizeAllocations(values, items) {
  const allocations = []
  for (const item of items) {
    const raw = String(values?.[item.id] ?? '').trim()
    if (!raw) continue
    const amount = Number(raw)
    if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Alokasi ' + item.name + ' harus berupa rupiah bulat.')
    if (amount > 0) allocations.push({ budget_item_id: Number(item.id), amount })
  }
  return allocations
}

export const allocationTotal = allocations => allocations.reduce((sum, row) => sum + amountOf(row.amount), 0)

// Checks a researcher's division before saving; returns the stored array.
export function validateAllocations({ values, items, researchers, transactions, researcher }) {
  const allocations = normalizeAllocations(values, items)
  if (!allocations.length) throw new Error('Bagi pagu periset ke minimal satu pos RAB.')
  for (const item of items) {
    const amount = allocationOf({ budget_allocations: allocations }, item.id)
    const allowance = itemAllocationAllowance(item, researchers, researcher?.id)
    if (amount > allowance) throw new Error('Alokasi ' + item.name + ' melebihi sisa pos di proposal.')
    if (researcher) {
      const used = researcherItemCommitted(researcher, item.id, transactions)
      if (amount < used) throw new Error('Alokasi ' + item.name + ' tidak boleh lebih kecil dari yang sudah dipakai periset ini.')
    }
  }
  return allocations
}
