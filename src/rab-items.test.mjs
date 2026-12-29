import assert from 'node:assert/strict'
import test from 'node:test'
import { ALL_JENIS_BELANJA, STANDARD_RAB_ITEMS, budgetItemForJenis, isAllJenis, defaultRabItems, jenisBelanja, nextStandardRabName, rabNameOptions, standardJenis, standardRabIndex } from './rab-items.mjs'

const items = [{ id: 1, name: 'Belanja Bahan Riset' }, { id: 2, name: 'Jasa Profesi' }]

test('standard pos names for new proposals and RAB rows', () => {
  assert.deepEqual(defaultRabItems().map(item => item.name), STANDARD_RAB_ITEMS)
  assert.deepEqual(rabNameOptions(items, 'Jasa Profesi'), ['Belanja Jasa Lainnya', 'Jasa Profesi', 'Perjalanan Dinas Biasa/ Dalam Kota', ALL_JENIS_BELANJA])
  assert.deepEqual(rabNameOptions([{ name: 'Anggaran Proposal' }], 'Anggaran Proposal'), [...STANDARD_RAB_ITEMS, ALL_JENIS_BELANJA, 'Anggaran Proposal'])
  assert.deepEqual(rabNameOptions([{ name: ALL_JENIS_BELANJA }, { name: '' }], ''), STANDARD_RAB_ITEMS)
  assert.deepEqual(rabNameOptions([{ name: ALL_JENIS_BELANJA }], ALL_JENIS_BELANJA), [...STANDARD_RAB_ITEMS, ALL_JENIS_BELANJA])
  assert.equal(nextStandardRabName(items), 'Belanja Jasa Lainnya')
  assert.equal(nextStandardRabName(defaultRabItems()), ALL_JENIS_BELANJA)
  assert.equal(nextStandardRabName([...defaultRabItems(), { name: 'semua jenis belanja' }]), null)
  assert.equal(isAllJenis(' SEMUA JENIS BELANJA '), true)
  assert.equal(standardJenis(ALL_JENIS_BELANJA), null)
})

test('jenisBelanja matches the standard names regardless of case and spaces', () => {
  assert.equal(jenisBelanja(' jasa profesi '), 'Jasa Profesi')
  assert.equal(jenisBelanja('Anggaran Proposal'), 'Anggaran Proposal')
  assert.equal(standardRabIndex('Perjalanan Dinas Biasa/ Dalam Kota'), 3)
  assert.equal(standardRabIndex('Lainnya'), STANDARD_RAB_ITEMS.length)
})

test('budgetItemForJenis books a jenis on the pos with its name, or on the only pos', () => {
  assert.equal(budgetItemForJenis(items, 'Jasa Profesi').id, 2)
  assert.equal(budgetItemForJenis(items, 'Belanja Jasa Lainnya'), null)
  assert.equal(budgetItemForJenis([{ id: 7, name: 'Anggaran Proposal' }], 'Belanja Jasa Lainnya').id, 7)
  assert.equal(budgetItemForJenis(items, ''), null)
  const general = [{ id: 1, name: 'Belanja Bahan Riset' }, { id: 9, name: ALL_JENIS_BELANJA }]
  assert.equal(budgetItemForJenis(general, 'Belanja Bahan Riset').id, 1)
  assert.equal(budgetItemForJenis(general, 'Jasa Profesi').id, 9)
  assert.equal(budgetItemForJenis([{ id: 9, name: ALL_JENIS_BELANJA }], 'Perjalanan Dinas Biasa/ Dalam Kota').id, 9)
  assert.equal(standardJenis('JASA PROFESI'), 'Jasa Profesi')
  assert.equal(standardJenis('Anggaran Proposal'), null)
})
