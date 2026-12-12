import assert from 'node:assert/strict'
import test from 'node:test'
import { authenticate, available, budgetItems, canAccessRoute, proposals, reviewTransaction, saveTransaction, seed } from './demo.mjs'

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

test('authenticates either demo role and only allows their own routes and actions', () => {
  const state = seed()
  assert.equal(authenticate(state, 'operator@example.test', 'demo-operator'), 'operator')
  assert.equal(authenticate(state, 'ketua@example.test', 'demo-ketua'), 'ketua')
  assert.equal(authenticate(state, 'ketua@example.test', 'demo-operator'), null)
  assert.equal(canAccessRoute('ketua', '/verifikasi/2'), true)
  assert.equal(canAccessRoute('operator', '/verifikasi/2'), false)
  assert.equal(canAccessRoute('ketua', '/proposals/1/transactions/create'), false)
  assert.throws(() => reviewTransaction(state, 2, 'APPROVED', '', 'operator'), /Hanya Ketua Divisi/)
  assert.throws(() => saveTransaction(state, proposal, input, null, 'PENDING', 'ketua'), /Operator hanya/)
  assert.throws(() => saveTransaction(state, proposal, input, null, 'APPROVED', 'operator'), /Operator hanya/)
})

test('only pending transactions can be decided and rejection requires a note', () => {
  const state = seed()
  assert.throws(() => reviewTransaction(state, 2, 'REJECTED', '  ', 'ketua'), /wajib diisi/)
  assert.throws(() => reviewTransaction(state, 1, 'REJECTED', 'Ubah data', 'ketua'), /menunggu verifikasi/)
  const approved = reviewTransaction(state, 2, 'APPROVED', '', 'ketua')
  assert.equal(approved.transactions.find(t => t.id === 2).status, 'APPROVED')
  assert.throws(() => reviewTransaction(approved, 2, 'APPROVED', '', 'ketua'), /menunggu verifikasi/)
})

test('stores the reviewer, timestamp and note, then clears the decision on resubmission', () => {
  const now = new Date('2026-01-20T12:00:00Z')
  const rejected = reviewTransaction(seed(), 2, 'REJECTED', ' Lengkapi bukti ', 'ketua', now)
  const persisted = JSON.parse(JSON.stringify(rejected))
  const row = persisted.transactions.find(t => t.id === 2)
  assert.equal(row.status, 'REJECTED')
  assert.deepEqual(row.review, { reviewer: 'Ketua Divisi Demo', timestamp: now.toISOString(), note: 'Lengkapi bukti' })
  assert.throws(() => saveTransaction(persisted, proposal, input, 2, 'DRAFT'), /diajukan ulang/)
  const resubmitted = saveTransaction(persisted, proposal, input, 2, 'PENDING')
  assert.equal(resubmitted.transactions[0].id, 2)
  assert.equal(resubmitted.transactions[0].status, 'PENDING')
  assert.equal(resubmitted.transactions[0].review, undefined)
})
