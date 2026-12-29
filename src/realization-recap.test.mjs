import assert from 'node:assert/strict'
import test from 'node:test'
import { cashFlow, crossCheck, realizationRecap, recapPercent, recapScope, recapYearOptions } from './realization-recap.mjs'

const centers = [{ id: 1, name: 'PR Roket' }, { id: 2, name: 'PR Satelit' }]
const proposals = [
  { id: 10, title: 'Roket A', researcher_name: 'Dony', total_fund: '1000', fiscal_year: 2026, funding_source: 'BKU', program_project_id: 'CFC.1.2' },
  { id: 11, title: 'Satelit B', researcher_name: 'Kirana', total_fund: '500', fiscal_year: 2026, funding_source: 'RIIM', contract_number: 'K/01' },
  { id: 12, title: 'Lama', researcher_name: 'X', total_fund: '900', fiscal_year: 2025 },
]
const researchers = [
  { id: 1, name: 'Dony', proposal_id: 10, pusat_riset_id: 1, pagu: '600' },
  { id: 2, name: 'Ayu', proposal_id: 10, pusat_riset_id: 2, pagu: '300' },
  { id: 3, name: 'Kirana', proposal_id: 11, pusat_riset_id: 2, pagu: '500' },
  { id: 4, name: 'Lama', proposal_id: 12, pusat_riset_id: 1, pagu: '900' },
]
const tx = (id, proposal_id, researcher_id, amount, date, extra = {}) => ({ id, proposal_id, researcher_id, amount: String(amount), transaction_date: date, status: 'APPROVED', transaction_kind: 'KREDIT', procurement_method: 'SWAKELOLA', ...extra })
const transactions = [
  tx(1, 10, 1, 100, '2026-01-15', { procurement_method: 'E-COM' }),
  tx(2, 10, 2, 50, '2026-03-02', { procurement_method: 'PENYEDIA' }),
  tx(3, 11, 3, 200, '2026-03-20'),
  tx(4, 10, null, 30, '2026-04-01', { procurement_method: null }),
  tx(5, 10, 1, 70, '2027-01-05'),
  tx(6, 10, 1, 40, '2026-05-01', { status: 'PENDING' }),
  tx(7, 10, 1, 999, '2026-05-01', { status: 'REJECTED' }),
  tx(8, 12, 4, 400, '2025-06-01'),
  { id: 9, proposal_id: null, researcher_id: null, amount: '5000', transaction_date: '2026-01-01', status: 'APPROVED', transaction_kind: 'DEBET' },
]
const state = { proposals, researchers, transactions, centers }

test('recapScope keeps proposals of the fiscal year, funding source and center', () => {
  assert.deepEqual(recapScope(state, { fiscalYear: 2026 }).proposals.map(row => row.id), [10, 11])
  assert.deepEqual(recapScope(state, { fiscalYear: 2026, fundingSource: 'RIIM' }).proposals.map(row => row.id), [11])
  const scoped = recapScope(state, { fiscalYear: 2026, centerId: '2' })
  assert.deepEqual(scoped.researchers.map(row => row.id), [2, 3])
  assert.deepEqual(scoped.transactions.map(row => row.id), [2, 3])
})

test('realizationRecap sums approved Kredit by month, method, source, center and proposal', () => {
  const recap = realizationRecap(state, { fiscalYear: 2026 })
  assert.equal(recap.ceiling, 1500)
  assert.equal(recap.realized, 450)
  assert.equal(recap.pending, 40)
  assert.equal(recap.remaining, 1050)
  assert.equal(recap.outsideYear, 70)
  assert.equal(recap.count, 5)
  assert.deepEqual(recap.months.slice(0, 5).map(month => [month.realized, month.cumulative, month.pending]), [[100, 100, 0], [0, 100, 0], [250, 350, 0], [30, 380, 0], [0, 380, 40]])
  assert.deepEqual(recap.methods.map(row => [row.key, row.realized, row.count]), [['E-COM', 100, 1], ['PENYEDIA', 50, 1], ['SWAKELOLA', 270, 2], ['NONE', 30, 1]])
  assert.deepEqual(recap.sources.map(row => [row.key, row.ceiling, row.realized, row.pending, row.remaining]), [['BKU', 1000, 250, 40, 750], ['RIIM', 500, 200, 0, 300]])
  assert.deepEqual(recap.centers.map(row => [row.name, row.ceiling, row.realized, row.remaining]), [
    ['PR Roket', 600, 170, 430], ['PR Satelit', 800, 250, 550], ['Tanpa periset (data lama)', 0, 30, -30], ['Belum dialokasikan ke periset', 100, 0, 100],
  ])
  assert.equal(recap.centers[0].outsideYear, 70)
  assert.deepEqual(recap.centers[1].months.slice(0, 3), [0, 0, 250])
  assert.deepEqual(recap.proposals.map(row => [row.code, row.ceiling, row.realized, row.pending, row.remaining]), [['CFC.1.2', 1000, 250, 40, 750], ['K/01', 500, 200, 0, 300]])
  assert.deepEqual(recap.researchers.map(row => [row.name, row.center, row.proposal, row.ceiling, row.realized, row.count, row.pending, row.remaining]), [
    ['Dony', 'PR Roket', 'CFC.1.2', 600, 170, 2, 40, 430],
    ['Ayu', 'PR Satelit', 'CFC.1.2', 300, 50, 1, 0, 250],
    ['Kirana', 'PR Satelit', 'K/01', 500, 200, 1, 0, 300],
    ['Tanpa periset (data lama)', '—', '—', 0, 30, 1, 0, -30],
  ])
  assert.ok(crossCheck(recap).every(check => check.difference === 0))
})

test('a center filter measures the ceiling by researcher pagu in that center', () => {
  const recap = realizationRecap(state, { fiscalYear: 2026, centerId: '2' })
  assert.equal(recap.ceiling, 800)
  assert.equal(recap.realized, 250)
  assert.deepEqual(recap.centers.map(row => row.name), ['PR Satelit'])
  assert.deepEqual(recap.researchers.map(row => [row.name, row.realized]), [['Ayu', 50], ['Kirana', 200]])
  assert.deepEqual(recap.proposals.map(row => [row.id, row.ceiling, row.realized]), [[10, 300, 50], [11, 500, 200]])
  assert.deepEqual(recap.sources.map(row => [row.key, row.ceiling]), [['BKU', 300], ['RIIM', 500]])
  assert.ok(crossCheck(recap).every(check => check.difference === 0))
})

test('crossCheck reports a table that does not add up', () => {
  const recap = realizationRecap(state, { fiscalYear: 2026 })
  recap.methods[0].realized += 5
  assert.deepEqual(crossCheck(recap).filter(check => check.difference).map(check => [check.label, check.difference]), [['Per metode pengadaan', 5]])
})

test('cashFlow carries the opening balance and nets Debet against Kredit per month', () => {
  const flow = cashFlow(transactions, 2026)
  assert.equal(flow.opening, -400)
  assert.deepEqual(flow.months.slice(0, 4).map(month => [month.debit, month.credit, month.balance]), [[5000, 100, 4500], [0, 0, 4500], [0, 250, 4250], [0, 30, 4220]])
  assert.equal(flow.closing, 4220)
  assert.equal(flow.debit, 5000)
  assert.equal(flow.credit, 380)
})

test('recapYearOptions lists proposal years and the current year, newest first', () => {
  assert.deepEqual(recapYearOptions(state, 2027), [2027, 2026, 2025])
  assert.equal(recapPercent(50, 200), 0.25)
  assert.equal(recapPercent(50, 0), 0)
})

test('realisasi per jenis belanja and per periset × jenis follow the pos RAB of each transaction', () => {
  const items = [{ id: 1, name: 'Belanja Bahan Riset', amount: '700' }, { id: 2, name: ' jasa profesi ', amount: '300' }]
  const rabState = {
    centers,
    proposals: [{ ...proposals[0], budget_items: items }],
    researchers: [
      { id: 1, name: 'Dony', proposal_id: 10, pusat_riset_id: 1, pagu: '600' },
      { id: 2, name: 'Ayu', proposal_id: 10, pusat_riset_id: 2, pagu: '300' },
    ],
    transactions: [
      tx(1, 10, 1, 100, '2026-01-15', { budget_item_id: 1 }),
      tx(2, 10, 1, 50, '2026-02-15', { budget_item_id: 2 }),
      tx(3, 10, 2, 30, '2026-02-20', { budget_item_id: 1 }),
      tx(4, 10, 1, 20, '2026-03-01', { budget_item_id: 2, status: 'PENDING' }),
    ],
  }
  const recap = realizationRecap(rabState, { fiscalYear: 2026 })
  assert.deepEqual(recap.jenis.map(row => [row.name, row.ceiling, row.realized, row.count, row.pending, row.remaining]), [
    ['Belanja Bahan Riset', 700, 130, 2, 0, 570], ['Belanja Jasa Lainnya', 0, 0, 0, 0, null], ['Jasa Profesi', 300, 50, 1, 20, 250], ['Perjalanan Dinas Biasa/ Dalam Kota', 0, 0, 0, 0, null],
  ])
  assert.deepEqual(recap.researcherJenis.map(row => [row.name, row.ceiling, row.remaining, row.lines.filter(line => line.realized || line.pending).map(line => [line.name, line.realized, line.pending])]), [
    ['Dony', 600, 450, [['Belanja Bahan Riset', 100, 0], ['Jasa Profesi', 50, 20]]],
    ['Ayu', 300, 270, [['Belanja Bahan Riset', 30, 0]]],
  ])
  assert.equal(recap.researcherJenis[0].lines.length, 4)
  assert.ok(crossCheck(recap).every(check => check.difference === 0))
  // A jenis chosen on the transaction counts even when the proposal books it on a general pos.
  const general = realizationRecap({ ...rabState, proposals: [{ ...proposals[0], budget_items: [{ id: 1, name: 'Anggaran Proposal', amount: '1000' }] }],
    transactions: rabState.transactions.map(row => ({ ...row, budget_item_id: 1, jenis_belanja: row.id === 1 ? 'Belanja Jasa Lainnya' : null })) }, { fiscalYear: 2026 })
  assert.deepEqual(general.jenis.map(row => [row.name, row.ceiling, row.realized]), [
    ['Belanja Bahan Riset', 0, 0], ['Belanja Jasa Lainnya', 0, 100], ['Jasa Profesi', 0, 0], ['Perjalanan Dinas Biasa/ Dalam Kota', 0, 0], ['Anggaran Proposal', 1000, 80],
  ])
  assert.deepEqual([general.jenis[4].posRealized, general.jenis[4].remaining], [180, 820])
  assert.equal(general.jenis[0].posRealized, null)
  // Semua Jenis Belanja: every transaction carries its own jenis, the pos keeps the pagu and the sisa.
  const all = realizationRecap({ ...rabState, proposals: [{ ...proposals[0], budget_items: [{ id: 1, name: 'Semua Jenis Belanja', amount: '1000' }] }],
    transactions: rabState.transactions.map(row => ({ ...row, budget_item_id: 1, jenis_belanja: row.id === 2 ? 'Jasa Profesi' : 'Belanja Bahan Riset' })) }, { fiscalYear: 2026 })
  assert.deepEqual(all.jenis.map(row => [row.name, row.ceiling, row.realized, row.remaining]), [
    ['Belanja Bahan Riset', 0, 130, null], ['Belanja Jasa Lainnya', 0, 0, null], ['Jasa Profesi', 0, 50, null], ['Perjalanan Dinas Biasa/ Dalam Kota', 0, 0, null], ['Semua Jenis Belanja', 1000, 0, 820],
  ])
  assert.ok(crossCheck(all).every(check => check.difference === 0))
  assert.ok(crossCheck(general).every(check => check.difference === 0))
  const scoped = realizationRecap(rabState, { fiscalYear: 2026, centerId: '1' })
  assert.deepEqual(scoped.jenis.map(row => [row.name, row.ceiling, row.realized]).slice(0, 3), [['Belanja Bahan Riset', null, 100], ['Belanja Jasa Lainnya', null, 0], ['Jasa Profesi', null, 50]])
})
