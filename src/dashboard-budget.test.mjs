import test from 'node:test'
import assert from 'node:assert/strict'
import { budgetPercent, budgetProposalOptions, budgetTrendData, dashboardBudget, filterBudgetRows, fundedCenters, proposalBudgetBreakdown, researchCenterBudgets, researcherBudgetRows, stateForOrganization, stateForOwnResearch, stateForResearchBudget, stateForResearchScope } from './dashboard-budget.mjs'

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

test('research budget separates RIIM and classifies legacy proposals as BKU', () => {
  const state = { proposals: [...proposals, { id: 3, total_fund: '700', funding_source: 'RIIM' }], researchers, transactions: [
    { id: 1, proposal_id: 1, amount: '300', status: 'APPROVED' },
    { id: 2, proposal_id: null, amount: '200', status: 'PENDING' },
  ] }
  const bku = stateForResearchBudget(state, 'BKU')
  assert.deepEqual(dashboardBudget(bku).totals, { ceiling: 3000, realized: 300, remaining: 2700, pending: 0 })
  assert.deepEqual(bku.transactions.map(row => row.id), [1])
  const riim = stateForResearchBudget(state, 'RIIM')
  assert.equal(dashboardBudget(riim).totals.ceiling, 700)
  assert.deepEqual(riim.researchers, [])
  assert.deepEqual(riim.transactions, [])
})

test('research center budgets group researcher allocations by center for drill-down', () => {
  const state = {
    proposals,
    centers: [{ id: 1, name: 'Pusat Riset Roket' }, { id: 2, name: 'Pusat Riset Avionik' }],
    researchers: [
      { ...researchers[0], pusat_riset_id: 1 },
      { ...researchers[1], pusat_riset_id: 2 },
      { ...researchers[2], pusat_riset_id: 1 },
      { id: 40, name: 'Tanpa Pusat', proposal_id: 2, pagu: '100', pusat_riset_id: null },
    ],
    transactions: [
      { id: 1, proposal_id: 1, researcher_id: 10, amount: '200', status: 'APPROVED' },
      { id: 2, proposal_id: 1, researcher_id: 30, amount: '50', status: 'PENDING' },
      { id: 3, proposal_id: 2, researcher_id: 20, amount: '100', status: 'APPROVED' },
    ],
  }
  const centers = researchCenterBudgets(state)
  assert.deepEqual(centers.map(center => center.name), ['Pusat Riset Avionik', 'Pusat Riset Roket', 'Pusat riset tidak diketahui'])
  const roket = centers.find(center => center.key === '1')
  assert.deepEqual(roket.rows.map(row => row.researcher.id), [10, 30])
  assert.deepEqual({ ceiling: roket.ceiling, realized: roket.realized, pending: roket.pending, remaining: roket.remaining }, { ceiling: 900, realized: 200, pending: 50, remaining: 700 })
  assert.equal(centers.find(center => center.key === 'unknown').rows[0].researcher.id, 40)

  const center = stateForResearchScope(state, '1')
  assert.deepEqual(center.researchers.map(researcher => researcher.id), [10, 30])
  assert.deepEqual(center.transactions.map(transaction => transaction.id), [1, 2])
  assert.deepEqual(center.proposals.map(({ id, total_fund, proposal_total_fund }) => ({ id, total_fund, proposal_total_fund })), [{ id: 1, total_fund: '900', proposal_total_fund: '1000' }])
  assert.deepEqual(dashboardBudget(center).totals, { ceiling: 900, realized: 200, remaining: 700, pending: 50 })
  assert.equal(budgetTrendData(center, 2026, 'annual').ceiling, 900)
  assert.deepEqual(center.proposalBudget, { ceiling: 1000, realized: 200, pending: 50, remaining: 800 })

  const researcher = stateForResearchScope(state, '1', '30')
  assert.deepEqual(dashboardBudget(researcher).totals, { ceiling: 400, realized: 0, remaining: 400, pending: 50 })
  assert.deepEqual(researcherBudgetRows(researcher).map(row => row.researcher.id), [30])
  // The proposal card still reflects every verified transaction of the researcher's proposal.
  assert.deepEqual(researcher.proposalBudget, { ceiling: 1000, realized: 200, pending: 50, remaining: 800 })
  const avionik = stateForResearchScope(state, '2')
  assert.deepEqual(avionik.proposalBudget, { ceiling: 2000, realized: 100, pending: 0, remaining: 1900 })
  assert.equal(stateForResearchScope(state, ''), state)
})

test('proposal RAB breakdown keeps proposal-level pos ceilings and counts only scoped usage per pos', () => {
  const state = {
    proposals: [{ id: 1, title: 'Propulsi Mikro', total_fund: '1000', budget_items: [{ id: 1, name: 'Bahan', amount: '600' }, { id: 2, name: 'Perjalanan', amount: '400' }] }],
    centers: [{ id: 1, name: 'Pusat Riset Roket' }],
    researchers: [{ id: 10, name: 'Ratna', proposal_id: 1, pagu: '500', pusat_riset_id: 1 }, { id: 30, name: 'Rani', proposal_id: 1, pagu: '400', pusat_riset_id: null }],
    transactions: [
      { id: 1, proposal_id: 1, researcher_id: 10, budget_item_id: 1, amount: '200', status: 'APPROVED' },
      { id: 2, proposal_id: 1, researcher_id: 10, budget_item_id: 2, amount: '50', status: 'PENDING' },
      { id: 3, proposal_id: 1, researcher_id: 10, budget_item_id: null, amount: '30', status: 'APPROVED' },
      { id: 4, proposal_id: 1, researcher_id: 30, budget_item_id: 1, amount: '100', status: 'APPROVED' },
    ],
  }
  const [row] = proposalBudgetBreakdown(stateForResearchScope(state, '1'))
  assert.equal(row.proposalCeiling, 1000)
  assert.equal(row.researcherFunds, 500)
  assert.deepEqual(row.items, [
    { id: 1, name: 'Bahan', amount: 600, realized: 200, pending: 0 },
    { id: 2, name: 'Perjalanan', amount: 400, realized: 0, pending: 50 },
  ])
  assert.deepEqual(row.unassigned, { realized: 30, pending: 0 })
})

test('organization filter scopes proposal budgets while retaining general-cash transactions', () => {
  const state = {
    proposals: [
      { id: 1, organization_id: 1, researcher_name: 'Ratna Sari', title: 'Propulsi Mikro', total_fund: '1000' },
      { id: 2, organization_id: 2, researcher_name: 'Hendra Wijaya', title: 'Sensor Inersia', total_fund: '2000' },
    ],
    researchers: [
      { id: 10, name: 'Ratna Sari', proposal_id: 1, pagu: '500' },
      { id: 20, name: 'Hendra Wijaya', proposal_id: 2, pagu: '1100' },
    ],
    transactions: [
      { id: 1, proposal_id: 1, amount: '300', status: 'APPROVED' },
      { id: 2, proposal_id: 2, amount: '250', status: 'APPROVED' },
      { id: 3, proposal_id: null, amount: '500', status: 'APPROVED', transaction_kind: 'DEBET' },
    ],
  }
  const filtered = stateForOrganization(state, '1')
  assert.deepEqual(filtered.proposals.map(proposal => proposal.id), [1])
  assert.deepEqual(filtered.researchers.map(researcher => researcher.id), [10])
  assert.deepEqual(filtered.transactions.map(transaction => transaction.id), [1, 3])
  assert.deepEqual(dashboardBudget(filtered).totals, { ceiling: 1000, realized: 300, remaining: 700, pending: 0 })
  assert.equal(stateForOrganization(state, '').proposals.length, 2)
})

test('budget trend aggregates approved Kredit cumulatively by month, quarter, and year', () => {
  const state = {
    proposals: [{ id: 1, total_fund: '1000' }, { id: 2, total_fund: '500' }],
    transactions: [
      { proposal_id: 1, transaction_date: '2026-01-10', status: 'APPROVED', amount: '100' },
      { proposal_id: 1, transaction_date: '2026-03-10', status: 'APPROVED', amount: '200' },
      { proposal_id: 2, transaction_date: '2026-04-10', status: 'APPROVED', amount: '50' },
      { proposal_id: 1, transaction_date: '2026-04-12', status: 'PENDING', amount: '400' },
      { proposal_id: 1, transaction_date: '2026-05-12', status: 'APPROVED', amount: '300', transaction_kind: 'DEBET' },
      { proposal_id: 1, transaction_date: '2025-12-31', status: 'APPROVED', amount: '250' },
      { proposal_id: 99, transaction_date: '2026-06-01', status: 'APPROVED', amount: '500' },
    ],
  }

  const monthly = budgetTrendData(state, 2026)
  assert.equal(monthly.ceiling, 1500)
  assert.deepEqual(monthly.points.slice(0, 4), [
    { label: 'Jan', realized: 100, remaining: 1400 },
    { label: 'Feb', realized: 100, remaining: 1400 },
    { label: 'Mar', realized: 300, remaining: 1200 },
    { label: 'Apr', realized: 350, remaining: 1150 },
  ])
  assert.deepEqual(budgetTrendData(state, 2026, 'quarterly').points, [
    { label: 'Triwulan 1', realized: 300, remaining: 1200 },
    { label: 'Triwulan 2', realized: 350, remaining: 1150 },
    { label: 'Triwulan 3', realized: 350, remaining: 1150 },
    { label: 'Triwulan 4', realized: 350, remaining: 1150 },
  ])
  const semesterState = { ...state, transactions: [...state.transactions, { proposal_id: 1, transaction_date: '2026-07-01', status: 'APPROVED', amount: '70' }] }
  assert.deepEqual(budgetTrendData(semesterState, 2026, 'semester').points, [
    { label: 'Semester 1', realized: 350, remaining: 1150 },
    { label: 'Semester 2', realized: 420, remaining: 1080 },
  ])
  assert.deepEqual(budgetTrendData(state, 2026, 'annual').points, [
    { label: 'TA 2026', realized: 350, remaining: 1150 },
  ])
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

test('funded centers list only centers with linked proposals and total their funding', () => {
  const centers = [{ id: 1, name: 'Pusat Riset Roket' }, { id: 2, name: 'Pusat Riset Avionik' }, { id: 3, name: 'Pusat Riset Satelit' }]
  const list = fundedCenters([
    { id: 1, total_fund: '1000', centerIds: [1] },
    { id: 2, total_fund: '2000', centerIds: [1, 2] },
    { id: 3, total_fund: '500', centerIds: [] },
  ], centers)
  assert.deepEqual(list, [
    { id: 1, name: 'Pusat Riset Roket', proposalCount: 2, totalFund: 3000 },
    { id: 2, name: 'Pusat Riset Avionik', proposalCount: 1, totalFund: 2000 },
  ])
})

test('limits the researcher dashboard to the researcher linked to the account', () => {
  const state = {
    centers: [],
    proposals: [{ id: 1, total_fund: '900', fiscal_year: 2026 }, { id: 2, total_fund: '500', fiscal_year: 2026 }],
    researchers: [{ id: 10, proposal_id: 1, pagu: '300', profile_id: 'me' }, { id: 11, proposal_id: 1, pagu: '600', profile_id: 'other' }],
    transactions: [
      { id: 1, proposal_id: 1, researcher_id: 10, amount: '100', status: 'APPROVED', transaction_kind: 'CREDIT' },
      { id: 2, proposal_id: 1, researcher_id: 10, amount: '50', status: 'PENDING', transaction_kind: 'CREDIT' },
      { id: 3, proposal_id: 1, researcher_id: 10, amount: '70', status: 'DRAFT', transaction_kind: 'CREDIT' },
      { id: 4, proposal_id: 1, researcher_id: null, amount: '200', status: 'APPROVED', transaction_kind: 'CREDIT' },
      { id: 5, proposal_id: 1, researcher_id: 11, amount: '400', status: 'APPROVED', transaction_kind: 'CREDIT' },
    ],
  }
  const own = stateForOwnResearch(state, 'me')
  assert.deepEqual(own.proposals.map(proposal => [proposal.id, proposal.total_fund]), [[1, '300']])
  assert.deepEqual(own.researchers.map(researcher => researcher.id), [10])
  assert.deepEqual(own.transactions.map(transaction => transaction.id), [1, 2])
  const { totals, pendingSubmissions } = dashboardBudget(own)
  assert.deepEqual(totals, { ceiling: 300, realized: 100, remaining: 200, pending: 50 })
  assert.equal(pendingSubmissions.count, 1)
  const none = stateForOwnResearch(state, 'nobody')
  assert.deepEqual([none.proposals, none.researchers, none.transactions], [[], [], []])
  assert.deepEqual(stateForOwnResearch(state, undefined).researchers, [])
})
