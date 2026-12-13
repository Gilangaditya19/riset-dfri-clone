import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleInvoices } from '../src/kwitanku/data/sampleInvoices.js';
import { formatSampleInvoiceLabel } from '../src/kwitanku/utils/sampleInvoiceLabel.js';

test('Tokopedia sample labels distinguish invoices with the same prefix', () => {
  const twoItems = sampleInvoices.find(sample => sample.id === 'tokopedia-brin-cfc');
  const fourItems = sampleInvoices.find(sample => sample.id === 'tokopedia-multi-items');

  assert.equal(formatSampleInvoiceLabel(twoItems), '(58600000…000001)');
  assert.equal(formatSampleInvoiceLabel(fourItems), '(58600000…000002)');
});

test('sample labels show short invoice numbers in full and keep the bundle description', () => {
  const shopee = sampleInvoices.find(sample => sample.platform === 'Shopee');
  const bundle = sampleInvoices.find(sample => sample.isBundle);

  assert.equal(formatSampleInvoiceLabel(shopee), '(241026DEMO123)');
  assert.equal(formatSampleInvoiceLabel(bundle), '(2 Berkas Bundle)');
});
