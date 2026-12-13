import assert from 'node:assert/strict'
import test from 'node:test'
import { aggregateReport, matchesReportCenter } from './report-charts.mjs'

const proposals = [
  { id: 1, pusat_riset_id: 1, researcher_name: 'Ratna', title: 'Propulsi', total_fund: '1000' },
  { id: 2, pusat_riset_id: 1, researcher_name: 'Ratna', title: 'Sensor', total_fund: '2000' },
  { id: 3, pusat_riset_id: 2, researcher_name: 'Hendra', title: 'Antena', total_fund: '500' },
]
const row = (proposal_id, status, amount, transaction_date) => ({ proposal_id, status, amount, transaction_date })
const transactions = [
  row(1, 'APPROVED', '110', '2026-01-01'),
  row(1, 'APPROVED', '150', '2026-12-31'),
  row(1, 'APPROVED', '20', '2025-12-31'),
  row(1, 'PENDING', '140', '2026-01-02'),
  row(1, 'REJECTED', '80', '2026-01-02'),
  row(1, 'DRAFT', '100', '2026-01-02'),
  row(2, 'PENDING', '80', '2026-01-02'),
  row(3, 'APPROVED', '70', '2026-01-02'),
  row(99, 'APPROVED', '900', '2026-01-02'),
]

test('Debet appears in transaction status reporting but not in budget or realization trends', () => {
  const credit = row(1, 'APPROVED', '110', '2026-01-01')
  const debit = { ...row(1, 'APPROVED', '500', '2026-01-02'), transaction_kind: 'DEBET' }
  const result = aggregateReport({ proposals, transactions: [credit, debit] })
  assert.equal(result.statuses[0].amount, 610)
  assert.equal(result.totals.realized, 110)
  assert.equal(result.months[0].realized, 110)
})

test('chart report combines filters and keeps pending amounts out of realization', () => {
  const result = aggregateReport({ proposals, transactions }, { centerId: '1' })
  assert.deepEqual(result.budgets.map(b => [b.title, b.ceiling, b.realized, b.pending]), [['Propulsi', 1000, 280, 140], ['Sensor', 2000, 0, 80]])
  assert.deepEqual(result.totals, { ceiling: 3000, realized: 280, pending: 220, remaining: 2720 })
  assert.deepEqual(result.statuses.map(s => [s.status, s.amount, s.count]), [['APPROVED', 280, 3], ['PENDING', 220, 2], ['REJECTED', 80, 1]])
  assert.deepEqual(aggregateReport({ proposals, transactions }, { centerId: '1', proposalId: '2' }).budgets.map(b => b.id), [2])
  assert.deepEqual(aggregateReport({ proposals, transactions }, { centerId: '2', proposalId: '2' }).budgets, [])
})

test('chart proposal options match linked centers and fall back to legacy centers', () => {
  const candidates = [{ ...proposals[0], centerIds: [2, 3] }, ...proposals.slice(1)]
  const idsFor = centerId => candidates.filter(p => matchesReportCenter(p, centerId)).map(p => p.id)
  assert.deepEqual(idsFor(''), [1, 2, 3])
  assert.deepEqual(idsFor('1'), [2])
  assert.deepEqual(idsFor('2'), [1, 3])
  assert.deepEqual(idsFor('3'), [1])
})

test('monthly line includes twelve months and only approved amounts dated in 2026', () => {
  const { months, annualCount } = aggregateReport({ proposals, transactions })
  assert.equal(months.length, 12)
  assert.equal(annualCount, 3)
  assert.deepEqual(months.map(m => m.realized), [180, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 150])
  assert.equal(aggregateReport({ proposals: [], transactions }).annualCount, 0)
})

test('Kas Umum contributes to unfiltered status totals but not to a selected proposal', () => {
  const cash = { ...row(null, 'APPROVED', '500', '2026-01-02'), transaction_kind: 'DEBET' }
  const state = { proposals, transactions: [...transactions, cash] }
  const all = aggregateReport(state)
  assert.equal(all.statuses[0].amount, 850)
  assert.equal(all.totals.realized, 350)
  assert.equal(aggregateReport({ proposals: [], transactions: [cash] }).statuses[0].amount, 500)

  const selected = aggregateReport(state, { proposalId: '1' })
  assert.deepEqual(selected.budgets.map(b => b.id), [1])
  assert.deepEqual(selected.totals, { ceiling: 1000, realized: 280, pending: 140, remaining: 720 })
  assert.deepEqual(selected.statuses.map(s => [s.amount, s.count]), [[280, 3], [140, 1], [80, 1]])
  assert.equal(selected.months[0].realized, 110)
})
