import assert from 'node:assert/strict'
import test from 'node:test'
import { linkedResearcherFields, sortedTimProgramPeople, timProgramPersonLabel, timProgramStatus, timProgramSummaryLines } from './tim-program.mjs'

const ahmad = { id: 'a', full_name: 'Ahmad', nip: '111111111', unit_kerja: 'Pusat Riset Teknologi Satelit', pusat_riset_id: 5, synced_at: '2026-12-28T01:00:00Z' }
const budi = { id: 'b', full_name: 'Budi', nip: null, unit_kerja: null, pusat_riset_id: null, synced_at: '2026-12-28T02:00:00Z' }

test('people are labelled with unit kerja and NIP and sorted by name', () => {
  assert.equal(timProgramPersonLabel(ahmad), 'Ahmad — Pusat Riset Teknologi Satelit · NIP 111111111')
  assert.equal(timProgramPersonLabel(budi), 'Budi — Tanpa unit kerja · tanpa NIP')
  assert.deepEqual(sortedTimProgramPeople([budi, ahmad]).map(person => person.id), ['a', 'b'])
})

test('a linked researcher takes the center only when the proposal funds it', () => {
  assert.deepEqual(linkedResearcherFields(ahmad, { pusat_riset_ids: [5, 6] }), { nip: '111111111', pusat_riset_id: 5 })
  assert.deepEqual(linkedResearcherFields(ahmad, { pusat_riset_ids: [6] }), { nip: '111111111', pusat_riset_id: null })
  assert.deepEqual(linkedResearcherFields(ahmad, { pusat_riset_ids: [] }), { nip: '111111111', pusat_riset_id: 5 })
  assert.deepEqual(linkedResearcherFields(budi, undefined), { nip: null, pusat_riset_id: null })
  assert.deepEqual(linkedResearcherFields(undefined, undefined), { nip: null, pusat_riset_id: null })
})

test('status counts links and takes the latest sync time', () => {
  const status = timProgramStatus([ahmad, budi], [{ tim_program_id: 'a' }, { tim_program_id: null }, { tim_program_id: 'a' }])
  assert.equal(status.people, 2)
  assert.equal(status.linked, 2)
  assert.equal(status.lastSync.toISOString(), '2026-12-28T02:00:00.000Z')
  assert.equal(timProgramStatus([], []).lastSync, null)
})

test('the sync summary reads as short sentences', () => {
  assert.deepEqual(timProgramSummaryLines({ people: 56, new_links: 40, linked: 42, unlinked: 3, without_nip: 10, unmatched_centers: ['Pusat Riset Fotonika'], center_mismatches: 1 }), [
    '56 periset dibaca dari Tim Program; 40 periset DFRI baru tertaut lewat NIP (42 tertaut, 3 belum).',
    '10 periset Tim Program tanpa NIP: tautkan manual di form periset bila perlu.',
    'Unit kerja tanpa pusat riset yang sama namanya di DFRI: Pusat Riset Fotonika.',
    '1 periset tertaut berada di pusat riset lain dari Tim Program karena proposalnya tidak mendanai pusat tersebut.',
  ])
  assert.equal(timProgramSummaryLines({ people: 1, new_links: 0, linked: 0, unlinked: 0, without_nip: 0, unmatched_centers: [], center_mismatches: 0 }).length, 1)
})
