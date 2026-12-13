import test from 'node:test'
import assert from 'node:assert/strict'
import { budgetPercent, budgetProposalOptions, dashboardBudget, filterBudgetRows, researcherBudgetRows } from './dashboard-budget.mjs'

const proposals = [
  { id: 1, researcher_name: 'Ratna Sari', title: 'Propulsi Mikro', total_fund: '1000' },
  { id: 2, researcher_name: 'Hendra Wijaya', title: 'Sensor Inersia', total_fund: '2000' },
]
const researchers = [
  { id: 10, name: 'Ratna Sari', proposal_id: 1, pagu: '500' },
  { id: 20, name: 'Bayu Pratama', proposal_id: 2, pagu: '1100' },
  { id: 30, name: 'Rani Putri', proposal_id: 1, pagu: '400' },
]

test('dashboard distinguishes realized spending, available funds, and pending submissions', () => {
  const { totals, pendingSubmissions, rows } = dashboardBudget({ proposals, researchers, transactions: [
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
  const { totals, pendingSubmissions, rows } = dashboardBudget({ proposals, researchers, transactions: [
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

test('researcher rows show separate allocations and spending against the same proposal ceiling', () => {
  const transactions = [
    { id: 1, proposal_id: 1, researcher_id: 10, amount: '150', status: 'APPROVED' },
    { id: 2, proposal_id: 1, researcher_id: 30, amount: '70', status: 'PENDING' },
    { id: 3, proposal_id: 1, researcher_id: null, amount: '200', status: 'APPROVED' },
    { id: 4, proposal_id: null, researcher_id: null, amount: '500', status: 'APPROVED', transaction_kind: 'DEBET' },
    { id: 5, proposal_id: 1, researcher_id: 30, amount: '100', status: 'REJECTED' },
  ]
  const state = { proposals, researchers, transactions }
  const rows = researcherBudgetRows(state)
  assert.deepEqual(rows.map(({ researcher, proposal, ceiling, realized, pending, remaining }) =>
    [researcher.id, proposal.total_fund, { ceiling, realized, pending, remaining }]), [
    [10, '1000', { ceiling: 500, realized: 150, pending: 0, remaining: 350 }],
    [20, '2000', { ceiling: 1100, realized: 0, pending: 0, remaining: 1100 }],
    [30, '1000', { ceiling: 400, realized: 0, pending: 70, remaining: 400 }],
  ])
  const { totals, rows: proposalRows, researcherCount } = dashboardBudget(state)
  assert.equal(researcherCount, 3)
  assert.equal(proposalRows.length, 2)
  assert.equal(budgetProposalOptions(proposalRows).length, 2)
  assert.deepEqual(totals, { ceiling: 3000, realized: 350, pending: 70, remaining: 2650 })
  assert.deepEqual(researcherBudgetRows({ ...state, researchers: [] }), [])
})

test('budget search matches either name or title and combines with proposal selection', () => {
  const rows = researcherBudgetRows({ proposals, researchers, transactions: [] })
  assert.deepEqual(filterBudgetRows(rows, ' RATNA ', ''), [rows[0]])
  assert.deepEqual(filterBudgetRows(rows, 'inersia', '2'), [rows[1]])
  assert.deepEqual(filterBudgetRows(rows, 'inersia', '1'), [])
  assert.deepEqual(filterBudgetRows(rows, '', ''), rows)
  assert.deepEqual(filterBudgetRows(rows, 'bayu', ''), [rows[1]])
  assert.deepEqual(filterBudgetRows(rows, 'hendra', ''), [])
  assert.deepEqual(filterBudgetRows(rows, '', '1'), [rows[0], rows[2]])
})

test('budget search matches the displayed label for duplicate researcher names', () => {
  const first = { id: 3, name: 'Ayu QA33', proposal_id: 1, pagu: '300' }
  const rows = researcherBudgetRows({ proposals, researchers: [first, { ...first, id: 5 }], transactions: [] })
  assert.deepEqual(rows.map(({ researcherLabel }) => researcherLabel), ['Ayu QA33 (#3)', 'Ayu QA33 (#5)'])
  assert.deepEqual(filterBudgetRows(rows, '  AYU QA33 (#3) ', ''), [rows[0]])
  assert.deepEqual(filterBudgetRows(rows, 'Ayu QA33 (#5)', '1'), [rows[1]])
  assert.deepEqual(filterBudgetRows(rows, 'Ayu QA33 (#3)', '2'), [])
  assert.deepEqual(filterBudgetRows(rows, 'Ayu QA33', ''), rows)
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
