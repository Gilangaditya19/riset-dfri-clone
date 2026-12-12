import assert from 'node:assert/strict';
import { isReceiptDownloaded } from '../src/kwitanku/utils/downloadState.js';

const receipt = {
  invoiceNumber: 'INV-001',
  feeAllocationMethod: 'split_equal',
  items: [{ name: 'Product', amount: 100 }]
};
const downloaded = { receiptData: receipt };

assert.equal(isReceiptDownloaded(null, null), false);
assert.equal(isReceiptDownloaded(undefined, undefined), false);
assert.equal(isReceiptDownloaded(receipt, null), false);
assert.equal(isReceiptDownloaded(receipt, downloaded), true);

for (const changed of [
  { ...receipt, feeAllocationMethod: 'first_item_only' },
  { ...receipt, invoiceNumber: 'INV-002' },
  { ...receipt, omittedRekapColumns: ['transactionDate'] },
  { ...receipt, customRekapColumns: [{ id: 'location', label: 'Lokasi' }] },
  { ...receipt, items: [{ name: 'Edited product', amount: 200 }] },
  { ...receipt, newField: 'Any future receipt field' },
  {},
  null
]) {
  assert.equal(isReceiptDownloaded(changed, downloaded), false);
  if (changed) assert.equal(isReceiptDownloaded(changed, { ...downloaded, receiptData: changed }), true);
}

const withoutDate = { ...receipt, omittedRekapColumns: ['transactionDate'] };
assert.equal(isReceiptDownloaded({ ...withoutDate, omittedRekapColumns: [] }, { ...downloaded, receiptData: withoutDate }), false);

const cancelled = { ...receipt, items: [{ ...receipt.items[0], cancelled: true }] };
const withReason = { ...cancelled, items: [{ ...cancelled.items[0], cancellationReason: 'Stok habis' }] };
assert.equal(isReceiptDownloaded(cancelled, downloaded), false);
assert.equal(isReceiptDownloaded(withReason, { ...downloaded, receiptData: cancelled }), false);

// A failed download never records a receipt; a late download only records its input.
assert.equal(isReceiptDownloaded(receipt, null), false);
const editedWhileDownloading = { ...receipt, invoiceNumber: 'INV-003' };
assert.equal(isReceiptDownloaded(editedWhileDownloading, downloaded), false);

console.log('Download state regressions passed: initial, success, fee mode, edits, removal, re-download, failure, and stale completion.');
