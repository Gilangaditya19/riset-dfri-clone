import assert from 'node:assert/strict'
import test from 'node:test'
import {
  documentChecklist, estimateAsRealization, filterSppdRekapGroups, isRealizationLocked, jakartaToday, normalizeRealizationInput,
  realizationDifference, realizationForm, realizationTotal, sppdRekapGroups, sppdRekapSummary, submitBlockers, suggestedBudgetItem, tripStarted,
} from './sppd-rekap.mjs'

const request = {
  id: 7, researcher_id: 2, proposal_id: 3, status: 'APPROVED', destination: 'Bandung', purpose: 'Uji roket',
  travelers: [{ name: 'Dony' }, { name: 'Kirana' }], departure_date: '2026-12-01', return_date: '2026-12-03',
  daily_allowance_rate: 500000, transport_cost: 1200000, lodging_rate: 400000,
}
const proposal = { id: 3, budget_items: [{ id: 1, name: 'Bahan Penelitian' }, { id: 2, name: 'Belanja Perjalanan Dinas' }] }
const values = { daily_allowance: '3.000.000', transport_cost: '1200000', lodging_cost: '', other_cost: '', other_description: '', budget_item_id: '2', realization_date: '2026-12-03', note: '' }

test('jakartaToday uses the Asia/Jakarta calendar day', () => {
  assert.equal(jakartaToday(new Date('2026-12-22T17:30:00Z')), '2026-12-23')
  assert.equal(jakartaToday(new Date('2026-12-22T16:59:00Z')), '2026-12-22')
})

test('tripStarted compares the departure date with today', () => {
  assert.equal(tripStarted(request, '2026-12-01'), true)
  assert.equal(tripStarted(request, '2026-11-30'), false)
  assert.equal(tripStarted(null, '2026-12-01'), false)
})

test('isRealizationLocked only for pending or approved realizations', () => {
  assert.equal(isRealizationLocked(null), false)
  assert.equal(isRealizationLocked({ status: 'DRAFT' }), false)
  assert.equal(isRealizationLocked({ status: 'REJECTED' }), false)
  assert.equal(isRealizationLocked({ status: 'PENDING' }), true)
  assert.equal(isRealizationLocked({ status: 'APPROVED' }), true)
})

test('realizationTotal sums the cost fields and ignores invalid input', () => {
  assert.equal(realizationTotal(values), 4200000)
  assert.equal(realizationTotal({ ...values, other_cost: '50.000' }), 4250000)
  assert.equal(realizationTotal({ daily_allowance: 'abc', transport_cost: '-5' }), 0)
})

test('suggestedBudgetItem prefers a travel RAB line', () => {
  assert.equal(suggestedBudgetItem(proposal).id, 2)
  assert.equal(suggestedBudgetItem({ budget_items: [{ id: 9, name: 'Operasional' }] }).id, 9)
  assert.equal(suggestedBudgetItem({ budget_items: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }] }), null)
  assert.equal(suggestedBudgetItem({ budget_items: [{ id: 1, name: 'Belanja Bahan Riset' }, { id: 5, name: 'Semua Jenis Belanja' }] }).id, 5)
})

test('realizationForm starts empty with the travel RAB line and the return date', () => {
  assert.deepEqual(realizationForm(null, request, proposal, '2026-12-23'), {
    daily_allowance: '', transport_cost: '', lodging_cost: '', other_cost: '', other_description: '', budget_item_id: '2', realization_date: '2026-12-03', note: '',
  })
  assert.equal(realizationForm(null, { ...request, return_date: '2027-01-05' }, proposal, '2026-12-23').realization_date, '2026-12-23')
  assert.deepEqual(realizationForm({ daily_allowance: 100, transport_cost: 0, lodging_cost: 5, other_cost: 0, other_description: null, budget_item_id: 1, realization_date: '2026-12-04', note: 'x' }, request, proposal, '2026-12-23'), {
    daily_allowance: '100', transport_cost: '0', lodging_cost: '5', other_cost: '', other_description: '', budget_item_id: '1', realization_date: '2026-12-04', note: 'x',
  })
})

test('estimateAsRealization copies the approved estimate', () => {
  const form = estimateAsRealization(request, realizationForm(null, request, proposal, '2026-12-23'))
  assert.deepEqual([form.daily_allowance, form.transport_cost, form.lodging_cost], ['3000000', '1200000', '1600000'])
})

test('normalizeRealizationInput parses rupiah and validates the fields', () => {
  assert.deepEqual(normalizeRealizationInput(values), {
    daily_allowance: '3000000', transport_cost: '1200000', lodging_cost: '0', other_cost: '0', other_description: '', note: '', budget_item_id: '2', realization_date: '2026-12-03',
  })
  assert.throws(() => normalizeRealizationInput({ ...values, transport_cost: '-1' }), /Transport harus/)
  assert.throws(() => normalizeRealizationInput({ ...values, other_cost: '1000' }), /keterangan/)
  assert.throws(() => normalizeRealizationInput({ ...values, realization_date: '03-12-2026' }), /Tanggal realisasi/)
  assert.throws(() => normalizeRealizationInput({ ...values, budget_item_id: 'x' }), /pos anggaran/)
})

test('submitBlockers lists what is still missing', () => {
  const kwitansi = [{ document_type: 'KWITANSI' }]
  assert.deepEqual(submitBlockers({ request, values, documents: kwitansi, today: '2026-12-23' }), [])
  assert.deepEqual(submitBlockers({ request, values, documents: [], today: '2026-12-23' }), ['Unggah kwitansi.'])
  assert.deepEqual(submitBlockers({ request: { ...request, departure_date: '2027-01-01' }, values: { ...values, daily_allowance: '', transport_cost: '', budget_item_id: '', realization_date: '2027-01-02' }, documents: kwitansi, today: '2026-12-23' }),
    ['Perjalanan belum dimulai.', 'Isi nominal realisasi.', 'Pilih pos anggaran (RAB).', 'Tanggal realisasi tidak boleh melewati hari ini.'])
})

test('documentChecklist counts documents per type', () => {
  const checklist = documentChecklist([{ document_type: 'KWITANSI' }, { document_type: 'KWITANSI' }, { document_type: 'TIKET' }])
  assert.deepEqual(checklist.find(row => row.type === 'KWITANSI'), { type: 'KWITANSI', label: 'Kwitansi', required: true, count: 2 })
  assert.equal(checklist.find(row => row.type === 'LAPORAN').count, 0)
})

test('sppdRekapGroups lists approved SPPDs of the researcher with their realization', () => {
  const requests = [request, { ...request, id: 8, status: 'PENDING' }, { ...request, id: 9, status: 'REJECTED' }, { ...request, id: 10, researcher_id: 5 }, { ...request, id: 11 }]
  const realizations = [{ sppd_request_id: 7, status: 'APPROVED', total: 4000000 }, { sppd_request_id: 9, status: 'DRAFT', total: 0 }]
  const documents = [{ sppd_request_id: 7 }, { sppd_request_id: 7 }, { sppd_request_id: 11 }]
  const groups = sppdRekapGroups(requests, realizations, documents, '2')
  assert.deepEqual(groups.map(group => [group.request.id, group.status, group.documentCount]), [[11, 'NONE', 1], [9, 'DRAFT', 0], [7, 'APPROVED', 2]])
  assert.deepEqual(sppdRekapGroups(requests, realizations, documents, '').map(group => group.request.id), [11, 10, 9, 7])
  assert.equal(groups[2].estimate, 5800000)
  const summary = sppdRekapSummary(groups)
  assert.deepEqual(summary, { count: 3, none: 2, pending: 0, pendingTotal: 0, approved: 1, approvedTotal: 4000000, rejected: 0 })
  assert.deepEqual(filterSppdRekapGroups(groups, { status: 'APPROVED' }).map(group => group.request.id), [7])
  assert.deepEqual(filterSppdRekapGroups(groups, { query: 'kirana' }).length, 3)
  assert.deepEqual(filterSppdRekapGroups(groups, { query: 'sppd #9' }).map(group => group.request.id), [9])
})

test('realizationDifference compares the realization with the estimate', () => {
  assert.equal(realizationDifference(request, { total: 6000000 }), 200000)
  assert.equal(realizationDifference(request, null), -5800000)
})
