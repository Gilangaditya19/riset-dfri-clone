import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractPdfPageText, isInvoiceReconciled, mergeInvoiceData, parseInvoiceData, recognizeInvoiceImage, recognizeInvoicePhoto } from '../src/kwitanku/utils/extractor.js';
import { makeShopeePdfPage, maskerPage, maskerTitle } from './fixtures/shopee-masker-text.js';
import { cancelledShopeeOcr, cancelledShopeePdfText } from './fixtures/shopee-cancelled-text.js';
import { calculateReceiptRekap } from '../src/kwitanku/utils/rekap.js';

const pdfStyleMultiItem = `
INVOICE
No. Invoice: 251026ABCDEFGH
Tanggal: 26 Oktober 2026
Penjual: Mitra Elektro Robotika
Pembeli: Unit Riset Demo

No. Produk Variasi Harga Kuantitas Subtotal
1
Sensor Suhu Kelembaban BME280
High Precision
I2C Rp55.000 5 Rp275.000
2
Modul Step Down DC-DC LM2596 Adjustable
Voltage Regulator
5V
Rp12.000 10 Rp120.000
3
Kabel Jumper Dupont 40 Pin Male to
Female
20cm Rp10.000 8 Rp80.000
Subtotal Pesanan Rp475.000
Ongkos Kirim Rp12.000
Biaya Layanan Rp3.000
Total Pembayaran Rp490.000
`.trim();

const ocrStyleMultiItem = `
INVOICE
No. Invoice: 251026ABCDEFGH
Tanggal: 26 Oktober 2026
Penjual: Mitra Elektro Robotika
Pembeli: Unit Riset Demo
No. Produk Variasi Harga Kuantitas Subtotal
Sensor Suhu Kelembaban BME280
1 High Precision I2C Rp55.000 5 Rp275.000
2 Modul Step Down DC-DC LM2596 Adjustable 5V Rp 12.000 10 Rp 120.000
Voltage Regulator
3 Kabel Jumper Dupont 40 Pin Male to Female 20cm Rp10.000 8 Rp80.000
Subtotal Pesanan Rp475.000
Ongkos Kirim Rp12.000
Biaya Layanan Rp3.000
Total Pembayaran Rp490.000
`.trim();

const singleItem = `
INVOICE
No. Invoice: 251027SINGLE01
Tanggal: 27 Oktober 2026
Penjual: Toko Sensor Bandung
Pembeli: Unit Riset Demo
No. Produk Variasi Harga Produk Kuantitas Subtotal
1 ESP32-WROOM-32D Development Board WiFi
BLE
Variasi: 38 Pin
Rp120.000 3 Rp360.000
Subtotal Pesanan Rp360.000
Ongkos Kirim Rp20.000
Biaya Layanan Rp5.000
Total Pembayaran Rp385.000
`.trim();

const splitHeaderNumericVariations = `
INVOICE
No. Invoice: 251026ABCDEFGH
Tanggal: 26 Oktober 2026
Penjual: Mitra Elektro Robotika
Pembeli: Unit Riset Demo
No. Produk Variasi
Harga Kuantitas Subtotal
1 Sol Karet Sepatu 42 500 8 4.000
2 Baut Stainless M4 10 1.000 12 Rp12.000
Subtotal Pesanan Rp16.000
Ongkos Kirim Rp8.000
Biaya Layanan Rp2.000
Total Pembayaran Rp26.000
`.trim();

function assertShopeeInvoice(text, expectedItems, subtotalProducts, otherFees, totalAmount) {
  const parsed = parseInvoiceData(text, 'Invoice_Shopee.pdf');
  assert.equal(parsed.platform, 'Shopee');
  assert.deepEqual(parsed.items.map(item => [item.name, item.qty, item.basePrice, item.baseTotal]), expectedItems);
  assert.ok(parsed.items.every(item => !item.isFallback));
  assert.equal(parsed.subtotalProducts, subtotalProducts);
  assert.equal(parsed.otherFees, otherFees);
  assert.equal(parsed.totalAmount, totalAmount);
  assert.equal(isInvoiceReconciled(parsed), true);
  assert.equal(isInvoiceReconciled(mergeInvoiceData([parsed])), true);
  return parsed;
}

for (const [format, text] of [['OCR', cancelledShopeeOcr], ['PDF text', cancelledShopeePdfText]]) {
  test(`Shopee cancellation ${format} extracts the order and marks the refunded row`, () => {
    const parsed = assertShopeeInvoice(text, [
      ['Seng Talang Galvalum anti karat Tinggi 60 cm tebal 0,25 per Meter', 3, 34450, 103350]
    ], 103350, 8500, 111850);
    assert.equal(parsed.invoiceNumber, '261014JDM03D56');
    assert.equal(parsed.transactionDate, '16/10/2026');
    assert.equal(parsed.sellerName, 'Toko Material Demo');
    assert.equal(parsed.shippingFee, 6500);
    assert.equal(parsed.serviceFee, 2000);
    assert.equal(parsed.items[0].cancelled, true);
    assert.equal(parsed.items[0].fullName, parsed.items[0].name);
    assert.equal(parsed.items[0].cancellationReason, 'Penjual tidak mengatur pengiriman tepat waktu');
    assert.equal(calculateReceiptRekap(mergeInvoiceData([parsed])).refundNote, 'Jumlah yang di refund Rp.111.850,-');
  });
}

test('Shopee cancellation OCR keeps the scan with reconciled prices', async () => {
  const wrongPrice = cancelledShopeeOcr.replace('Rp34.450', 'Rp34.460');
  for (const [first, retry] of [[cancelledShopeeOcr, wrongPrice], [wrongPrice, cancelledShopeeOcr]]) {
    const scans = [
      { data: { text: first } },
      { data: { text: retry, lines: retry.split('\n').map(text => ({ text, bbox: { x0: 100, x1: 200 } })) } }
    ];
    const worker = {
      recognize: async () => scans.shift(),
      setParameters: async () => {}
    };
    const result = await recognizeInvoiceImage(worker, { SPARSE_TEXT: '11', SINGLE_BLOCK: '6' }, null, async () => null);
    const parsed = parseInvoiceData(result);
    assert.equal(parsed.items.length, 1);
    assert.equal(parsed.items[0].basePrice, 34450);
    assert.equal(calculateReceiptRekap(parsed).refundNote, 'Jumlah yang di refund Rp.111.850,-');
  }
});

test('Shopee photo checks the original when enlargement hides a cancellation marker', async () => {
  const original = { name: 'Shopee-cancelled.png' };
  const enlarged = {};
  const sparse = {};
  const missingMarker = cancelledShopeeOcr.replace('Pengembalian Dana Selesai', 'Pengembalian Oana Selesai');
  const images = [];
  const worker = {
    async recognize(image) {
      images.push(image);
      const text = image === original ? cancelledShopeeOcr : missingMarker;
      const lines = text.split('\n').map(text => ({ text, bbox: { x0: 100, x1: 200 }, words: [] }));
      return { data: { text, lines } };
    },
    setParameters: async () => {}
  };

  const text = await recognizeInvoicePhoto(worker, { SPARSE_TEXT: '11', SINGLE_BLOCK: '6' }, enlarged, original, async () => sparse);
  assert.deepEqual(images, [enlarged, original, sparse]);
  const parsed = parseInvoiceData(text, original.name);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].cancelled, true);
  assert.equal(calculateReceiptRekap(mergeInvoiceData([parsed])).refundNote, 'Jumlah yang di refund Rp.111.850,-');
});

test('Shopee cancellation normalizes OCR letter substitutions before reading amounts', () => {
  for (const fixture of [cancelledShopeeOcr, cancelledShopeePdfText]) {
    const text = fixture.replace(/(Jumlah Pengembalian Dana\s+)Rp111\.850/, '$1Rp l11.850');
    const parsed = assertShopeeInvoice(text, [
      ['Seng Talang Galvalum anti karat Tinggi 60 cm tebal 0,25 per Meter', 3, 34450, 103350]
    ], 103350, 8500, 111850);
    assert.equal(calculateReceiptRekap(parsed).refundNote, 'Jumlah yang di refund Rp.111.850,-');
  }
});

test('Shopee cancellation recovers OCR punctuation in the order number', () => {
  for (const [ocr, expected] of [
    ['261014)DM03D56¢', '261014JDM03D56'],
    ['261014JD|03D56¢', '261014JDI03D56']
  ]) {
    const text = cancelledShopeeOcr.replace('261014JDM03D56¢', ocr);
    const parsed = parseInvoiceData(text);
    assert.equal(parsed.invoiceNumber, expected);
    assert.equal(parsed.items[0].cancelled, true);
  }
});

test('Shopee cancellation strips labeled variations without truncating wrapped product titles', () => {
  const text = cancelledShopeePdfText
    .replace('anti karat Tinggi', 'anti karat\nTinggi')
    .replace('\n1 Meter\n', '\nVariasi: 1 Meter\n');
  const parsed = assertShopeeInvoice(text, [
    ['Seng Talang Galvalum anti karat Tinggi 60 cm tebal 0,25 per Meter', 3, 34450, 103350]
  ], 103350, 8500, 111850);
  assert.equal(parsed.items[0].cancelled, true);
});

test('Shopee cancellation distinguishes product dimensions from the purchase quantity', () => {
  for (const separator of ['\n', ' ']) {
    const text = cancelledShopeePdfText.replace(/Seng Talang[^\n]+\n1 Meter\nx3/, `Baut Stainless M6 x 30 mm${separator}x3`);
    assertShopeeInvoice(text, [['Baut Stainless M6 x 30 mm', 3, 34450, 103350]], 103350, 8500, 111850);
  }
});

test('Shopee cancellation keeps spaced inline quantities in a multi-item order', () => {
  const text = cancelledShopeePdfText
    .replace(/Seng Talang[^\n]+\n1 Meter\nx3 Rp34\.450/, 'Baut Stainless M6 x 30 mm x 3 Rp34.450\nRing Stainless x 2 Rp10.000')
    .replace('Rp103.350', 'Rp123.350')
    .replaceAll('Rp111.850', 'Rp131.850');
  const parsed = assertShopeeInvoice(text, [
    ['Baut Stainless M6 x 30 mm', 3, 34450, 103350],
    ['Ring Stainless', 2, 10000, 20000]
  ], 123350, 8500, 131850);
  assert.equal(calculateReceiptRekap(parsed).refundNote, 'Jumlah yang di refund Rp.131.850,-');
});

test('Shopee cancellation keeps quantities on the same line as labelled variations', () => {
  const text = cancelledShopeePdfText
    .replace(/Seng Talang[^\n]+\n1 Meter\nx3 Rp34\.450/, 'Baut Stainless M6 x 30 mm\nVariasi: Hitam x3 Rp34.450\nRing Stainless\nVariasi: Putih x 2 Rp10.000')
    .replace('Rp103.350', 'Rp123.350')
    .replaceAll('Rp111.850', 'Rp131.850');
  const parsed = assertShopeeInvoice(text, [
    ['Baut Stainless M6 x 30 mm', 3, 34450, 103350],
    ['Ring Stainless', 2, 10000, 20000]
  ], 123350, 8500, 131850);
  assert.equal(calculateReceiptRekap(parsed).refundNote, 'Jumlah yang di refund Rp.131.850,-');
});

test('Shopee cancellation keeps dimensions at the end of a product name', () => {
  for (const [name, suffix] of [
    ['Panel 40 x 60', '\nx3 Rp34.450'],
    ['Plastik 20 x 30', '\nx3 Rp34.450'],
    ['Plastik 20 x 30', ' Rp34.450\nx3'],
    ['Plastik 20 x 30', ' Rp34.450'],
    ['Plastik 20 x 3', '\nx3 Rp34.450']
  ]) {
    const product = name + suffix;
    const text = cancelledShopeePdfText.replace(/Seng Talang[^\n]+\n1 Meter\nx3 Rp34\.450/, product);
    const parsed = assertShopeeInvoice(text, [[name, 3, 34450, 103350]], 103350, 8500, 111850);
    assert.equal(calculateReceiptRekap(parsed).refundNote, 'Jumlah yang di refund Rp.111.850,-');
  }
});

test('Shopee cancellation uses the subtotal to distinguish inline quantities from dimensions', () => {
  const text = cancelledShopeePdfText
    .replace(/Seng Talang[^\n]+\n1 Meter\nx3 Rp34\.450/, 'Plastik 20 x 30 Rp34.450\nRing Stainless x 2 Rp10.000')
    .replace('Rp103.350', 'Rp54.450')
    .replaceAll('Rp111.850', 'Rp62.950');
  const parsed = assertShopeeInvoice(text, [
    ['Plastik 20 x 30', 1, 34450, 34450],
    ['Ring Stainless', 2, 10000, 20000]
  ], 54450, 8500, 62950);
  assert.equal(calculateReceiptRekap(parsed).refundNote, 'Jumlah yang di refund Rp.62.950,-');
});

test('Shopee cancellation reconciles a 22-item order without enumerating inline quantity combinations', () => {
  const items = Array.from({ length: 22 }, (_, index) => {
    const price = 2 ** (index + 1);
    return [`Panel ${index + 1}`, 2, price, 2 * price];
  });
  const subtotal = items.reduce((sum, item) => sum + item[3], 0);
  const total = subtotal + 8500;
  const text = cancelledShopeePdfText
    .replace(/Seng Talang[^\n]+\n1 Meter\nx3 Rp34\.450/, items.map(([name, qty, price]) => `${name} x ${qty} Rp${price}`).join('\n'))
    .replace('Rp103.350', `Rp${subtotal}`)
    .replaceAll('Rp111.850', `Rp${total}`);
  const start = performance.now();
  const parsed = assertShopeeInvoice(text, items, subtotal, 8500, total);
  assert.ok(parsed.items.every(item => item.cancelled));
  const inconsistent = text.replace(`Subtotal Produk Rp${subtotal}`, `Subtotal Produk Rp${subtotal - items.at(-1)[2] + 1}`);
  assert.ok(parseInvoiceData(inconsistent).items.every(item => !item.cancelled));
  assert.ok(performance.now() - start < 1000, 'refund quantity reconciliation should finish within 1 second');
});

test('Shopee cancellation reconciles the 16 mixed rows from many-mixed-items.pdf', () => {
  const prices = [5167, 10423, 37331, 81729, 15519, 62611, 38653, 90289,
    43121, 50507, 77711, 33061, 141991, 13973, 28567, 20117];
  const rows = prices.map((price, index) => index === 0
    ? `Panel 40 x 60 Rp${price}`
    : `Perlengkapan ${index + 1} x 2 Rp${price}`);
  const text = cancelledShopeePdfText
    .replace(/Seng Talang[^\n]+\n1 Meter\nx3 Rp34\.450/, rows.join('\n'))
    .replace('Rp103.350', 'Rp1496373')
    .replaceAll('Rp111.850', 'Rp1504873');
  const expected = prices.map((price, index) => index === 0
    ? ['Panel 40 x 60', 1, price, price]
    : [`Perlengkapan ${index + 1}`, 2, price, 2 * price]);
  const parsed = assertShopeeInvoice(text, expected, 1496373, 8500, 1504873);
  assert.ok(parsed.items.every(item => item.cancelled));
  assert.equal(calculateReceiptRekap(parsed).refundNote, 'Jumlah yang di refund Rp.1.504.873,-');
});

test('Shopee cancellation distinguishes mixed dimensions and quantities across 30 rows', () => {
  const items = Array.from({ length: 30 }, (_, index) => {
    const price = 2 ** index;
    return [`Panel ${index + 1}${index % 2 ? '' : ' x 2'}`, index % 2 ? 2 : 1, price, index % 2 ? 2 * price : price];
  });
  const subtotal = items.reduce((sum, item) => sum + item[3], 0);
  const total = subtotal + 8500;
  const rows = items.map((item, index) => `Panel ${index + 1} x 2 Rp${item[2]}`);
  const text = cancelledShopeePdfText
    .replace(/Seng Talang[^\n]+\n1 Meter\nx3 Rp34\.450/, rows.join('\n'))
    .replace('Rp103.350', `Rp${subtotal}`)
    .replaceAll('Rp111.850', `Rp${total}`);
  const parsed = assertShopeeInvoice(text, items, subtotal, 8500, total);
  assert.ok(parsed.items.every(item => item.cancelled));
});

test('Shopee cancellation reconciles 40 items with both inline and separate quantities', () => {
  const items = Array.from({ length: 40 }, (_, index) => {
    const price = index < 14 ? 2 ** index : 32768;
    const qty = index < 14 && index % 2 === 0 ? 1 : 2;
    const name = `Panel ${index + 1}${qty === 1 ? ' x 2' : ''}`;
    return [name, qty, price, qty * price];
  });
  const subtotal = items.reduce((sum, item) => sum + item[3], 0);
  const total = subtotal + 8500;
  const rows = items.map((item, index) => `Panel ${index + 1}${index < 36 ? ' ' : '\n'}x 2 Rp${item[2]}`);
  const text = cancelledShopeePdfText
    .replace(/Seng Talang[^\n]+\n1 Meter\nx3 Rp34\.450/, rows.join('\n'))
    .replace('Rp103.350', `Rp${subtotal}`)
    .replaceAll('Rp111.850', `Rp${total}`);
  const parsed = assertShopeeInvoice(text, items, subtotal, 8500, total);
  assert.ok(parsed.items.every(item => item.cancelled));
  assert.ok(calculateReceiptRekap(parsed).refundNote);
});

test('Shopee partial refund does not mark the entire order as refunded', () => {
  const text = cancelledShopeePdfText.replace('Jumlah Pengembalian Dana Rp111.850', 'Jumlah Pengembalian Dana Rp34.450');
  const parsed = parseInvoiceData(text);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].cancelled, false);
  assert.equal(calculateReceiptRekap(parsed).refundNote, null);
});

test('pdfjs-style multi-item Shopee table extracts every product row', () => {
  const parsed = assertShopeeInvoice(pdfStyleMultiItem, [
    ['Sensor Suhu Kelembaban BME280 High Precision - I2C', 5, 55000, 275000],
    ['Modul Step Down DC-DC LM2596 Adjustable Voltage Regulator 5V', 10, 12000, 120000],
    ['Kabel Jumper Dupont 40 Pin Male to Female - 20cm', 8, 10000, 80000]
  ], 475000, 15000, 490000);
  assert.equal(parsed.invoiceNumber, '251026ABCDEFGH');
  assert.equal(parsed.sellerName, 'Mitra Elektro Robotika');
});

test('OCR-style multi-item Shopee table extracts dense and wrapped rows', () => {
  assertShopeeInvoice(ocrStyleMultiItem, [
    ['Sensor Suhu Kelembaban BME280 High Precision I2C', 5, 55000, 275000],
    ['Modul Step Down DC-DC LM2596 Adjustable 5V Voltage Regulator', 10, 12000, 120000],
    ['Kabel Jumper Dupont 40 Pin Male to Female 20cm', 8, 10000, 80000]
  ], 475000, 15000, 490000);
});

test('single-item Shopee table remains extractable and reconciled', () => {
  const parsed = assertShopeeInvoice(singleItem, [
    ['ESP32-WROOM-32D Development Board WiFi BLE', 3, 120000, 360000]
  ], 360000, 25000, 385000);
  assert.equal(parsed.invoiceNumber, '251027SINGLE01');
  assert.equal(parsed.sellerName, 'Toko Sensor Bandung');
});

test('Shopee uses the full product title without labeled variations', () => {
  const title = maskerTitle;
  const table = `Shopee
No. Produk Variasi Harga Produk Kuantitas Subtotal
1 ${title.replace('Masker Harga', 'Masker\nHarga')} Variasi: Putih, 1 Box Rp150.000 2 Rp300.000
Subtotal Pesanan Rp300.000`;
  const screenshot = `Shopee
Rincian Pesanan
Nama Toko: Toko Alat Kesehatan
${title} Variasi: Putih, 1 Box
Rp150.000 x2
Total Pesanan (1 produk) Rp300.000`;
  const unnumbered = `Shopee
Info Produk
${title}
Variasi: Putih, 1 Box
Rp150.000 2 Rp300.000
Subtotal Pesanan Rp300.000`;
  for (const text of [table, screenshot, unnumbered]) {
    const parsed = assertShopeeInvoice(text, [[title, 2, 150000, 300000]], 300000, 0, 300000);
    assert.equal(mergeInvoiceData([parsed]).productDescription, title);
  }
});

test('Shopee PDF extracts the product column and rejoins words without including the footer', async () => {
  const text = await extractPdfPageText(maskerPage, async () => ({ info: { Creator: 'wkhtmltopdf 0.12.4' } }));
  assert.match(text, /Nota Pesanan\n\[redacted footer\]/);
  const parsed = assertShopeeInvoice(text, [[maskerTitle, 4, 432000, 1728000]], 1728000, 17500, 1745500);
  assert.equal(mergeInvoiceData([parsed]).productDescription, maskerTitle);
});

test('Shopee PDF preserves word boundaries when wrapped spaces are not drawn', async () => {
  for (const [fragments, glyphText, title] of [
    [[['Apple iPhone 15', 165], ['Pro', 20]], 'Apple iPhone 15Pro', 'Apple iPhone 15 Pro'],
    [[['Motor spare', 70], ['parts', 25]], 'Motor spareparts', 'Motor spare parts'],
    [[['Replacement motor spare', 165], ['parts', 25]], 'Replacement motor spare parts', 'Replacement motor spare parts']
  ]) {
    const text = await extractPdfPageText(makeShopeePdfPage(fragments, glyphText), async () => ({ info: { Creator: 'wkhtmltopdf' } }));
    assertShopeeInvoice(text, [[title, 4, 432000, 1728000]], 1728000, 17500, 1745500);
  }
});

test('Shopee PDF rejoins hyphenated model numbers without removing drawn spaces', async () => {
  const fragments = [['Modem Fibocom L850-', 165], ['GL', 15]];
  for (const title of ['Modem Fibocom L850-GL', 'Modem Fibocom L850- GL']) {
    const text = await extractPdfPageText(makeShopeePdfPage(fragments, title), async () => ({ info: { Creator: 'wkhtmltopdf' } }));
    assertShopeeInvoice(text, [[title, 4, 432000, 1728000]], 1728000, 17500, 1745500);
  }
});

test('Shopee keeps paid two-character names after removing variations', () => {
  const table = `Shopee
No. Produk Variasi Harga Kuantitas Subtotal
1 TV Variasi: 32 Inch Rp100.000 1 Rp100.000
2 Kabel Rp20.000 1 Rp20.000
Subtotal Pesanan Rp120.000
Total Pembayaran Rp120.000`;
  const screenshot = `Shopee
Rincian Pesanan
AC
Variasi: Putih
Rp100.000 x1
Kabel
Rp20.000 x1
Total Pesanan (2 produk) Rp120.000`;
  const unnumbered = `Shopee
Info Produk
TV
Variasi: Putih
Rp100.000 1 Rp100.000
Kabel
Rp20.000 1 Rp20.000
Subtotal Pesanan Rp120.000`;
  for (const [text, shortName] of [[table, 'TV'], [screenshot, 'AC'], [unnumbered, 'TV']]) {
    assertShopeeInvoice(text, [[shortName, 1, 100000, 100000], ['Kabel', 1, 20000, 20000]], 120000, 0, 120000);
  }
});

test('split headers and numeric variations survive currency-less OCR amounts', () => {
  assertShopeeInvoice(splitHeaderNumericVariations, [
    ['Sol Karet Sepatu 42', 8, 500, 4000],
    ['Baut Stainless M4 10', 12, 1000, 12000]
  ], 16000, 10000, 26000);
});

test('Shopee PDF keeps standalone quantities and accepts reordered amount columns', () => {
  assertShopeeInvoice(`Shopee
No. Produk Variasi Harga
Kuantitas
Subtotal
1 Kabel Data USB
Rp50.000
2
Rp100.000
2 Adaptor HDMI
Rp25.000
Rp75.000
3
3 Konektor SMA Rp100.000 4 Rp25.000
4 Kabel LAN Rp20.000 Rp100.000
Subtotal Pesanan Rp375.000`, [
    ['Kabel Data USB', 2, 50000, 100000],
    ['Adaptor HDMI', 3, 25000, 75000],
    ['Konektor SMA', 4, 25000, 100000],
    ['Kabel LAN', 5, 20000, 100000]
  ], 375000, 0, 375000);
});

test('Shopee compares decimal prices and subtotals for reordered and inferred quantities', () => {
  for (const [header, amounts] of [
    ['Harga Kuantitas Subtotal', 'Rp999,99 Rp2999,97 3'],
    ['Harga Kuantitas Subtotal', 'Rp2999,97 3 Rp999,99'],
    ['Kuantitas Harga Subtotal', '3 Rp999,99 Rp2999,97'],
    ['Harga Kuantitas Subtotal', 'Rp999,99 Rp2999,97']
  ]) {
    const parsed = assertShopeeInvoice(`Shopee
No. Produk Variasi ${header}
1 Kabel Data ${amounts}
2 Sensor Listrik Rp1000 1 Rp1000
Subtotal Pesanan Rp3999,97
Total Pembayaran Rp3999,97`, [
      ['Kabel Data', 3, 999.99, 2999.97],
      ['Sensor Listrik', 1, 1000, 1000]
    ], 3999.97, 0, 3999.97);
    assert.deepEqual(parsed.items.map(item => item.extraFee), [0, 0]);
  }
});

test('Shopee order lines recognize a decimal subtotal instead of using it as the unit price', () => {
  assertShopeeInvoice(`Shopee
Rincian Pesanan
Kabel Data
Rp0,10 Rp0,30 x3
Subtotal Pesanan Rp0,30
Total Pesanan (1 produk) Rp0,30`, [
    ['Kabel Data', 3, 0.1, 0.3]
  ], 0.3, 0, 0.3);
});

test('Shopee table survives missing quantity and subtotal labels in OCR', () => {
  assertShopeeInvoice(`Shopee
No. Produk Variasi Harga
1 Kabel Data Rp50.000 2 Rp100.000
2 Adaptor HDMI Rp25.000 3 Rp75.000
Subtotal Pesanan Rp175.000`, [
    ['Kabel Data', 2, 50000, 100000], ['Adaptor HDMI', 3, 25000, 75000]
  ], 175000, 0, 175000);
});

test('Shopee table accepts a bare OCR header when every amount label is missing', () => {
  assertShopeeInvoice(`Shopee
No. Produk Variasi
1 Kabel Data Rp50.000 2 Rp100.000
2 Adaptor HDMI Rp25.000 3 Rp75.000
Subtotal Pesanan Rp175.000`, [
    ['Kabel Data', 2, 50000, 100000], ['Adaptor HDMI', 3, 25000, 75000]
  ], 175000, 0, 175000);
});

test('Shopee table uses the header column order when both numbers could be quantity', () => {
  assertShopeeInvoice(`Shopee
No. Produk Variasi Kuantitas Harga Subtotal
1 Mur Plastik 2 500 1000
2 Baut Plastik 3 600 1800
Subtotal Pesanan Rp2.800`, [
    ['Mur Plastik', 2, 500, 1000], ['Baut Plastik', 3, 600, 1800]
  ], 2800, 0, 2800);
});

test('Shopee screenshot reads prefix markers and labeled quantities across shops', () => {
  assertShopeeInvoice(`Shopee
Rincian Pesanan
Nama Toko: Sinar Teknik
Kabel Data USB
Variasi: Biru
Rp60.000 Rp50.000 x2
Adaptor HDMI
Variasi: 2m
x 3 Rp25.000
Subtotal Pesanan Rp175.000
Total Pesanan (2 produk) Rp185.000
Nama Toko: Jaya Teknik
Konektor SMA
Emas
×2
Rp10.000
Kabel Printer
Qty: 4
Rp5.000
Stop Kontak
Jumlah: 2 Rp15.000
Kabel LAN
Rp6.000
Kuantitas: 2
Sensor Suhu
Harga Satuan Rp8.000
Subtotal Barang Rp24.000
Subtotal Pesanan Rp106.000
Total Pesanan (5 produk)
Rp111.000`, [
    ['Kabel Data USB', 2, 50000, 100000],
    ['Adaptor HDMI', 3, 25000, 75000],
    ['Konektor SMA', 2, 10000, 20000],
    ['Kabel Printer', 4, 5000, 20000],
    ['Stop Kontak', 2, 15000, 30000],
    ['Kabel LAN', 2, 6000, 12000],
    ['Sensor Suhu', 3, 8000, 24000]
  ], 281000, 15000, 296000);
});

test('Shopee screenshot starts a new item on each priced product line', () => {
  assertShopeeInvoice(`Shopee
Rincian Pesanan
Kabel Data Rp50.000
x2
Adaptor HDMI Rp25.000
x3
Total Pesanan (2 produk) Rp175.000`, [
    ['Kabel Data', 2, 50000, 100000], ['Adaptor HDMI', 3, 25000, 75000]
  ], 175000, 0, 175000);
});

test('Shopee screenshot keeps handling fees and shipping out of item prices', () => {
  assertShopeeInvoice(`Shopee
Rincian Pesanan
Kabel Data
Rp50.000 x2
Biaya Penanganan Rp1.000
Subtotal Pengiriman Rp9.000
Total Pembayaran Rp110.000`, [
    ['Kabel Data', 2, 50000, 100000]
  ], 100000, 10000, 110000);
});

test('Shopee screenshot preserves digit-prefixed product names', () => {
  assertShopeeInvoice(`Shopee
Rincian Pesanan
3D Printer Filament
Rp150.000 x2
18650 Baterai Li-ion
Rp25.000 x4
Total Pesanan (2 produk) Rp400.000`, [
    ['3D Printer Filament', 2, 150000, 300000],
    ['18650 Baterai Li-ion', 4, 25000, 100000]
  ], 400000, 0, 400000);
});

test('Shopee screenshot ignores order summary labels after a product subtotal', () => {
  for (const label of ['Total Ongkos Kirim', 'Pengiriman', 'Subtotal Biaya Layanan', 'Biaya Penanganan', 'Subtotal Pengiriman', 'Voucher Toko', 'Diskon', 'Total Biaya Jasa']) {
    assertShopeeInvoice(`Shopee
Rincian Pesanan
Kabel Data
Rp50.000 x2
Subtotal Barang Rp100.000
${label} Rp9.000
Total Pembayaran Rp109.000`, [
      ['Kabel Data', 2, 50000, 100000]
    ], 100000, 9000, 109000);
  }
});

test('Shopee screenshot excludes an unlabeled variation between quantity and price', () => {
  for (const qty of [1, 2]) {
    assertShopeeInvoice(`Shopee
Rincian Pesanan
Kabel Data
x${qty}
Biru
Rp50.000
Total Pesanan (1 produk) Rp${qty * 50000}`, [
      ['Kabel Data', qty, 50000, qty * 50000]
    ], qty * 50000, 0, qty * 50000);
  }
});

test('Shopee screenshot keeps a wrapped model suffix before quantity and price', () => {
  for (const amounts of ['Rp100.000 x1', 'x1\nRp100.000']) {
    assertShopeeInvoice(`Shopee
Rincian Pesanan
Apple iPhone 15
Pro
${amounts}
Total Pesanan (1 produk) Rp100.000`, [
      ['Apple iPhone 15 Pro', 1, 100000, 100000]
    ], 100000, 0, 100000);
  }
});

test('Shopee screenshot excludes a separate color before an inline quantity and price', () => {
  assertShopeeInvoice(`Shopee
Rincian Pesanan
Apple iPhone 15
Pro
Biru
Rp100.000 x1
Total Pesanan (1 produk) Rp100.000`, [
    ['Apple iPhone 15 Pro', 1, 100000, 100000]
  ], 100000, 0, 100000);
});

test('Shopee screenshot keeps the paid product when a size follows a color', () => {
  for (const size of ['S', 'XL', 'Ukuran: 42']) {
    assertShopeeInvoice(`Shopee
Rincian Pesanan
Nama Toko: Toko A
Kaus Lengan Pendek
Hitam
${size}
Rp100.000 x1
Total Pesanan (1 produk) Rp100.000
Nama Toko: Toko B
Kabel LAN Rp20.000 x1
Total Pesanan (1 produk) Rp20.000`, [
      ['Kaus Lengan Pendek', 1, 100000, 100000],
      ['Kabel LAN', 1, 20000, 20000]
    ], 120000, 0, 120000);
  }
});

test('Shopee screenshot keeps product names beginning with summary words', () => {
  assertShopeeInvoice(`Shopee
Rincian Pesanan
Total Quartz
Rp50.000 x2
Voucher Belanja Elektronik
Rp25.000 x2
Total Pesanan (2 produk) Rp150.000`, [
    ['Total Quartz', 2, 50000, 100000],
    ['Voucher Belanja Elektronik', 2, 25000, 50000]
  ], 150000, 0, 150000);
});

test('Shopee screenshot ignores colon-only order total labels', () => {
  assertShopeeInvoice(`Shopee
Rincian Pesanan
Kabel Data
Rp50.000 x2
Total Pesanan:
Rp100.000`, [
    ['Kabel Data', 2, 50000, 100000]
  ], 100000, 0, 100000);
});

test('Shopee screenshot treats negative amounts and free-shipping labels as discounts', () => {
  for (const label of ['Voucher Gratis Ongkir -Rp10.000', 'Voucher Gratis Ongkir - Rp10.000', 'Voucher - Rp10.000', 'Voucher -10.000', 'Diskon Gratis Ongkir -Rp10.000', 'Diskon - Rp10.000', 'Potongan Harga -Rp10.000', 'Potongan Harga - Rp10.000', 'Potongan Harga -10.000', 'Cashback - Rp10.000', 'Koin - Rp10.000']) {
    assertShopeeInvoice(`Shopee
Rincian Pesanan
Kabel Data
Rp50.000 x2
${label}
Total Pesanan (1 produk) Rp90.000`, [
      ['Kabel Data', 2, 50000, 100000]
    ], 100000, -10000, 90000);
  }
});

test('Shopee PDF treats terminal bare negative amounts as deductions', () => {
  for (const [label, totalText, totalAmount, otherFees] of [
    ['Subsidi Ongkos Kirim -10.000', 'Rp285.000', 285000, 0],
    ['Hemat -5.000', 'Rp280.000', 280000, -5000]
  ]) {
    assertShopeeInvoice(`Shopee
No. Produk Variasi Harga Produk Kuantitas Subtotal
1 Sensor BME280 Rp55.000 5 Rp275.000
2 Baut M3 Rp1.000 10 Rp10.000
${label}
Subtotal Pesanan Rp285.000
Total Pembayaran ${totalText}`, [
      ['Sensor BME280', 5, 55000, 275000],
      ['Baut M3', 10, 1000, 10000]
    ], 285000, otherFees, totalAmount);
  }
});

test('Shopee PDF keeps small trailing dash numbers in wrapped product names', () => {
  assertShopeeInvoice(`Shopee
No.  Produk  Variasi  Harga Produk  Kuantitas  Subtotal
1
Sepatu Safety Ukuran - 42
Kulit Asli  Hitam  Rp50.000  2  Rp100.000
2
Baut M3 Stainless  10mm  Rp1.000  10  Rp10.000
Subtotal  Rp110.000
Total Kuantitas (Aktif)  2 produk
Total Pembayaran  Rp116.000
Subtotal Pesanan  Rp110.000
Subtotal Pengiriman  Rp5.000
Biaya Layanan  Rp1.000`, [
    ['Sepatu Safety Ukuran - 42 Kulit Asli Hitam', 2, 50000, 100000],
    ['Baut M3 Stainless 10mm', 10, 1000, 10000]
  ], 110000, 6000, 116000);

  assertShopeeInvoice(`Shopee
No.  Produk  Variasi  Harga Produk  Kuantitas  Subtotal
1
Sepatu Safety Ukuran - 42  Hitam  Rp50.000  2  Rp100.000
2
Baut M3 Panjang - 10
Stainless  mm  Rp1.000  10  Rp10.000
Subtotal  Rp110.000
Total Kuantitas (Aktif)  2 produk
Total Pembayaran  Rp116.000
Subtotal Pesanan  Rp110.000
Subtotal Pengiriman  Rp5.000
Biaya Layanan  Rp1.000`, [
    ['Sepatu Safety Ukuran - 42 Hitam', 2, 50000, 100000],
    ['Baut M3 Panjang - 10 Stainless mm', 10, 1000, 10000]
  ], 110000, 6000, 116000);
});

test('Shopee screenshot keeps small trailing dash numbers in product names', () => {
  assertShopeeInvoice(`Shopee
Rincian Pesanan
Baut M3 Panjang - 10
Rp1.000 x10
Subtotal Pesanan Rp10.000
Total Pesanan (1 produk) Rp10.000`, [
    ['Baut M3 Panjang - 10', 10, 1000, 10000]
  ], 10000, 0, 10000);
});

test('Shopee order screenshot does not replace a non-positive payment with the order total', () => {
  const order = `Shopee
Rincian Pesanan
Kabel Data
Rp50.000 x2
Total Pesanan (1 produk) Rp100.000`;
  for (const [payment, amount, reconciled] of [
    ['', 100000, true],
    ['Total Pembayaran -Rp10.000', -10000, false],
    ['Total Pembayaran Rp-10.000', -10000, false],
    ['Total Pembayaran Rp0', 0, false],
    ['Voucher Shopee -Rp100.000\nTotal Pembayaran Rp0', 0, false],
    ['Total Pembayaran Rp0\nTotal Pembayaran Rp100.000', 100000, true]
  ]) {
    const parsed = parseInvoiceData(`${order}\n${payment}`, 'Shopee.png');
    assert.equal(parsed.items[0].baseTotal, 100000, payment);
    assert.equal(parsed.totalAmount, amount, payment);
    assert.equal(isInvoiceReconciled(parsed), reconciled, payment);
    assert.equal(isInvoiceReconciled(mergeInvoiceData([parsed])), reconciled, payment);
  }
});

test('Shopee screenshot treats labeled small negative amounts as deductions', () => {
  for (const [label, totalText, totalAmount, otherFees] of [
    ['Hemat -5', 'Rp9.995', 9995, -5],
    ['Subsidi Ongkos Kirim -42', 'Rp9.958', 9958, -42]
  ]) {
    assertShopeeInvoice(`Shopee
Rincian Pesanan
Kabel Data
Rp5.000 x2
${label}
Total Pesanan (1 produk) ${totalText}`, [
      ['Kabel Data', 2, 5000, 10000]
    ], 10000, otherFees, totalAmount);
  }
});

test('Shopee screenshot keeps dashes between product names and prices', () => {
  assertShopeeInvoice(`Shopee
Rincian Pesanan
Kabel USB - Rp25.000
x2
Total Pesanan (1 produk) Rp50.000`, [
    ['Kabel USB', 2, 25000, 50000]
  ], 50000, 0, 50000);
});

test('Shopee screenshot does not use shop product count as an item quantity', () => {
  const parsed = parseInvoiceData('Shopee\nTotal Pesanan (2 produk) Rp40.000', 'Shopee.png');
  assert.equal(parsed.items[0].isFallback, true);
  assert.equal(isInvoiceReconciled(parsed), false);
});

test('Shopee preserves explicit quantity one even when the row subtotal disagrees', () => {
  for (const text of [
    `Shopee\nNo. Produk Variasi Harga Kuantitas Subtotal\n1 Kabel Data Rp50.000 1 Rp100.000\nSubtotal Pesanan Rp100.000`,
    `Shopee\nRincian Pesanan\nKabel Data\nRp50.000 x1\nSubtotal Barang Rp100.000\nTotal Pesanan (1 produk) Rp100.000`
  ]) {
    const parsed = parseInvoiceData(text);
    assert.deepEqual(parsed.items.map(({ name, qty, basePrice, baseTotal }) => [name, qty, basePrice, baseTotal]), [
      ['Kabel Data', 1, 50000, 100000]
    ]);
    assert.equal(isInvoiceReconciled(parsed), false);
  }
});

test('Shopee PDF preserves digit-prefixed product names', () => {
  const parsed = assertShopeeInvoice(`Shopee
No.  Produk  Variasi  Harga Produk  Kuantitas  Subtotal
1
3D Printer Filament PLA 1.75mm  Hitam  Rp150.000  2  Rp300.000
2
18650 Baterai Li-ion 3000mAh  Flat  Rp25.000  4  Rp100.000
Subtotal  Rp400.000
Total Kuantitas (Aktif)  2 produk
Total Pembayaran  Rp412.000
Subtotal Pesanan  Rp400.000
Subtotal Pengiriman  Rp10.000
Biaya Layanan  Rp2.000`, [
    ['3D Printer Filament PLA 1.75mm Hitam', 2, 150000, 300000],
    ['18650 Baterai Li-ion 3000mAh Flat', 4, 25000, 100000]
  ], 400000, 12000, 412000);
  assert.deepEqual(parsed.items.map(item => item.unitPrice), [153000, 26500]);
});

test('Shopee PDF keeps hyphenated quantity packaging out of discounts', () => {
  assertShopeeInvoice(`Shopee
No.  Produk  Variasi  Harga Produk  Kuantitas  Subtotal
1
Resistor 1/4W Pack - 1.000 pcs  10K  Rp50.000  2  Rp100.000
2
Baut M3 Stainless  10mm  Rp1.000  10  Rp10.000
Subtotal  Rp110.000
Total Kuantitas (Aktif)  2 produk
Total Pembayaran  Rp116.000
Subtotal Pesanan  Rp110.000
Subtotal Pengiriman  Rp5.000
Biaya Layanan  Rp1.000`, [
    ['Resistor 1/4W Pack - 1.000 pcs 10K', 2, 50000, 100000],
    ['Baut M3 Stainless 10mm', 10, 1000, 10000]
  ], 110000, 6000, 116000);
});

test('Shopee PDF keeps attached hyphenated quantity packaging out of discounts', () => {
  assertShopeeInvoice(`Shopee
No.  Produk  Variasi  Harga Produk  Kuantitas  Subtotal
1
Resistor 1/4W Pack -1.000 pcs  10K  Rp50.000  2  Rp100.000
2
Baut M3 Stainless  10mm  Rp1.000  10  Rp10.000
Subtotal  Rp110.000
Total Kuantitas (Aktif)  2 produk
Total Pembayaran  Rp116.000
Subtotal Pesanan  Rp110.000
Subtotal Pengiriman  Rp5.000
Biaya Layanan  Rp1.000`, [
    ['Resistor 1/4W Pack -1.000 pcs 10K', 2, 50000, 100000],
    ['Baut M3 Stainless 10mm', 10, 1000, 10000]
  ], 110000, 6000, 116000);
});

test('Shopee PDF keeps additional hyphenated quantity units out of discounts', () => {
  for (const unit of ['meter', 'lusin', 'biji', 'lbr', 'g', '(pcs)']) {
    assertShopeeInvoice(`Shopee
No. Produk Variasi Harga Produk Kuantitas Subtotal
1 Resistor Pack -1.000 ${unit} Rp50.000 2 Rp100.000
2 Baut M3 Rp1.000 10 Rp10.000
Subtotal Pesanan Rp110.000
Total Pembayaran Rp110.000`, [
      [`Resistor Pack -1.000 ${unit}`, 2, 50000, 100000],
      ['Baut M3', 10, 1000, 10000]
    ], 110000, 0, 110000);
  }
});

test('Shopee PDF keeps a wrapped unit after a grouped hyphenated quantity', () => {
  assertShopeeInvoice(`Shopee
No.  Produk  Variasi  Harga Produk  Kuantitas  Subtotal
1
Resistor 1/4W Isi - 1.000
pcs  10K  Rp50.000  2  Rp100.000
2
Baut M3 Stainless  10mm  Rp1.000  10  Rp10.000
Subtotal  Rp110.000
Total Kuantitas (Aktif)  2 produk
Total Pembayaran  Rp116.000
Subtotal Pesanan  Rp110.000
Subtotal Pengiriman  Rp5.000
Biaya Layanan  Rp1.000`, [
    ['Resistor 1/4W Isi - 1.000 pcs 10K', 2, 50000, 100000],
    ['Baut M3 Stainless 10mm', 10, 1000, 10000]
  ], 110000, 6000, 116000);
});

test('Shopee PDF keeps a wrapped title beginning with the next row number', () => {
  assertShopeeInvoice(`Shopee
No.  Produk  Variasi  Harga Produk  Kuantitas  Subtotal
1
Kabel Jumper Dupont Male
2 meter hitam  Hitam  Rp10.000  3  Rp30.000
2
Baut M3 Stainless  10mm  Rp1.000  10  Rp10.000
Subtotal  Rp40.000
Total Kuantitas (Aktif)  2 produk
Total Pembayaran  Rp46.000
Subtotal Pesanan  Rp40.000
Subtotal Pengiriman  Rp5.000
Biaya Layanan  Rp1.000`, [
    ['Kabel Jumper Dupont Male 2 meter hitam Hitam', 3, 10000, 30000],
    ['Baut M3 Stainless 10mm', 10, 1000, 10000]
  ], 40000, 6000, 46000);
});

test('Shopee PDF keeps a wrapped title before a repeated row number', () => {
  assertShopeeInvoice(`Shopee
No. Produk  Variasi  Harga Produk  Kuantitas  Subtotal
1  Kabel Jumper Dupont Male  Rp10.000  3  Rp30.000
2 meter hitam
2  Baut M3 Stainless  Rp1.000  10  Rp10.000
Subtotal Pesanan  Rp40.000
Total Pembayaran  Rp40.000`, [
    ['Kabel Jumper Dupont Male 2 meter hitam', 3, 10000, 30000],
    ['Baut M3 Stainless', 10, 1000, 10000]
  ], 40000, 0, 40000);
});

test('Shopee table does not merge a complete numbered row into an incomplete row', () => {
  const parsed = parseInvoiceData(`Shopee
No. Produk Variasi Harga Produk Kuantitas Subtotal
1 Kabel Data Rp50.000 2
2 Adaptor HDMI Rp25.000 3 Rp75.000
Subtotal Pesanan Rp175.000`);
  assert.deepEqual(parsed.items.map(({ name, qty, basePrice, baseTotal, isFallback }) => [name, qty, basePrice, baseTotal, Boolean(isFallback)]), [
    ['Adaptor HDMI', 3, 25000, 75000, false]
  ]);
  assert.equal(isInvoiceReconciled(parsed), false);
});

test('Shopee table starts a numbered row whose continuation repeats its number', () => {
  assertShopeeInvoice(`Shopee
No. Produk Variasi Harga Produk Kuantitas Subtotal
1 Kabel Data Rp50.000 2 Rp100.000
2 Adaptor HDMI Rp25.000 3 Rp75.000
2 meter hitam
Subtotal Pesanan Rp175.000`, [
    ['Kabel Data', 2, 50000, 100000],
    ['Adaptor HDMI 2 meter hitam', 3, 25000, 75000]
  ], 175000, 0, 175000);
});

test('Shopee table keeps a final priced continuation that starts with the row number', () => {
  assertShopeeInvoice(`Shopee
No. Produk Variasi Harga Produk Kuantitas Subtotal
1
Kabel Jumper Dupont Male
2 meter hitam  Hitam  Rp10.000  3  Rp30.000
Subtotal Pesanan Rp30.000`, [
    ['Kabel Jumper Dupont Male 2 meter hitam Hitam', 3, 10000, 30000]
  ], 30000, 0, 30000);
});

test('Shopee PDF table keeps product names beginning with summary words', () => {
  assertShopeeInvoice(`Shopee
No. Produk Variasi Harga Produk Kuantitas Subtotal
1 Sensor BME280 Rp55.000 5 Rp275.000
2
Voucher Belanja Elektronik
Rp50.000 2 Rp100.000
3 Total Quartz Rp50.000 1 Rp50.000
Subtotal Pesanan Rp425.000`, [
    ['Sensor BME280', 5, 55000, 275000],
    ['Voucher Belanja Elektronik', 2, 50000, 100000],
    ['Total Quartz', 1, 50000, 50000]
  ], 425000, 0, 425000);
});

test('Shopee PDF ends the table at order totals and discounts without Subtotal Pesanan', () => {
  for (const summary of ['Total Pesanan  Rp285.000\nVoucher Toko  -Rp5.000', 'Voucher Toko  -Rp5.000', 'Diskon Toko  -Rp5.000']) {
    assertShopeeInvoice(`Shopee
No. Produk  Variasi  Harga Produk  Kuantitas  Subtotal
1  Sensor BME280  Rp55.000  5  Rp275.000
2  Baut M3 Stainless  Rp1.000  10  Rp10.000
${summary}
Ongkos Kirim  Rp10.000
Total Pembayaran  Rp290.000`, [
      ['Sensor BME280', 5, 55000, 275000],
      ['Baut M3 Stainless', 10, 1000, 10000]
    ], 285000, 5000, 290000);
  }
});

for (const dateLine of [
  'Tanggal Transaksi: 10 Nov 2026',
  '10 November 2026',
  'Waktu Pemesanan 10-11-2026 14:32',
  'Tanggal Pembayaran 10/11/2026 14:32',
  'Waktu Pembayaran 10-11-2026 14:32'
]) {
  test(`Shopee extracts the date from "${dateLine}"`, () => {
    const parsed = parseInvoiceData(`Shopee
${dateLine}
Rincian Pesanan
Kabel Data
x1
Rp50.000
Total Pesanan (1 produk) Rp50.000`, 'Shopee.png');
    assert.equal(parsed.transactionDate, '10/11/2026');
    assert.equal(parsed.transactionDateText, '10 November 2026');
    assert.ok(!parsed.transactionDateIsDefault);
  });
}

test('redacted Shopee PDF text preserves Erlenmeyer capacities and tabular order metadata', () => {
  const text = `Nota Pesanan
Nama Pembeli: [redacted]
Alamat Pembeli: [redacted]
No. Handphone Pembeli: [redacted]
No. Pesanan  Tanggal Transaksi  Metode Pembayaran  Jasa Kirim
261110VN7TSY30  10/11/2026  Bank BRI  Hemat Kargo
No.  Produk  Variasi  Harga Produk  Kuantitas  Subtotal
1
IWAKI Erlenmeyer Flask Iwaki 100ml 200ml 2
50m 300ml 500ml
500ml  Rp131.000  1  Rp131.000
2
IWAKI Erlenmeyer Flask Iwaki 100ml 200ml 2
50m 300ml 500ml
250ml  Rp120.000  1  Rp120.000
3
IWAKI Erlenmeyer Flask Iwaki 100ml 200ml 2
50m 300ml 500ml
100ml  Rp110.000  1  Rp110.000
Subtotal  Rp361.000
Total Kuantitas (Aktif)  3 produk
Total Pembayaran  Rp369.312
Subtotal Pesanan  Rp361.000
Subtotal Pengiriman  Rp6.500
Biaya Layanan  Rp1.812`;
  const title = 'IWAKI Erlenmeyer Flask Iwaki 100ml 200ml 250ml 300ml 500ml';
  const parsed = assertShopeeInvoice(text, [
    [`${title} - 500ml`, 1, 131000, 131000],
    [`${title} - 250ml`, 1, 120000, 120000],
    [`${title} - 100ml`, 1, 110000, 110000]
  ], 361000, 8312, 369312);
  assert.equal(parsed.invoiceNumber, '261110VN7TSY30');
  assert.equal(parsed.transactionDate, '10/11/2026');
});
