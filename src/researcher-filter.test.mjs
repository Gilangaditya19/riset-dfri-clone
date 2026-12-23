import assert from 'node:assert/strict'
import test from 'node:test'
import { filterResearchers, researcherCenterOptions, researchersInCenter } from './researcher-filter.mjs'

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
