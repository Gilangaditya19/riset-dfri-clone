import assert from 'node:assert/strict'
import test from 'node:test'
import { LARGE_DEBIT, cashBalance, largeDebit } from './transaction-ledger.mjs'

const proposals = [{ total_fund: '60000000' }, { total_fund: 40000000 }]

test('cashBalance nets approved Debet against approved Kredit', () => {
  assert.equal(cashBalance([
    { status: 'APPROVED', transaction_kind: 'DEBET', amount: '1000' },
    { status: 'APPROVED', transaction_kind: 'KREDIT', amount: '300' },
    { status: 'PENDING', transaction_kind: 'DEBET', amount: '999' },
  ]), 700)
})

test('largeDebit flags a Debet above the total pagu or at the fixed limit', () => {
  assert.equal(largeDebit({ transaction_kind: 'DEBET', amount: '10000000' }, proposals), null)
  assert.deepEqual(largeDebit({ transaction_kind: 'DEBET', amount: '100000001' }, proposals), { amount: 100000001, totalPagu: 100000000, overPagu: true })
  assert.deepEqual(largeDebit({ transaction_kind: 'DEBET', amount: String(LARGE_DEBIT) }, []), { amount: LARGE_DEBIT, totalPagu: 0, overPagu: false })
  assert.equal(largeDebit({ transaction_kind: 'KREDIT', amount: '52211023123' }, proposals), null)
  assert.equal(largeDebit({ transaction_kind: 'DEBET', amount: '' }, proposals), null)
})
