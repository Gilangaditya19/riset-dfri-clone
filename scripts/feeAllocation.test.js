import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleInvoices } from '../src/kwitanku/data/sampleInvoices.js';
import {
  allocateOtherFees,
  allocateOtherFeesPerInvoice,
  deleteReceiptItem,
  mergeInvoiceData,
  parseInvoiceData,
  prepareSingleSampleInvoice,
  removeInvoiceData,
  sumAllocatedItemFees,
  updateReceiptItem
} from '../src/kwitanku/utils/extractor.js';

const tokopedia = sampleInvoices[0];
const receipt = { ...parseInvoiceData(tokopedia.rawText, tokopedia.filename), ...tokopedia };
receipt.items = allocateOtherFees(receipt.items, receipt.otherFees, receipt.feeAllocationMethod);
const total = (items) => items.reduce((sum, item) => sum + item.total, 0);

test('Bagi Rata keeps the single Tokopedia sample fees off a manual row', () => {
  const sample = prepareSingleSampleInvoice(tokopedia);
  const manualItem = { qty: 1, basePrice: 100000, baseTotal: 100000, extraFee: 0, unitPrice: 100000, total: 100000 };
  const firstOnly = allocateOtherFeesPerInvoice([...sample.items, manualItem], 'first_item_only');
  const split = allocateOtherFeesPerInvoice(firstOnly, 'split_equal');

  assert.deepEqual(split.map(item => item.extraFee), [27439, 27439, 0]);
  assert.deepEqual(split[2], manualItem);
  assert.equal(total(split), sample.totalAmount + manualItem.total);

  const remaining = deleteReceiptItem(split, 0, 'split_equal');
  assert.deepEqual(remaining.map(item => item.extraFee), [54878, 0]);
  assert.deepEqual(remaining[1], manualItem);
});

test('deleting the only ESP32 sample item drops its fee and leaves the manual row unchanged', () => {
  const sample = prepareSingleSampleInvoice(sampleInvoices.find(invoice => invoice.id === 'tokopedia-single-item'));
  const manualItem = { qty: 1, basePrice: 7000, baseTotal: 7000, extraFee: 0, unitPrice: 7000, total: 7000 };
  const items = [...sample.items, manualItem];
  assert.equal(sumAllocatedItemFees(items), 25000);

  const remaining = deleteReceiptItem(items, 0, sample.feeAllocationMethod);
  assert.deepEqual(remaining, [manualItem]);
  assert.equal(total(remaining), 7000);
  assert.equal(sumAllocatedItemFees(remaining), 0);
});

test('changing the Fibocom quantity in Bagi Rata adds one base unit without multiplying fees', () => {
  const items = allocateOtherFeesPerInvoice(receipt.items, 'split_equal');
  assert.deepEqual(items, receipt.items);
  items[0] = updateReceiptItem(items[0], 'qty', 3);

  assert.equal(items[0].total, 837439);
  assert.equal(items[0].extraFee, 27439);
  assert.equal(total(items), 2584878);
  assert.equal(total(allocateOtherFeesPerInvoice(items, 'first_item_only')), 2584878);
});

test('deleting the first item reallocates the full invoice fee using the active mode', () => {
  const baseItems = [400000, 200000, 300000].map((baseTotal, index) => ({
    name: `Item ${index + 1}`, qty: 1, baseTotal
  }));
  for (const [method, expectedFees] of [
    ['split_equal', [15000, 15000]],
    ['first_item_only', [30000, 0]]
  ]) {
    for (const metadata of [{}, { invoiceIndex: 0, invoiceOtherFees: 30000 }]) {
      const items = allocateOtherFees(baseItems.map(item => ({ ...item, ...metadata })), 30000, method);
      const updated = deleteReceiptItem(items, 0, method);
      assert.deepEqual(updated.map(item => item.name), ['Item 2', 'Item 3']);
      assert.deepEqual(updated.map(item => item.extraFee), expectedFees);
      assert.equal(total(updated), 530000);
    }
  }
});

test('deleting an item does not reallocate fees across invoices', () => {
  const items = [0, 1, 0].map((invoiceIndex, index) => ({
    invoiceIndex, qty: 1, baseTotal: 100000, extraFee: 1000, total: 101000,
    customRekapValues: { note: `Item ${index + 1}` }
  }));
  const updated = deleteReceiptItem(items, 0, 'split_equal');
  assert.equal(updated[0], items[1]);
  assert.equal(updated[1].total, 102000);
  assert.deepEqual(updated[1].customRekapValues, items[2].customRekapValues);
});

test('displayed fees exclude an invoice after deleting its only item', () => {
  const bundle = mergeInvoiceData([
    { filename: 'invoice-a.pdf', totalAmount: 530000, items: [{ baseTotal: 200000, qty: 1 }, { baseTotal: 300000, qty: 1 }] },
    { filename: 'invoice-b.pdf', totalAmount: 110000, items: [{ baseTotal: 100000, qty: 1 }] }
  ]);
  for (const method of ['split_equal', 'first_item_only']) {
    const items = allocateOtherFeesPerInvoice(bundle.items, method);
    assert.equal(sumAllocatedItemFees(items), 40000);
    assert.equal(total(items), 640000);

    const updated = deleteReceiptItem(items, 2, method);
    assert.deepEqual(updated, items.slice(0, 2));
    assert.equal(total(updated), 530000);
    assert.equal(sumAllocatedItemFees(updated), 30000);
  }
});

test('switching fee modes preserves an edited base price and the entire invoice fee', () => {
  for (const data of [receipt, mergeInvoiceData([receipt])]) {
    const items = allocateOtherFeesPerInvoice(data.items, 'first_item_only');
    assert.equal(items[1].total, 1720000);
    items[1] = updateReceiptItem(items[1], 'total', 1600000);
    assert.equal(total(items), 2194878);

    const split = allocateOtherFeesPerInvoice(items, 'split_equal');
    assert.deepEqual(split.map((item) => item.extraFee), [27439, 27439]);
    assert.deepEqual(split.map((item) => item.total), [567439, 1627439]);
    assert.equal(total(split), 2194878);

    const restored = allocateOtherFeesPerInvoice(split, 'first_item_only');
    assert.deepEqual(restored.map((item) => item.extraFee), [54878, 0]);
    assert.deepEqual(restored.map((item) => item.total), [594878, 1600000]);
    assert.equal(total(restored), 2194878);

    split[1] = updateReceiptItem(split[1], 'total', 1527439);
    assert.equal(split[1].baseTotal, 1500000);
    assert.equal(allocateOtherFeesPerInvoice(split, 'first_item_only')[1].total, 1500000);
  }
});

test('removing an invoice keeps manual edits on either side of it and recalculates the receipt', () => {
  const invoices = ['INV-1', 'INV-2', 'INV-3'].map(invoiceNumber => ({ ...receipt, invoiceNumber }));
  const current = mergeInvoiceData(invoices);
  current.feeAllocationMethod = 'first_item_only';
  current.items = allocateOtherFeesPerInvoice(current.items, current.feeAllocationMethod);
  current.items[0] = updateReceiptItem(current.items[0], 'name', 'Renamed first invoice item');
  current.items[2] = updateReceiptItem(current.items[2], 'name', 'Removed invoice item');
  let edited = updateReceiptItem(current.items[5], 'qty', 3);
  edited = updateReceiptItem(edited, 'unit', 'Box');
  current.items[5] = updateReceiptItem(edited, 'total', 900000);

  const remaining = removeInvoiceData(current, [invoices[0], invoices[2]], 1);
  assert.equal(remaining.invoiceNumber, 'INV-1, INV-3');
  assert.equal(remaining.feeAllocationMethod, 'first_item_only');
  const expected = [current.items[0], current.items[1], current.items[4], current.items[5]];
  assert.deepEqual(remaining.items, expected.map((item, index) => ({
    ...item,
    id: `item-${index + 1}`,
    invoiceIndex: index < 2 ? 0 : 1
  })));
  assert.equal(remaining.totalAmount, total(expected));
  assert.equal(remaining.productDescription, expected.map(item => item.name).join(', '));

  const single = removeInvoiceData(remaining, [invoices[2]], 0);
  assert.equal(single.invoiceNumber, 'INV-3');
  assert.deepEqual(single.items.map(item => item.invoiceIndex), [0, 0]);
  assert.equal(single.items[1].qty, 3);
  assert.equal(single.items[1].unit, 'Box');
  assert.equal(single.items[1].total, 900000);
  assert.equal(single.totalAmount, total(expected.slice(2)));
});

test('removing another invoice does not restore a deleted row or count allocated fees twice', () => {
  const removed = { ...receipt, invoiceNumber: 'INV-REMOVED' };
  const current = mergeInvoiceData([removed, receipt]);
  current.feeAllocationMethod = 'first_item_only';
  current.items = allocateOtherFeesPerInvoice(
    current.items.filter(item => item.invoiceIndex !== 1 || item.invoiceItemIndex !== 0),
    current.feeAllocationMethod
  );
  const survivor = current.items.find(item => item.invoiceIndex === 1);
  assert.equal(survivor.extraFee, receipt.otherFees);

  const result = removeInvoiceData(current, [receipt], 0);
  assert.equal(result.items.reduce((fees, item) => fees + item.extraFee, 0), receipt.otherFees);
  assert.deepEqual(result.items.map(item => item.invoiceItemIndex), [1]);
  assert.equal(result.totalAmount, survivor.total);
});

test('removing an invoice keeps invoice-independent rows and includes them in the receipt total', () => {
  const retained = {
    invoiceNumber: 'INV-A',
    totalAmount: 182000,
    items: [{ id: 'item-1', name: 'Retained product', qty: 1, baseTotal: 182000 }]
  };
  const removed = { ...receipt, invoiceNumber: 'INV-B' };
  const current = mergeInvoiceData([retained, removed]);
  const manual = updateReceiptItem({
    id: 'item-12345', name: 'Manual freight entry', qty: 1, unit: 'Pcs', extraFee: 0
  }, 'total', 7000);
  current.items.push(manual);

  const result = removeInvoiceData(current, [retained], 1);
  assert.equal(result.totalAmount, 189000);
  assert.deepEqual(result.items.map(item => item.name), ['Retained product', manual.name]);
  assert.deepEqual(result.items[1], manual);
  assert.equal(result.productDescription, 'Retained product, Manual freight entry');
});
