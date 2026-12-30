import assert from 'node:assert/strict'
import test from 'node:test'
import { LARGE_DEBIT, cashBalance, cashBalanceThrough, largeDebit } from './transaction-ledger.mjs'
import { cashFlow } from './realization-recap.mjs'

const proposals = [{ total_fund: '60000000' }, { total_fund: 40000000 }]

test('cashBalance nets approved Debet against approved Kredit', () => {
  assert.equal(cashBalance([
    { status: 'APPROVED', transaction_kind: 'DEBET', amount: '1000' },
    { status: 'APPROVED', transaction_kind: 'KREDIT', amount: '300' },
    { status: 'PENDING', transaction_kind: 'DEBET', amount: '999' },
  ]), 700)
})

test('cashBalanceThrough counts Kas Umum Debet and every source up to the fiscal year', () => {
  const transactions = [
    { status: 'APPROVED', transaction_kind: 'DEBET', amount: '500000', proposal_id: null, transaction_date: '2026-01-05' },
    { status: 'APPROVED', transaction_kind: 'KREDIT', amount: '120000', proposal_id: 1, transaction_date: '2026-03-10' },
    { status: 'APPROVED', transaction_kind: 'KREDIT', amount: '80000', proposal_id: 2, transaction_date: '2026-04-01' },
    { status: 'APPROVED', transaction_kind: 'DEBET', amount: '100000', proposal_id: null, transaction_date: '2025-12-20' },
    { status: 'APPROVED', transaction_kind: 'KREDIT', amount: '70000', proposal_id: 1, transaction_date: '2027-01-02' },
    { status: 'PENDING', transaction_kind: 'KREDIT', amount: '999999', proposal_id: 1, transaction_date: '2026-05-01' },
  ]
  assert.equal(cashBalanceThrough(transactions, 2026), 400000)
  assert.equal(cashBalanceThrough(transactions, 2025), 100000)
  assert.equal(cashBalanceThrough(transactions, '2027'), 330000)
  for (const year of [2025, 2026, 2027]) assert.equal(cashBalanceThrough(transactions, year), cashFlow(transactions, year).closing, String(year))
})

test('largeDebit flags a Debet above the total pagu or at the fixed limit', () => {
  assert.equal(largeDebit({ transaction_kind: 'DEBET', amount: '10000000' }, proposals), null)
  assert.deepEqual(largeDebit({ transaction_kind: 'DEBET', amount: '100000001' }, proposals), { amount: 100000001, totalPagu: 100000000, overPagu: true })
  assert.deepEqual(largeDebit({ transaction_kind: 'DEBET', amount: String(LARGE_DEBIT) }, []), { amount: LARGE_DEBIT, totalPagu: 0, overPagu: false })
  assert.equal(largeDebit({ transaction_kind: 'KREDIT', amount: '52211023123' }, proposals), null)
  assert.equal(largeDebit({ transaction_kind: 'DEBET', amount: '' }, proposals), null)
})
