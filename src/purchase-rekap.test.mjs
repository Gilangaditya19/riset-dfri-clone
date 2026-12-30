import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PURCHASE_TABS, cancellationsByItem, cleanCancellationNote, purchaseCancellationRows, purchaseTabCounts,
  missingApprovedPurchaseCount, purchaseItemsForRequest, purchaseReferenceUrl, purchaseRows, rpdPurchaseGroups,
  purchaseSummary, validatePurchaseDocument,
} from './purchase-rekap.mjs'

const item = {
  item_id: 'item-1', item_name: 'Kabel', image_path: null,
  technical_specification: '40 PIN', brand_type: 'CNC', justification: 'Prototipe',
  quantity: 2, unit: 'meter', estimated_unit_price: 32000, estimated_total: 64000,
  origin: 'domestic', receiving_location: 'Pusat Riset', reference_url: null,
}
const request = { id: 12, researcher_id: 2, proposal_id: 3, status: 'APPROVED', items: [item] }

test('creates purchase snapshots only from approved RPD and skips existing items', () => {
  assert.deepEqual(purchaseItemsForRequest(request), [{
    rpd_request_id: 12,
    researcher_id: 2,
    proposal_id: 3,
    rpd_item_id: 'item-1',
    item_snapshot: item,
    status: 'BELUM_DIBELI',
  }])
  assert.equal(purchaseItemsForRequest(request, [{ rpd_item_id: 'item-1' }]).length, 0)
  assert.throws(() => purchaseItemsForRequest({ ...request, status: 'PENDING' }), /disetujui/)
  const marked = { ...request, items: [item, { ...item, item_id: 'item-2', purchasable: false }] }
  assert.deepEqual(purchaseItemsForRequest(marked).map(row => row.rpd_item_id), ['item-1'])
  assert.equal(missingApprovedPurchaseCount(marked, []), 1)
  assert.equal(rpdPurchaseGroups([marked], [], 2)[0].itemCount, 1)
})

test('detects missing approved RPD items and changed request snapshots', () => {
  const purchase = { id: 7, rpd_request_id: 12, rpd_item_id: 'item-1', researcher_id: 2, proposal_id: 3, item_snapshot: item, status: 'BELUM_DIBELI' }
  assert.equal(missingApprovedPurchaseCount(request, []), 1)
  assert.equal(missingApprovedPurchaseCount(request, [purchase]), 0)
  assert.equal(missingApprovedPurchaseCount(request, [{ ...purchase, status: 'DIBATALKAN' }]), 0)
  assert.equal(missingApprovedPurchaseCount(request, [{ ...purchase, status: 'DIBATALKAN_PENJUAL' }]), 0)
  const [row] = purchaseRows([purchase], [request], [{ id: 2, name: 'Periset' }], [{ id: 3, title: 'Proposal' }])
  assert.equal(row.requestChanged, false)
  const changed = purchaseRows([purchase], [{ ...request, items: [{ ...item, quantity: 3 }] }], [], [])[0]
  assert.equal(changed.requestChanged, true)
})

test('groups items into the four purchase tabs with seller cancellations as history', () => {
  assert.deepEqual(PURCHASE_TABS.map(tab => tab.label), ['Akan Dibeli', 'Sudah Dibeli', 'Dibatalkan Penjual', 'Tidak Jadi Dibeli'])
  const rows = [
    { id: 1, status: 'BELUM_DIBELI' }, { id: 2, status: 'SUDAH_DIBELI' }, { id: 3, status: 'BELUM_DIBELI' }, { id: 4, status: 'DIBATALKAN' },
  ]
  const cancellations = [
    { id: 10, purchase_item_id: 1, cancelled_at: '2026-12-20T01:00:00Z' },
    { id: 11, purchase_item_id: 1, cancelled_at: '2026-12-28T01:00:00Z' },
    { id: 12, purchase_item_id: 2, cancelled_at: '2026-12-25T01:00:00Z' },
    { id: 13, purchase_item_id: 99, cancelled_at: '2026-12-29T01:00:00Z' },
  ]
  const history = purchaseCancellationRows(cancellations, rows)
  assert.deepEqual(history.map(row => row.id), [11, 12, 10])
  assert.equal(history[0].row, rows[0])
  assert.deepEqual(cancellationsByItem(history).get(1).map(row => row.id), [11, 10])
  assert.deepEqual(purchaseTabCounts(rows, history), { BELUM_DIBELI: 2, SUDAH_DIBELI: 1, DIBATALKAN_PENJUAL: 3, DIBATALKAN: 1 })
  assert.equal(cleanCancellationNote('  Stok habis  '), 'Stok habis')
  assert.equal(cleanCancellationNote('   '), null)
  assert.equal(cleanCancellationNote(undefined), null)
  assert.throws(() => cleanCancellationNote('x'.repeat(501)), /500 karakter/)
})

test('summarizes pending and purchased totals', () => {
  const rows = [
    { status: 'BELUM_DIBELI', item_snapshot: { estimated_total: 64000 } },
    { status: 'SUDAH_DIBELI', item_snapshot: { estimated_total: 100000 } },
    { status: 'DIBATALKAN', item_snapshot: { estimated_total: 50000 } },
    { status: 'DIBATALKAN_PENJUAL', item_snapshot: { estimated_total: 75000 } },
  ]
  assert.deepEqual(purchaseSummary(rows), {
    count: 2,
    purchasedCount: 1,
    pendingCount: 1,
    total: 164000,
    purchasedTotal: 100000,
    pendingTotal: 64000,
  })
})

test('only exposes valid HTTP(S) purchase reference URLs', () => {
  assert.equal(purchaseReferenceUrl(' https://example.com/item '), 'https://example.com/item')
  assert.equal(purchaseReferenceUrl('http://example.com/item'), 'http://example.com/item')
  for (const value of [null, '', 'javascript:alert(1)', 'data:text/html,hi', 'https://', '/relative']) {
    assert.equal(purchaseReferenceUrl(value), null)
  }
})

test('validates invoice and goods-receipt document types and size', () => {
  assert.equal(validatePurchaseDocument({ type: 'application/pdf', size: 1024 }), 'pdf')
  assert.equal(validatePurchaseDocument({ type: 'image/webp', size: 1024 }), 'webp')
  assert.throws(() => validatePurchaseDocument(null), /Pilih dokumen/)
  assert.throws(() => validatePurchaseDocument({ type: 'text/plain', size: 1024 }), /PDF, JPG, PNG, atau WebP/)
  assert.throws(() => validatePurchaseDocument({ type: 'application/pdf', size: 10 * 1024 * 1024 + 1 }), /maksimal 10 MB/)
})

test('purchase groups list each RPD request of the researcher separately instead of merging them', () => {
  const item = (item_id, quantity, estimated_unit_price) => ({ item_id, item_name: 'Barang ' + item_id, quantity, estimated_unit_price })
  const requests = [
    { id: 1, researcher_id: 2, status: 'APPROVED', items: [item('a', 2, 1000), item('b', 1, 500)] },
    { id: 2, researcher_id: 2, status: 'PENDING', items: [item('c', 1, 100)] },
    { id: 3, researcher_id: 2, status: 'APPROVED', items: [item('d', 1, 300), item('e', 1, 1), item('f', 1, 1), item('g', 1, 1)] },
    { id: 4, researcher_id: 2, status: 'REJECTED', items: [item('h', 1, 100)] },
    { id: 5, researcher_id: 9, status: 'APPROVED', items: [item('i', 1, 100)] },
  ]
  const purchases = [
    { rpd_request_id: 1, rpd_item_id: 'a', status: 'SUDAH_DIBELI' },
    { rpd_request_id: 1, rpd_item_id: 'b', status: 'DIBATALKAN' },
    { rpd_request_id: 4, rpd_item_id: 'h', status: 'BELUM_DIBELI' },
  ]
  const groups = rpdPurchaseGroups(requests, purchases, '2')
  // Pending RPDs are left out; a no-longer-approved RPD stays visible because it already has purchases.
  assert.deepEqual(groups.map(group => group.request.id), [4, 3, 1])
  const first = groups.find(group => group.request.id === 1)
  assert.deepEqual({ itemCount: first.itemCount, estimatedTotal: first.estimatedTotal, purchaseCount: first.purchaseCount, purchasedCount: first.purchasedCount, missing: first.missing },
    { itemCount: 2, estimatedTotal: 2500, purchaseCount: 1, purchasedCount: 1, missing: 0 })
  const third = groups.find(group => group.request.id === 3)
  assert.equal(third.missing, 4)
  assert.equal(third.preview, 'Barang d, Barang e, Barang f, …')
  assert.equal(groups.find(group => group.request.id === 4).missing, 0)
})
