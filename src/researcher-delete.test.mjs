import assert from 'node:assert/strict'
import test from 'node:test'
import { researcherDeleteBlockers, researcherDeleteMessage } from './researcher-delete.mjs'

const state = {
  transactions: [{ researcher_id: 2 }, { researcher_id: 2 }, { researcher_id: 3 }, { researcher_id: null }],
  rpdRequests: [{ researcher_id: 2 }],
  purchaseItems: [],
  sppdRequests: [{ researcher_id: '2' }, { researcher_id: 3 }],
  proposals: [{ id: 1, researcher_id: '2' }, { id: 2, researcher_id: null }],
}

test('researcherDeleteBlockers counts every kind of linked record for the researcher', () => {
  assert.deepEqual(researcherDeleteBlockers(state, 2), [
    { label: 'transaksi', count: 2 },
    { label: 'ajuan RPD', count: 1 },
    { label: 'ajuan SPPD', count: 1 },
    { label: 'proposal yang mencatatnya sebagai periset', count: 1 },
  ])
  assert.deepEqual(researcherDeleteBlockers(state, 9), [])
  assert.deepEqual(researcherDeleteBlockers({}, 2), [])
})

test('researcherDeleteMessage names what blocks the delete and suggests Edit', () => {
  assert.equal(researcherDeleteMessage('Dony', [{ label: 'transaksi', count: 2 }, { label: 'ajuan RPD', count: 1 }]),
    'Periset Dony tidak dapat dihapus karena masih memiliki 2 transaksi dan 1 ajuan RPD. Gunakan Edit jika hanya ingin memindahkan proposal atau pusat riset.')
  assert.equal(researcherDeleteMessage('Dony', [{ label: 'transaksi', count: 1 }, { label: 'ajuan RPD', count: 2 }, { label: 'ajuan SPPD', count: 3 }]),
    'Periset Dony tidak dapat dihapus karena masih memiliki 1 transaksi, 2 ajuan RPD dan 3 ajuan SPPD. Gunakan Edit jika hanya ingin memindahkan proposal atau pusat riset.')
  assert.match(researcherDeleteMessage('', []), /^Periset ini tidak dapat dihapus karena masih dirujuk oleh transaksi, ajuan RPD\/SPPD/)
})
