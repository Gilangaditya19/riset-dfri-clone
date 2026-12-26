import assert from 'node:assert/strict'
import test from 'node:test'
import { STANDARD_RAB_ITEMS, defaultRabItems, itemAllocationAllowance, nextStandardRabName, rabNameOptions, researcherItemRemaining, validateAllocations } from './rab-allocation.mjs'

const items = [{ id: 1, proposal_id: 10, name: 'Belanja Bahan Riset', amount: '700' }, { id: 2, proposal_id: 10, name: 'Jasa Profesi', amount: '300' }]
const researchers = [
  { id: 1, proposal_id: 10, pagu: 600, budget_allocations: [{ budget_item_id: 1, amount: 400 }, { budget_item_id: 2, amount: 200 }] },
  { id: 2, proposal_id: 10, pagu: 100, budget_allocations: [] },
]
const transactions = [
  { id: 1, researcher_id: 1, proposal_id: 10, budget_item_id: 1, amount: '150', status: 'APPROVED', transaction_kind: 'KREDIT' },
  { id: 2, researcher_id: 1, proposal_id: 10, budget_item_id: 1, amount: '50', status: 'PENDING', transaction_kind: 'KREDIT' },
  { id: 3, researcher_id: 1, proposal_id: 10, budget_item_id: 1, amount: '999', status: 'REJECTED', transaction_kind: 'KREDIT' },
]

test('standard pos names for new proposals and RAB rows', () => {
  assert.deepEqual(defaultRabItems().map(item => item.name), STANDARD_RAB_ITEMS)
  assert.deepEqual(rabNameOptions(items, 'Jasa Profesi'), ['Belanja Jasa Lainnya', 'Jasa Profesi', 'Perjalanan Dinas Biasa/ Dalam Kota'])
  assert.deepEqual(rabNameOptions([{ name: 'Anggaran Proposal' }], 'Anggaran Proposal'), [...STANDARD_RAB_ITEMS, 'Anggaran Proposal'])
  assert.equal(nextStandardRabName(items), 'Belanja Jasa Lainnya')
  assert.equal(nextStandardRabName(defaultRabItems()), null)
})

test('remaining allocation per researcher and per proposal pos', () => {
  assert.equal(researcherItemRemaining(researchers[0], 1, transactions), 200)
  assert.equal(researcherItemRemaining(researchers[0], 1, transactions, 2), 250)
  assert.equal(researcherItemRemaining(researchers[1], 1, transactions), null)
  assert.equal(itemAllocationAllowance(items[0], researchers), 300)
  assert.equal(itemAllocationAllowance(items[0], researchers, 1), 700)
})

test('validateAllocations checks the pos ceiling and what is already used', () => {
  const base = { items, researchers, transactions }
  assert.deepEqual(validateAllocations({ ...base, values: { 1: '500', 2: '0' }, researcher: researchers[0] }), [{ budget_item_id: 1, amount: 500 }])
  assert.throws(() => validateAllocations({ ...base, values: {}, researcher: researchers[0] }), /minimal satu pos/)
  assert.throws(() => validateAllocations({ ...base, values: { 1: '701' }, researcher: researchers[0] }), /melebihi sisa pos/)
  assert.throws(() => validateAllocations({ ...base, values: { 1: '400' } }), /melebihi sisa pos/)
  assert.throws(() => validateAllocations({ ...base, values: { 1: '150', 2: '10' }, researcher: researchers[0] }), /tidak boleh lebih kecil/)
})
