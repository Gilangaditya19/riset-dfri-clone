import test from 'node:test'
import assert from 'node:assert/strict'
import { budgetPercent, budgetProposalOptions, dashboardBudget, filterBudgetRows } from './dashboard-budget.mjs'

const proposals = [
  { id: 1, researcher_name: 'Ratna Sari', title: 'Propulsi Mikro', total_fund: '1000' },
  { id: 2, researcher_name: 'Hendra Wijaya', title: 'Sensor Inersia', total_fund: '2000' },
]

test('dashboard distinguishes realized spending, available funds, and pending submissions', () => {
  const { totals, pendingSubmissions, rows } = dashboardBudget({ proposals, transactions: [
    { id: 1, proposal_id: 1, amount: '300', status: 'APPROVED' },
    { id: 2, proposal_id: 1, amount: '150', status: 'PENDING' },
    { id: 3, proposal_id: 2, amount: '250', status: 'PENDING' },
    { id: 4, proposal_id: 2, amount: '500', status: 'REJECTED' },
  ] })
  assert.deepEqual(totals, { ceiling: 3000, realized: 300, remaining: 2700, pending: 400 })
  assert.deepEqual(pendingSubmissions, { count: 2, credit: 400, debit: 0 })
  assert.equal(rows[0].remaining, 700)
  assert.equal(budgetPercent(227, 1000), '22,7%')
  assert.equal(budgetPercent(0, 0), '0%')
})

test('pending submissions include Debet without counting it toward proposal budgets', () => {
  const { totals, pendingSubmissions, rows } = dashboardBudget({ proposals, transactions: [
    { id: 1, proposal_id: 1, amount: '150', status: 'PENDING', transaction_kind: 'KREDIT' },
    { id: 2, proposal_id: null, amount: '500', status: 'PENDING', transaction_kind: 'DEBET' },
    { id: 3, proposal_id: 1, amount: '250', status: 'PENDING', transaction_kind: 'DEBET' },
    { id: 4, proposal_id: null, amount: '600', status: 'APPROVED', transaction_kind: 'DEBET' },
    { id: 5, proposal_id: null, amount: '800', status: 'DRAFT', transaction_kind: 'DEBET' },
  ] })
  assert.deepEqual(pendingSubmissions, { count: 3, credit: 150, debit: 750 })
  assert.deepEqual(totals, { ceiling: 3000, realized: 0, remaining: 3000, pending: 150 })
  assert.equal(rows[0].pending, 150)
})

test('budget search matches either name or title and combines with proposal selection', () => {
  const { rows } = dashboardBudget({ proposals, transactions: [] })
  assert.deepEqual(filterBudgetRows(rows, ' RATNA ', ''), [rows[0]])
  assert.deepEqual(filterBudgetRows(rows, 'inersia', '2'), [rows[1]])
  assert.deepEqual(filterBudgetRows(rows, 'inersia', '1'), [])
  assert.deepEqual(filterBudgetRows(rows, '', ''), rows)
})

test('proposal filter labels distinguish duplicate titles and include codes when present', () => {
  const base = { title: 'Propulsi Mikro', researcher_name: 'Ratna Sari' }
  const rows = [
    { id: 1, ...base, contract_number: 'PR-01' },
    { id: 2, ...base, researcher_name: 'Hendra Wijaya' },
    { id: 3, ...base, contract_number: 'PR-03' },
    { id: 4, ...base, contract_number: 'PR-03' },
  ].map(proposal => ({ proposal }))
  assert.deepEqual(budgetProposalOptions(rows), [
    { id: 1, label: 'Propulsi Mikro · Ratna Sari · PR-01' },
    { id: 2, label: 'Propulsi Mikro · Hendra Wijaya' },
    { id: 3, label: 'Propulsi Mikro · Ratna Sari · PR-03 (#3)' },
    { id: 4, label: 'Propulsi Mikro · Ratna Sari · PR-03 (#4)' },
  ])
})
