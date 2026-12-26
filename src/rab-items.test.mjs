import assert from 'node:assert/strict'
import test from 'node:test'
import { STANDARD_RAB_ITEMS, budgetItemForJenis, defaultRabItems, jenisBelanja, nextStandardRabName, rabNameOptions, standardJenis, standardRabIndex } from './rab-items.mjs'

const items = [{ id: 1, name: 'Belanja Bahan Riset' }, { id: 2, name: 'Jasa Profesi' }]

test('standard pos names for new proposals and RAB rows', () => {
  assert.deepEqual(defaultRabItems().map(item => item.name), STANDARD_RAB_ITEMS)
  assert.deepEqual(rabNameOptions(items, 'Jasa Profesi'), ['Belanja Jasa Lainnya', 'Jasa Profesi', 'Perjalanan Dinas Biasa/ Dalam Kota'])
  assert.deepEqual(rabNameOptions([{ name: 'Anggaran Proposal' }], 'Anggaran Proposal'), [...STANDARD_RAB_ITEMS, 'Anggaran Proposal'])
  assert.equal(nextStandardRabName(items), 'Belanja Jasa Lainnya')
  assert.equal(nextStandardRabName(defaultRabItems()), null)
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
  assert.equal(standardJenis('JASA PROFESI'), 'Jasa Profesi')
  assert.equal(standardJenis('Anggaran Proposal'), null)
})
