import assert from 'node:assert/strict'
import test from 'node:test'
import { filterResearchers, normalizeKode, researcherCenterOptions, researcherOptionLabels, researcherWithKode, researchersInCenter } from './researcher-filter.mjs'

const centers = [{ id: 5, name: 'Pusat Riset Teknologi Roket' }, { id: 6, name: 'Pusat Riset Antariksa' }, { id: 7, name: 'Pusat Kosong' }]
const researchers = [
  { id: 1, name: 'Dony', pusat_riset_id: 5 },
  { id: 2, name: 'Kirana', pusat_riset_id: 6 },
  { id: 3, name: 'Damar', pusat_riset_id: 5 },
  { id: 4, name: 'Sari', pusat_riset_id: null },
]

test('researcherCenterOptions lists centers that have researchers, sorted, with counts', () => {
  assert.deepEqual(researcherCenterOptions(researchers, centers), [
    { key: '6', name: 'Pusat Riset Antariksa', count: 1 },
    { key: '5', name: 'Pusat Riset Teknologi Roket', count: 2 },
    { key: 'none', name: 'Tanpa pusat riset', count: 1 },
  ])
  assert.deepEqual(researcherCenterOptions([], centers), [])
})

test('researchersInCenter keeps only researchers of the chosen center', () => {
  assert.deepEqual(researchersInCenter(researchers, '5').map(row => row.id), [1, 3])
  assert.deepEqual(researchersInCenter(researchers, 'none').map(row => row.id), [4])
  assert.deepEqual(researchersInCenter(researchers, '').map(row => row.id), [1, 2, 3, 4])
})

test('filterResearchers narrows by center and then by one researcher', () => {
  assert.deepEqual(filterResearchers(researchers, { centerId: '5', researcherId: '3' }).map(row => row.id), [3])
  assert.deepEqual(filterResearchers(researchers, { centerId: '5', researcherId: '2' }).map(row => row.id), [])
  assert.deepEqual(filterResearchers(researchers, { researcherId: '2' }).map(row => row.id), [2])
  assert.deepEqual(filterResearchers(researchers).map(row => row.id), [1, 2, 3, 4])
})

test('researcher dropdown labels show the center and add the id only for duplicates', () => {
  const centers = [{ id: 5, name: 'Pusat Satelit' }, { id: 6, name: 'Pusat Pesawat' }]
  const labels = researcherOptionLabels([
    { id: 1, name: 'Shinta', pusat_riset_id: 5 }, { id: 2, name: 'shinta ', pusat_riset_id: 5 },
    { id: 3, name: 'Shinta', pusat_riset_id: 6 }, { id: 4, name: 'Kirbi', pusat_riset_id: null }, { id: 7, name: 'Ayu', pusat_riset_id: 9 },
  ], centers)
  assert.deepEqual([...labels], [
    [1, 'Shinta — Pusat Satelit (#1)'], [2, 'shinta — Pusat Satelit (#2)'], [3, 'Shinta — Pusat Pesawat'],
    [4, 'Kirbi — Tanpa pusat riset'], [7, 'Ayu — Pusat riset #9'],
  ])
})

test('researcher codes are shown with the name and validated', () => {
  assert.equal(researcherWithKode({ name: ' Kirbi ', kode: 'CFC.2.1' }), 'Kirbi (CFC.2.1)')
  assert.equal(researcherWithKode({ name: 'Kirbi', kode: null }), 'Kirbi')
  assert.equal(researcherOptionLabels([{ id: 1, name: 'Kirbi', kode: 'CFC.2.1', pusat_riset_id: 2 }], [{ id: 2, name: 'Pusat Roket' }]).get(1), 'Kirbi (CFC.2.1) — Pusat Roket')
  assert.equal(normalizeKode(' orpa.3 ', 'Kode periset', 40), 'ORPA.3')
  assert.equal(normalizeKode('  ', 'Kode periset', 40), null)
  for (const value of ['CFC 2', '.CFC', 'CFC/2', 'X'.repeat(41)]) assert.throws(() => normalizeKode(value, 'Kode periset', 40), /Kode periset hanya boleh/)
})
