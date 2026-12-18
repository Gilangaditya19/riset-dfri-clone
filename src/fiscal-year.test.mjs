import assert from 'node:assert/strict'
import test from 'node:test'
import { fiscalYearOptions, stateForFiscalYear } from './fiscal-year.mjs'

test('offers a five-year planning window and retains existing historical years', () => {
  assert.deepEqual(fiscalYearOptions([2021, '2027', 'not-a-year', 2200], 2026), [2021, 2026, 2027, 2028, 2029, 2030])
})

test('filters annual budgets, linked researchers, and cash transactions by year', () => {
  const state = {
    proposals: [{ id: 1, fiscal_year: 2026 }, { id: 2, fiscal_year: 2027 }],
    researchers: [{ id: 3, proposal_id: 1 }, { id: 4, proposal_id: 2 }],
    transactions: [
      { id: 5, proposal_id: 1, transaction_date: '2027-01-02' },
      { id: 6, proposal_id: 2, transaction_date: '2026-12-30' },
      { id: 7, proposal_id: null, transaction_date: '2026-12-31' },
      { id: 8, proposal_id: null, transaction_date: '2027-01-01' },
    ],
  }
  const selected = stateForFiscalYear(state, 2026)
  assert.deepEqual(selected.proposals.map(({ id }) => id), [1])
  assert.deepEqual(selected.researchers.map(({ id }) => id), [3])
  assert.deepEqual(selected.transactions.map(({ id }) => id), [5, 7])
})
