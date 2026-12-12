import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateTax, findReceiptAmounts, parseRupiah } from '../src/kwitanku/utils/taxCalculator.js';

test('Indonesian currency parsing is strict and does not silently change malformed input', () => {
  for (const input of ['98.600.000', '98600000', 'Rp 98.600.000,-']) assert.equal(parseRupiah(input), 98600000);
  assert.equal(parseRupiah('Rp 1.234,50'), 1234.5);
  for (const input of ['', '-100', 'abc100', '1.23', '1,234,567', 'Infinity', '1e9', '1000000000000']) assert.equal(parseRupiah(input), null);
});

test('user receipt reconciles with the supplied tax invoice using DPP nilai lain, not full selling price', () => {
  const result = calculateTax('98.600.000');
  assert.equal(result.sellingPrice, 88828829);
  assert.equal(result.dpp, 81426426);
  assert.equal(result.ppn, 9771171);
  assert.equal(result.total, 98600000);
  assert.equal(result.sellingPrice + result.ppn, result.total);
});

test('before-tax input and full-DPP schemes use the selected base', () => {
  const result = calculateTax('1.000.000', { includesTax: false });
  assert.equal(result.sellingPrice, 1000000);
  assert.equal(result.dpp, 916667);
  assert.equal(result.ppn, 110000);
  assert.equal(result.total, 1110000);
  assert.equal(calculateTax(1120000, { scheme: 'standard' }).ppn, 120000);
  assert.equal(calculateTax(1110000, { scheme: 'legacy' }).dpp, 1000000);
  assert.equal(calculateTax(1000000, { scheme: 'standard', includesTax: false }).total, 1120000);
});

test('rounding stays balanced, and empty/invalid/unsafe amounts never produce results', () => {
  for (const includesTax of [true, false]) {
    for (const scheme of ['nonLuxury', 'standard', 'legacy']) {
      for (const input of [1, 5, 100.5, 1234567, 999999999999]) {
        const result = calculateTax(input, { includesTax, scheme });
        assert.equal(result.sellingPrice + result.ppn, result.total);
      }
    }
  }
  for (const input of [null, '', 0, -1, NaN, Infinity, 1e15, '-100']) assert.equal(calculateTax(input), null);
  assert.equal(calculateTax(1000, { scheme: 'unknown' }), null);
});

test('OCR picks the receipt amount over dates, stamp value, IDs and tax lines', () => {
  const receipt = 'Nomor: 024/KWT/UTS/IX/2026\nUang Sebesar: Sembilan Puluh Delapan Juta\nRp\n98.600.000\nBogor, 14 September 2026\nMETERAI 10.000';
  assert.equal(findReceiptAmounts(receipt)[0].amount, 98600000);
  const invoice = 'Barang Rp 150.000\nTotal Pembayaran Rp 111.000\nJumlah PPN 11.000\nNPWP 123.456.789\nTotal Pembayaran Rp 111.000';
  assert.equal(findReceiptAmounts(invoice)[0].amount, 111000);
  assert.equal(findReceiptAmounts(invoice).filter(c => c.amount === 111000).length, 1);
  assert.ok(!findReceiptAmounts(invoice).some(c => c.amount === 11000 || c.amount === 123456789));
  assert.deepEqual(findReceiptAmounts('Nomor 2026\nTanggal 14/09/2026\nTidak terbaca'), []);
  assert.deepEqual(findReceiptAmounts(''), []);
});

test('tax-inclusive total labels remain eligible while tax-only lines are excluded', () => {
  assert.equal(findReceiptAmounts('Subtotal Rp 100.000\nJumlah PPN Rp 11.000\nTotal termasuk PPN Rp 111.000')[0].amount, 111000);
  assert.equal(findReceiptAmounts('Total termasuk pajak Rp 111.000')[0].amount, 111000);
  assert.deepEqual(findReceiptAmounts('Total PPN Rp 11.000'), []);
});

test('grand total wins over cash tendered and change, including split payment fields', () => {
  const receipt = 'GRAND TOTAL Rp111.000\nTOTAL TUNAI Rp150.000\nKEMBALIAN Rp39.000';
  assert.deepEqual(findReceiptAmounts(receipt).map(c => c.amount), [111000]);
  for (const label of ['TOTAL TUNAI', 'TOTAL CASH', 'BAYAR', 'DIBAYAR', 'PAID', 'PAYMENT', 'CASH TENDERED', 'KEMBALIAN', 'CHANGE', 'UANG DITERIMA']) {
    assert.deepEqual(findReceiptAmounts(`${label} Rp150.000`), []);
    assert.deepEqual(findReceiptAmounts(`TOTAL Rp111.000\n${label}\nRp150.000`).map(c => c.amount), [111000]);
  }
  assert.equal(findReceiptAmounts('Grand Total Rp111.000\nTotal Rp150.000')[0].amount, 111000);
  for (const label of ['TOTAL BAYAR', 'TOTAL PEMBAYARAN', 'JUMLAH BAYAR']) {
    assert.equal(findReceiptAmounts(`${label} Rp111.000\nTUNAI Rp150.000`)[0].amount, 111000);
  }
});

test('large kwitansi nominal remains readable alongside tendered and stamp amounts', () => {
  const receipt = 'Nomor: 024/KWT/UTS/IX/2026\nUang Sebesar: Sembilan Puluh Delapan Juta\nRp\n98.600.000\nBogor, 14 September 2026\nMETERAI 10.000\nTOTAL TUNAI Rp100.000.000\nKEMBALIAN Rp1.400.000';
  assert.equal(findReceiptAmounts(receipt)[0].amount, 98600000);
  assert.ok(!findReceiptAmounts(receipt).some(c => c.amount === 100000000 || c.amount === 1400000));
});

test('payable totals remain preferred over item prices without accepting cash fields', () => {
  const labels = ['TOTAL TAGIHAN', 'AMOUNT DUE'];
  for (const prefix of ['TOTAL', 'JUMLAH']) {
    for (const modifier of ['', 'YANG HARUS ']) {
      for (const payment of ['DIBAYAR', 'BAYAR', 'PEMBAYARAN', 'PAYMENT']) {
        labels.push(`${prefix} ${modifier}${payment}`);
      }
    }
  }
  for (const label of labels) {
    for (const separator of [' ', '\n']) {
      const receipt = `Barang Rp200.000\n${label}${separator}Rp111.000\nTOTAL TUNAI Rp150.000\nTOTAL CASH Rp150.000\nKEMBALIAN Rp39.000\nBAYAR Rp150.000\nCASH Rp150.000`;
      assert.equal(findReceiptAmounts(receipt)[0].amount, 111000, label);
      assert.deepEqual(findReceiptAmounts(`${label}`), []);
      assert.deepEqual(findReceiptAmounts(`${label} RpINVALID`), []);
      assert.deepEqual(findReceiptAmounts(`${label} CASH Rp150.000`), []);
    }
  }
});

test('a total label does not elevate adjacent cash or item amounts', () => {
  assert.equal(findReceiptAmounts('Grand Total Rp 111.000\nTunai Rp 200.000')[0].amount, 111000);
  assert.equal(findReceiptAmounts('Grand Total Rp 111.000\n200.000')[0].amount, 111000);
  assert.equal(findReceiptAmounts('Grand Total\nRp 111.000\nTunai Rp 200.000')[0].amount, 111000);
});

test('percentage annotations cannot become receipt amounts or block a split total', () => {
  assert.equal(findReceiptAmounts('Grand Total (termasuk PPN 11%)\nRp 111.000\nTunai Rp 200.000')[0].amount, 111000);
  assert.equal(findReceiptAmounts('Grand Total (termasuk PPN 11 %) Rp 111.000')[0].amount, 111000);
  assert.deepEqual(findReceiptAmounts('Grand Total (termasuk PPN 11%)'), []);
});

test('split total fields accept punctuation before their currency amount', () => {
  for (const prefix of [': ', '= ', ':']) {
    assert.equal(findReceiptAmounts(`Grand Total\n${prefix}Rp 111.000\nTunai Rp 200.000`)[0].amount, 111000);
  }
});

test('real counter receipt OCR prefers the payable total and never includes item quantities', () => {
  const text = 'TOKO MAKMUR ATK\n\nSTRUK PEMBELIAN\n\nNo. Transaksi: TRX-73162\n\nTanggal: 22/04/2026\n\nKertas A4\n\n2 x Rp35.000 Rp70.000\nPulpen Biru\n\n4 x Rp7.500 Rp30.000\nSubtotal Produk Rp100.000\nBiaya Layanan Rp8.000\nTotal Pembayaran Rp108.000\nTERIMA KASIH\n';
  const candidates = findReceiptAmounts(text);
  assert.equal(candidates[0].amount, 108000);
  assert.ok(!candidates.some(c => c.amount === 2 || c.amount === 4));
});

test('Shopee order totals skip the product count but retain the monetary amounts', () => {
  const receipt = 'Subtotal Pesanan Rp175.000\nOngkos Kirim Rp10.000\nTotal Pesanan (2 produk) Rp185.000';
  assert.deepEqual(findReceiptAmounts(receipt).map(c => c.amount), [185000, 175000, 10000]);
  assert.deepEqual(findReceiptAmounts('Total Pesanan ( 12 PRODUK ) Rp2').map(c => c.amount), [2]);
});

test('a product count label excludes its count without hiding receipt amounts', () => {
  const receipt = 'Kabel USB Rp100.000\nAdaptor HDMI Rp75.000\nOngkos Kirim Rp10.000\nTotal Rp185.000 Produk: 2';
  assert.deepEqual(findReceiptAmounts(receipt).map(c => c.amount), [185000, 100000, 75000, 10000]);
  assert.deepEqual(findReceiptAmounts('Total 185.000 PRODUK :12').map(c => c.amount), [185000]);
  assert.deepEqual(findReceiptAmounts('Total Rp185.000 Produk: Rp2').map(c => c.amount), [185000, 2]);
  assert.deepEqual(findReceiptAmounts('Total Rp185.000 Produk A').map(c => c.amount), [185000]);
  assert.deepEqual(findReceiptAmounts('Total 185.000 Produk: Baterai').map(c => c.amount), [185000]);
});

test('quantity markers and currency elsewhere on a line cannot turn counts into amounts', () => {
  for (const quantity of ['2 x', '4 x', '4x', 'x4', 'x 4', '4 ×', '×4', '4 pcs', '4 buah', '4 unit', '4 lembar', '4 pak', '4 pack', '4 box', '4 lusin', '4 produk']) {
    for (const label of ['', 'Total ']) {
      const candidates = findReceiptAmounts(`${label}${quantity} Rp7.500 Rp30.000`);
      assert.ok(candidates.length > 0);
      assert.ok(!candidates.some(c => c.amount === 2 || c.amount === 4), quantity);
    }
    assert.deepEqual(findReceiptAmounts(quantity), []);
  }
  assert.deepEqual(findReceiptAmounts('4 item Rp30.000').map(c => c.amount), [30000]);
  assert.deepEqual(findReceiptAmounts('4 pcs RpINVALID'), []);
  assert.equal(findReceiptAmounts('Rp4')[0].amount, 4);
  assert.equal(findReceiptAmounts('Total Rp4')[0].amount, 4);
});

test('a standalone parenthesized amount inherits its currency without elevating quantities', () => {
  for (const amount of ['(98.600.000,-)', '(98.600.000)', '( 98.600.000,- )']) {
    const candidates = findReceiptAmounts(`Rp\n${amount}\nMETERAI Rp10.000`);
    assert.equal(candidates[0].amount, 98600000);
    assert.equal(candidates[0].score, 50);
  }
  assert.deepEqual(findReceiptAmounts('Rp\n(4 pcs)\n(4 x)'), []);
  assert.deepEqual(findReceiptAmounts('Rp\n(invalid)'), []);
  assert.deepEqual(findReceiptAmounts('Rp\n()'), []);
});
