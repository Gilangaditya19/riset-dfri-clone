import test from 'node:test'
import assert from 'node:assert/strict'
import { budgetPercent, dashboardBudget, filterBudgetRows } from './dashboard-budget.mjs'

const proposals = [
  { id: 1, researcher_name: 'Ratna Sari', title: 'Propulsi Mikro', total_fund: '1000' },
  { id: 2, researcher_name: 'Hendra Wijaya', title: 'Sensor Inersia', total_fund: '2000' },
]

test('dashboard distinguishes realized spending, available funds, and pending submissions', () => {
  const { totals, pendingCount, rows } = dashboardBudget({ proposals, transactions: [
    { id: 1, proposal_id: 1, amount: '300', status: 'APPROVED' },
    { id: 2, proposal_id: 1, amount: '150', status: 'PENDING' },
    { id: 3, proposal_id: 2, amount: '250', status: 'PENDING' },
    { id: 4, proposal_id: 2, amount: '500', status: 'REJECTED' },
  ] })
  assert.deepEqual(totals, { ceiling: 3000, realized: 300, remaining: 2700, pending: 400 })
  assert.equal(pendingCount, 2)
  assert.equal(rows[0].remaining, 700)
  assert.equal(budgetPercent(227, 1000), '22,7%')
  assert.equal(budgetPercent(0, 0), '0%')
})

test('budget search matches either name or title and combines with proposal selection', () => {
  const { rows } = dashboardBudget({ proposals, transactions: [] })
  assert.deepEqual(filterBudgetRows(rows, ' RATNA ', ''), [rows[0]])
  assert.deepEqual(filterBudgetRows(rows, 'inersia', '2'), [rows[1]])
  assert.deepEqual(filterBudgetRows(rows, 'inersia', '1'), [])
  assert.deepEqual(filterBudgetRows(rows, '', ''), rows)
})
