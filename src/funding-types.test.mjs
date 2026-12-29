import test from 'node:test'
import assert from 'node:assert/strict'
import { fundingLabel, fundingOptions, fundingTypeUsage, fundingTypesForYear, missingFundingTypes, normalizeFundingTypeInput } from './funding-types.mjs'

const state = {
  fundingTypes: [
    { id: 1, fiscal_year: 2026, kode: 'BKU', nama: 'BKU' },
    { id: 2, fiscal_year: 2026, kode: 'RIIM', nama: 'Riset dan Inovasi untuk Indonesia Maju' },
    { id: 3, fiscal_year: 2027, kode: 'BKU', nama: 'BKU' },
  ],
  proposals: [{ id: 1, fiscal_year: 2026, funding_source: 'RIIM' }, { id: 2, fiscal_year: 2026, funding_source: 'LAMA' }, { id: 3, fiscal_year: 2027 }],
}

test('lists the funding types of one fiscal year, or BKU and RIIM before the migration', () => {
  assert.deepEqual(fundingTypesForYear(state, '2026').map(type => type.kode), ['BKU', 'RIIM'])
  assert.deepEqual(fundingTypesForYear(state, 2028), [])
  assert.deepEqual(fundingTypesForYear({ fundingTypes: null, proposals: [] }, 2030).map(type => [type.kode, type.fiscal_year]), [['BKU', 2030], ['RIIM', 2030]])
})

test('filter options keep codes still used by proposals of that year', () => {
  assert.deepEqual(fundingOptions(state, 2026).map(option => option.kode), ['BKU', 'RIIM', 'LAMA'])
  assert.deepEqual(fundingOptions(state, 2027).map(option => option.kode), ['BKU'])
  assert.equal(fundingLabel({ kode: 'RIIM', nama: 'Riset dan Inovasi untuk Indonesia Maju' }), 'RIIM · Riset dan Inovasi untuk Indonesia Maju')
  assert.equal(fundingLabel({ kode: 'BKU', nama: 'BKU' }), 'BKU')
})

test('counts proposals per type and finds types to copy from the previous year', () => {
  assert.equal(fundingTypeUsage(state, state.fundingTypes[1]), 1)
  assert.equal(fundingTypeUsage(state, state.fundingTypes[2]), 1)
  assert.deepEqual(missingFundingTypes(state, 2026, 2027).map(type => type.kode), ['RIIM'])
  assert.deepEqual(missingFundingTypes(state, 2027, 2026), [])
})

test('validates a funding type', () => {
  assert.deepEqual(normalizeFundingTypeInput({ fiscal_year: '2027', kode: ' hibah-1 ', nama: '  Hibah   Mitra ' }), { fiscal_year: 2027, kode: 'HIBAH-1', nama: 'Hibah Mitra' })
  assert.equal(normalizeFundingTypeInput({ fiscal_year: 2027, kode: 'LPDP' }).nama, 'LPDP')
  for (const kode of ['', '-A', 'A B', 'X'.repeat(21), 'Ä']) assert.throws(() => normalizeFundingTypeInput({ fiscal_year: 2027, kode }), /Kode jenis anggaran/)
  assert.throws(() => normalizeFundingTypeInput({ fiscal_year: 1999, kode: 'A' }), /antara 2000 dan 2100/)
  assert.throws(() => normalizeFundingTypeInput({ fiscal_year: 2027, kode: 'A', nama: 'x'.repeat(121) }), /120 karakter/)
})
