import assert from 'node:assert/strict'
import test from 'node:test'
import { available, budgetItems, proposals, saveTransaction, seed } from './demo.mjs'

const proposal = proposals[0]
const input = { budget_item_id: 1, description: ' Uji sampel ', amount: '100000', transaction_date: '2026-01-15', recipient_name: '', spj_link: '' }

test('creates a draft with default recipient and edits it without duplicating it', () => {
  const state = seed()
  const created = saveTransaction(state, proposal, input, null, 'DRAFT')
  const row = created.transactions[0]
  assert.equal(row.description, 'Uji sampel')
  assert.equal(row.recipient_name, proposal.researcher_name)
  assert.equal(row.status, 'DRAFT')
  const updated = saveTransaction(created, proposal, { ...input, amount: '250000' }, row.id, 'PENDING')
  assert.equal(updated.transactions.length, state.transactions.length + 1)
  assert.equal(updated.transactions[0].amount, '250000')
  assert.equal(updated.transactions[0].status, 'PENDING')
  assert.equal(available(budgetItems[0], updated.transactions, row.id), available(budgetItems[0], state.transactions))
})

test('rejects invalid amounts, unassigned budget items and approved transaction edits', () => {
  const state = seed()
  assert.throws(() => saveTransaction(state, proposal, { ...input, amount: '0' }, null, 'DRAFT'), /nominal/)
  assert.throws(() => saveTransaction(state, proposal, { ...input, amount: '999999999' }, null, 'DRAFT'), /melebihi/)
  assert.throws(() => saveTransaction(state, proposal, { ...input, budget_item_id: 3 }, null, 'DRAFT'), /pos anggaran/)
  assert.throws(() => saveTransaction(state, proposal, input, 1, 'PENDING'), /tidak dapat diedit/)
})
