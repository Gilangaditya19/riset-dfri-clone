import assert from 'node:assert/strict'
import test from 'node:test'
import { exactResearcherMatch, filterSppdRequests, normalizeSppdInput, sppdCosts, sppdDuration, travelerSuggestions } from './sppd.mjs'

const input = {
  travelers: [{ name: ' Dony Hidayat ', nip: '1980 0101 2005 011001' }, { name: 'Kirana', nip: '' }, { name: '', nip: '' }],
  destination: ' Surabaya ', purpose: '', departure_date: '2027-02-10', return_date: '2027-02-12',
  transport_type: 'PESAWAT', transport_detail: ' GA-404 ', departure_time: '07:30', return_time: '',
  lodging: 'Hotel Majapahit', daily_allowance_rate: '410.000', transport_cost: '4500000', lodging_rate: '',
}

test('sppdDuration counts days inclusively and nights in between', () => {
  assert.deepEqual(sppdDuration('2027-02-10', '2027-02-12'), { days: 3, nights: 2 })
  assert.deepEqual(sppdDuration('2027-02-10', '2027-02-10'), { days: 1, nights: 0 })
  assert.deepEqual(sppdDuration('2027-02-28', '2027-03-01'), { days: 2, nights: 1 })
  assert.deepEqual(sppdDuration('2027-02-12', '2027-02-10'), { days: 0, nights: 0 })
  assert.deepEqual(sppdDuration('', '2027-02-10'), { days: 0, nights: 0 })
})

test('normalizeSppdInput trims, drops empty traveler rows and parses rupiah', () => {
  assert.deepEqual(normalizeSppdInput(input), {
    travelers: [{ name: 'Dony Hidayat', nip: '198001012005011001' }, { name: 'Kirana', nip: null }],
    destination: 'Surabaya', purpose: null, departure_date: '2027-02-10', return_date: '2027-02-12',
    transport_type: 'PESAWAT', transport_detail: 'GA-404', departure_time: '07:30', return_time: null,
    lodging: 'Hotel Majapahit', daily_allowance_rate: 410000, transport_cost: 4500000, lodging_rate: 0,
  })
})

test('normalizeSppdInput rejects missing or invalid fields with a clear message', () => {
  assert.throws(() => normalizeSppdInput({ ...input, travelers: [{ name: '', nip: '' }] }), /minimal satu nama/)
  assert.throws(() => normalizeSppdInput({ ...input, travelers: [{ name: '', nip: '12345678' }] }), /peserta ke-1/)
  assert.throws(() => normalizeSppdInput({ ...input, travelers: [{ name: 'A', nip: '12' }] }), /NIP peserta ke-1/)
  assert.throws(() => normalizeSppdInput({ ...input, destination: ' ' }), /lokasi tujuan/)
  assert.throws(() => normalizeSppdInput({ ...input, return_date: '2027-02-09' }), /sebelum tanggal berangkat/)
  assert.throws(() => normalizeSppdInput({ ...input, departure_date: '' }), /tanggal berangkat/)
  assert.throws(() => normalizeSppdInput({ ...input, transport_type: 'KAPAL' }), /jenis transportasi/)
  assert.throws(() => normalizeSppdInput({ ...input, transport_detail: '' }), /maskapai dan nomor penerbangan/)
  assert.throws(() => normalizeSppdInput({ ...input, departure_time: '25:00' }), /Jam/)
  assert.throws(() => normalizeSppdInput({ ...input, transport_cost: '-5' }), /Biaya transport/)
  assert.throws(() => normalizeSppdInput({ ...input, daily_allowance_rate: '1,5' }), /Uang harian/)
})

test('sppdCosts multiplies daily allowance by people × days and lodging by people × nights', () => {
  const costs = sppdCosts({ ...normalizeSppdInput(input), lodging_rate: 750000 })
  assert.deepEqual(costs, { travelers: 2, days: 3, nights: 2, daily: 2460000, lodging: 3000000, transport: 4500000, total: 9960000 })
  assert.equal(sppdCosts({ travelers: [], departure_date: '', return_date: '' }).total, 0)
})

const people = [
  { id: 1, name: 'Dr. Dony Hidayat', nip: '198001012005011001', proposal_id: 3 },
  { id: 2, name: 'Kirana Putri', nip: null, proposal_id: 3 },
  { id: 3, name: 'Dodi Saputra', nip: '199002022015021002', proposal_id: 4 },
  { id: 4, name: 'Andi Doni', nip: null, proposal_id: 4 },
  { id: 5, name: 'Rékha', nip: null, proposal_id: 5 },
]

test('travelerSuggestions searches every researcher, team first, then names starting with the query', () => {
  const names = (query, options) => travelerSuggestions(people, query, options).map(row => row.researcher.name)
  assert.deepEqual(names('do'), ['Dodi Saputra', 'Andi Doni', 'Dr. Dony Hidayat'])
  assert.deepEqual(names('do', { proposalId: 3 }), ['Dr. Dony Hidayat', 'Dodi Saputra', 'Andi Doni'])
  assert.deepEqual(names('19900202'), ['Dodi Saputra'])
  assert.deepEqual(names('rekha'), ['Rékha'])
  assert.deepEqual(names('', { proposalId: 3 }), ['Dr. Dony Hidayat', 'Kirana Putri'])
  assert.deepEqual(names(''), [])
  assert.deepEqual(names('do', { exclude: ['dodi saputra '] }), ['Andi Doni', 'Dr. Dony Hidayat'])
  assert.equal(travelerSuggestions(people, 'a', { limit: 2 }).length, 2)
  assert.equal(travelerSuggestions(people, 'kirana', { proposalId: 3 })[0].team, true)
})

test('exactResearcherMatch finds one researcher by full name, ignoring case and accents', () => {
  assert.equal(exactResearcherMatch(people, ' kirana putri ').id, 2)
  assert.equal(exactResearcherMatch(people, 'REKHA').id, 5)
  assert.equal(exactResearcherMatch(people, 'Kirana'), null)
  assert.equal(exactResearcherMatch([...people, { id: 9, name: 'Kirana Putri' }], 'Kirana Putri'), null)
  assert.equal(exactResearcherMatch(people, ''), null)
})

test('filterSppdRequests filters by status and searches travelers, destination and proposal', () => {
  const rows = [
    { request: { id: 1, status: 'PENDING', destination: 'Surabaya', travelers: [{ name: 'Kirana' }] }, researcher: { name: 'Dony' }, proposal: { title: 'Drone' } },
    { request: { id: 2, status: 'APPROVED', destination: 'Bandung', travelers: [{ name: 'Damar' }] }, researcher: { name: 'Damar' }, proposal: { title: 'Energi' } },
  ]
  const ids = filter => filterSppdRequests(rows, filter).map(row => row.request.id)
  assert.deepEqual(ids({ status: 'APPROVED' }), [2])
  assert.deepEqual(ids({ query: 'kirana' }), [1])
  assert.deepEqual(ids({ query: 'bandung' }), [2])
  assert.deepEqual(ids({ query: 'sppd #1' }), [1])
  assert.deepEqual(ids({}), [1, 2])
})
