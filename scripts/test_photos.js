import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { parseInvoiceData, mergeInvoiceData, isInvoiceReconciled, readImageOcrText, getInvoiceOcrScale, mergeShopeePhotoOcrPasses } from '../src/kwitanku/utils/extractor.js';

const cases = [
  ['ecommerce-invoice.png', [['Kabel Data USB', 2, 25000, 50000], ['Adaptor HDMI', 3, 40000, 120000]], 12000, 182000, 'Toko Sinar Teknik'],
  ['counter-receipt.jpg', [['Kertas A4', 2, 35000, 70000], ['Pulpen Biru', 4, 7500, 30000]], 8000, 108000, 'TOKO MAKMUR ATK']
];

for (const [filename, items, fees, total, seller] of cases) {
  test(`actual ind+eng OCR: ${filename}`, () => {
    const text = readFileSync(new URL(`./fixtures/${filename}.txt`, import.meta.url), 'utf8');
    const parsed = parseInvoiceData(text, filename);
    assert.deepEqual(parsed.items.map(it => [it.name, it.qty, it.basePrice, it.baseTotal]), items);
    assert.equal(parsed.otherFees, fees);
    assert.equal(parsed.totalAmount, total);
    assert.equal(parsed.sellerName, seller);
    assert.equal(isInvoiceReconciled(parsed), true);
    assert.equal(isInvoiceReconciled(mergeInvoiceData([parsed])), true);
  });
}

test('empty and unreadable text never reconcile filename fallback rows', () => {
  for (const text of ['', 'unreadable text', 'Total Pembayaran Rp108.000']) {
    const parsed = parseInvoiceData(text, 'counter-receipt.jpg');
    assert.equal(parsed.items[0].isFallback, true);
    assert.equal(isInvoiceReconciled(parsed), false);
    assert.equal(isInvoiceReconciled(mergeInvoiceData([parsed])), false);
  }
  assert.equal(isInvoiceReconciled(null), false);
});

test('Shopee raster OCR keeps the positioned product and amount columns', () => {
  const filename = 'Shopee-Masker-raster.png';
  const text = readFileSync(new URL(`./fixtures/${filename}.txt`, import.meta.url), 'utf8');
  const columns = [
    [204, 284, 741, 882, 943, 1033, 1154],
    [284, 355, 423, 526, 627, 669, 742],
    [204, 283, 328, 387, 494, 530, 575, 608, 637, 741, 809, 894, 1070, 1134],
    [284, 741]
  ];
  const wrapEnds = { Ma: 693, 'Pcs)Or': 695 };
  const lines = text.trimEnd().split('\n').map((line, i) => {
    const y0 = [889, 926, 952, 979][i] ?? 1028 + i * 25;
    const y1 = y0 + 14;
    return {
      text: line,
      bbox: { y0, y1 },
      words: line.split(' ').map((word, j) => ({
        text: word, in_dictionary: !['sker', 'iginal'].includes(word),
        bbox: { x0: columns[i]?.[j], x1: wrapEnds[word], y0, y1 }
      }))
    };
  });
  const parsed = parseInvoiceData(readImageOcrText({ text, lines }), filename);
  assert.deepEqual(parsed.items.map(({ name, qty, basePrice, baseTotal }) => [name, qty, basePrice, baseTotal]), [
    ['Masker 9502+ Particulate Respirator N95 Masker Harga Tercantum per BOX (isi 50 Pcs)Original', 4, 432000, 1728000]
  ]);
  assert.equal(parsed.totalAmount, 1745500);
  assert.equal(parsed.otherFees, 17500);
  assert.equal(isInvoiceReconciled(mergeInvoiceData([parsed])), true);
});

test('Shopee raster OCR separates adjacent rows with uneven product heights', () => {
  const positioned = [
    [0, 'No. Produk Variasi Kuantitas Harga Subtotal', [20, 65, 300, 400, 500, 620]],
    [40, 'Set Peralatan Lab', [65, 100, 168]],
    [60, 'Termasuk Adaptor', [65, 132]],
    [80, '1 dan Aksesori Model-A 3 Rp10.000 Rp30.000', [20, 65, 100, 300, 400, 500, 620]],
    [100, 'Beserta Kabel Cadangan', [65, 126, 179]],
    [120, 'dalam Kotak', [65, 111]],
    [150, '2 Sensor Suhu Putih 1 Rp20.000 Rp20.000', [20, 65, 130, 300, 400, 500, 620]],
    [175, 'Subtotal Rp50.000', [480, 620]]
  ];
  const text = positioned.map(([, line]) => line).join('\n');
  const lines = positioned.map(([y0, line, positions]) => ({
    text: line,
    bbox: { y0, y1: y0 + 14 },
    words: line.split(' ').map((word, i) => ({
      text: word, in_dictionary: true,
      bbox: { x0: positions[i], x1: positions[i] + word.length * 7, y0, y1: y0 + 14 }
    }))
  }));
  const normalized = readImageOcrText({ text, lines });
  const expected = [
    ['Set Peralatan Lab Termasuk Adaptor dan Aksesori Beserta Kabel Cadangan dalam Kotak', 3],
    ['Sensor Suhu', 1]
  ];
  assert.deepEqual(parseInvoiceData(normalized, 'Shopee-invoice.png').items.map(({ name, qty }) => [name, qty]), expected);
  assert.equal(readImageOcrText({ text, lines: [] }), text);
  const equalGapLines = lines.map(line => line.text.startsWith('2 Sensor Suhu') ? {
    ...line,
    bbox: { y0: 140, y1: 154 },
    words: line.words.map(word => ({ ...word, bbox: { ...word.bbox, y0: 140, y1: 154 } }))
  } : line);
  const equalGap = parseInvoiceData(readImageOcrText({ text, lines: equalGapLines }), 'Shopee-invoice.png');
  assert.deepEqual(equalGap.items.map(({ name, qty }) => [name, qty]), expected);
  assert.equal(isInvoiceReconciled(equalGap), true);
});

test('invoice OCR enlarges mid-resolution photos and caps the larger-image retry', () => {
  for (const [width, height] of [[884, 1250], [905, 1280], [920, 1300], [1000, 1414], [1060, 1500], [1131, 1600]]) {
    assert.equal(getInvoiceOcrScale(width, height), 2);
    assert.equal(getInvoiceOcrScale(height, width), 2);
  }
  assert.equal(getInvoiceOcrScale(1654, 2339), 1);
  assert.equal(getInvoiceOcrScale(1654, 2339, true) * 2339, 3200);
  assert.equal(getInvoiceOcrScale(2480, 3509, true), 1);
});

test('Shopee phone JPEG OCR recovers the full title and amounts after enlargement', () => {
  const filename = 'Shopee-Masker-phone.jpg';
  const text = readFileSync(new URL(`./fixtures/${filename}.txt`, import.meta.url), 'utf8');
  const positions = [
    [241, 336, 880, 1047, 1120, 1227, 1370],
    [336, 421, 502, 625, 744, 795, 881],
    [242, 336, 390, 461, 586, 630, 683, 722, 756, 880, 961, 1062, 1271, 1347],
    [336, 881]
  ];
  const lines = text.split('\n').filter(Boolean).slice(0, 5).map((line, i) => {
    const y0 = [1052, 1100, 1127, 1163, 1222][i];
    const y1 = [1081, 1121, 1157, 1184, 1258][i];
    return {
      text: line,
      bbox: { y0, y1 },
      words: line.split(' ').map((word, j) => ({
        text: word, in_dictionary: !['sker', 'iginal'].includes(word),
        bbox: { x0: positions[i]?.[j], x1: { Ma: 824, 'Pcs)Or': 826 }[word], y0, y1 }
      }))
    };
  });
  const parsed = parseInvoiceData(readImageOcrText({ text, lines }), filename);
  assert.deepEqual(parsed.items.map(({ name, qty, basePrice, baseTotal }) => [name, qty, basePrice, baseTotal]), [
    ['Masker 9502+ Particulate Respirator N95 Masker Harga Tercantum per BOX (isi 50 Pcs)Original', 4, 432000, 1728000]
  ]);
  assert.equal(parsed.totalAmount, 1745500);
  assert.equal(parsed.otherFees, 17500);
  assert.equal(isInvoiceReconciled(parsed), true);
});

test('missing items and inconsistent row arithmetic require review, even after fee allocation', () => {
  for (const text of [
    '2 x Kabel Data USB Rp25.000 Rp50.000\nSubtotal Produk Rp170.000\nTotal Pembayaran Rp182.000',
    '2 x Kabel Data USB Rp25.000 Rp60.000\nSubtotal Produk Rp60.000\nTotal Pembayaran Rp60.000'
  ]) {
    assert.equal(isInvoiceReconciled(parseInvoiceData(text)), false);
  }
});

test('Shopee photo totals recovered by OCR keep fees; unreadable totals stay in draft', () => {
  const filename = 'Shopee-invoice.jpg';
  const text = [
    'No Produk Variasi Harga Produk Kuantitas Subtotal',
    '1 Kabel HDMI Rp432.000 4 Rp1.728.000',
    'Subtotal Pesanan Rp1.728.000',
    'Subtotal Pengiriman Rp13.500',
    'Biaya Layanan Rp4.000'
  ].join('\n');
  for (const payment of ['', '\nTotal Pembayaran Rpl1l.745.500', '\nTotal Pembayaran Rp1.745.5O0', '\nTotal Pembayaran RpI.737,500']) {
    const parsed = parseInvoiceData(text + payment, filename);
    assert.equal(parsed.totalAmount, 1728000);
    assert.equal(isInvoiceReconciled(parsed), false);
    assert.equal(isInvoiceReconciled(mergeInvoiceData([parsed])), false);

    const recovered = parseInvoiceData(text + payment + '\nTotal Pembayaran Rp1.745.500', filename);
    assert.equal(recovered.totalAmount, 1745500);
    assert.equal(recovered.otherFees, 17500);
    assert.equal(isInvoiceReconciled(recovered), true);
    assert.equal(isInvoiceReconciled(mergeInvoiceData([recovered, parsed])), false);
  }
  const mixed = text + '\nTotal Pembayaran RpI.737,500';
  const retry = { text: text + '\nTotal Pembayaran Rp1.745.500' };
  assert.equal(parseInvoiceData(mergeShopeePhotoOcrPasses(mixed, retry, false, filename), filename).totalAmount, 1745500);
  for (const payment of ['Total\nPembayaran Rp1.745.500', 'Total Pembayaran Rp1.745.500 |']) {
    const parsed = parseInvoiceData(text + '\n' + payment, filename);
    assert.equal(parsed.totalAmount, 1745500);
    assert.equal(parsed.otherFees, 17500);
    assert.equal(isInvoiceReconciled(parsed), true);
  }
});

test('Shopee OCR payment recovery ignores a negative or zero total in either pass', () => {
  const filename = 'Shopee-invoice.jpg';
  const header = 'No Produk Variasi Harga Produk Kuantitas Subtotal';
  const rows = ['1 Kabel HDMI Rp432.000 4 Rp1.728.000', '2 Adaptor USB Rp10.000 1 Rp10.000'];
  const full = [header, ...rows, 'Subtotal Pesanan Rp1.738.000', 'Total Pembayaran '].join('\n');
  const partial = [header, rows[0], 'Subtotal Pesanan Rp1.728.000', 'Total Pembayaran Rp1.755.500'].join('\n');
  for (const amount of ['-Rp1.755.500', 'Rp0']) {
    const unreadable = full + amount;
    const draft = parseInvoiceData(unreadable, filename);
    assert.equal(draft.paymentTotalUnreadable, true);
    assert.equal(draft.totalAmount, 1738000);
    assert.equal(isInvoiceReconciled(draft), false);
    for (const [first, second] of [[unreadable, partial], [partial, unreadable]]) {
      const parsed = parseInvoiceData(mergeShopeePhotoOcrPasses(first, { text: second }, false, filename), filename);
      assert.equal(parsed.items.length, 2);
      assert.equal(parsed.totalAmount, 1755500);
      assert.equal(parsed.otherFees, 17500);
      assert.equal(isInvoiceReconciled(parsed), true);
    }
  }
});

test('Shopee OCR retries keep the fuller item list even when only one pass can be rewritten', () => {
  const filename = 'Shopee-invoice.jpg';
  const header = 'No. Produk Variasi Harga Produk Kuantitas Subtotal';
  const row1 = '1 Kabel HDMI Hitam Rp25.000 2 Rp50.000';
  const row2 = '2 Adaptor USB Putih Rp20.000 1 Rp20.000';
  const subtotal = 'Subtotal Pesanan Rp70.000';
  const payment = 'Total Pembayaran Rp87.500';
  const badPayment = 'Total Pembayaran Rpl8l.500';
  const complete = [header, row1, row2, subtotal, badPayment].join('\n');
  const rows = [header, row1, subtotal, payment];
  const columns = [[20, 65, 300, 400, 450, 520, 620], [20, 65, 125, 300, 400, 520, 620]];
  const partial = {
    text: rows.join('\n'),
    lines: rows.map((text, i) => {
      const y0 = 20 * i;
      return {
        text,
        bbox: { y0, y1: y0 + 10 },
        words: text.split(' ').map((word, j) => ({ text: word, bbox: { x0: columns[i]?.[j], y0, y1: y0 + 10 } }))
      };
    })
  };
  const unreadable = [header, '1 Kabel HDMI Hitam Rpa5.000 2 RpL50.000', subtotal, badPayment].join('\n');
  const rawRetry = { text: [header, row1, row2, subtotal, payment].join('\n') };
  assert.notEqual(readImageOcrText(partial), partial.text);
  assert.equal(readImageOcrText(rawRetry), rawRetry.text);
  assert.equal(parseInvoiceData(unreadable, filename).items[0].isFallback, true);

  for (const [first, retry] of [[complete, partial], [unreadable, rawRetry]]) {
    const result = parseInvoiceData(mergeShopeePhotoOcrPasses(first, retry, true, filename), filename);
    assert.deepEqual(result.items.map(({ name, qty }) => [name, qty]), [['Kabel HDMI Hitam', 2], ['Adaptor USB Putih', 1]]);
    assert.equal(result.otherFees, 17500);
    assert.equal(isInvoiceReconciled(result), true);
  }
});

test('Shopee payment accepts a misread leading one without changing dotted Rp prefixes', () => {
  const filename = 'Shopee-invoice.png';
  const text = [
    'No Produk Variasi Harga Produk Kuantitas Subtotal',
    '1 Kabel HDMI Rp432.000 4 RpI.728.000',
    'Subtotal Pesanan Rp|.728.000'
  ].join('\n');
  for (const prefix of ['Rpl.745.500', 'RpI,745,500', 'Rp|.745.500']) {
    const parsed = parseInvoiceData(text + '\nTotal Pembayaran ' + prefix, filename);
    assert.equal(parsed.items[0].baseTotal, 1728000);
    assert.equal(parsed.subtotalProducts, 1728000);
    assert.equal(parsed.totalAmount, 1745500);
    assert.equal(parsed.otherFees, 17500);
    assert.equal(isInvoiceReconciled(parsed), true);
  }
  const dottedPrefix = parseInvoiceData(text + '\nTotal Pembayaran Rp.745.500', filename);
  assert.equal(dottedPrefix.totalAmount, 745500);
  const groupedDecimal = parseInvoiceData(text + '\nTotal Pembayaran Rp1.745.500,50', filename);
  assert.equal(groupedDecimal.totalAmount, 1745500.5);
});

test('Shopee scanned PDF payment stays in draft when OCR corrupts trailing digits', () => {
  const filename = 'Shopee-scan.pdf';
  const text = [
    'No Produk Variasi Harga Produk Kuantitas Subtotal',
    '1 Kabel HDMI Rp432.000 4 Rp1.728.000',
    'Subtotal Pesanan Rp1.728.000',
    'Subtotal Pengiriman Rp13.500',
    'Biaya Layanan Rp4.000',
    'Total Pembayaran '
  ].join('\n');
  const unreadable = parseInvoiceData(text + 'RpI.745.5O0', filename);
  assert.equal(unreadable.totalAmount, 1728000);
  assert.equal(unreadable.paymentTotalUnreadable, true);
  assert.equal(isInvoiceReconciled(mergeInvoiceData([unreadable])), false);

  const readable = parseInvoiceData(text + 'RpI.745.500', filename);
  assert.equal(readable.totalAmount, 1745500);
  assert.equal(readable.otherFees, 17500);
  assert.equal(isInvoiceReconciled(readable), true);
});

test('Shopee PDF payment accepts a leading minus, rupiah suffix and wrapped currency', () => {
  const text = [
    'No Produk Variasi Harga Produk Kuantitas Subtotal',
    '1 Kabel HDMI Rp432.000 4 Rp1.728.000',
    'Subtotal Pesanan Rp1.728.000',
    'Total Pembayaran '
  ].join('\n');
  for (const [amount, total] of [
    ['-Rp1.745.500', -1745500],
    ['Rp1.745.500,-', 1745500],
    ['Rp\n1.745.500', 1745500]
  ]) {
    const parsed = parseInvoiceData(text + amount, 'Shopee-scan.pdf');
    assert.equal(parsed.totalAmount, total, amount);
    assert.equal(parsed.otherFees, total - 1728000, amount);
    assert.equal(isInvoiceReconciled(parsed), total > 0, amount);
  }
  for (const amount of ['RpI.745.5O0,-', 'RpI.737,500,-']) {
    const parsed = parseInvoiceData(text + amount, 'Shopee-scan.pdf');
    assert.equal(parsed.totalAmount, 1728000, amount);
    assert.equal(parsed.paymentTotalUnreadable, true, amount);
  }
});

test('Shopee raster OCR removes variations when quantity-first amounts have no currency prefix', () => {
  for (const quantity of ['Kuantitas', '“Kuantitas']) {
    const positioned = [
      [0, `No. Produk Variasi ${quantity} Harga Subtotal`, [20, 65, 300, 400, 500, 620]],
      [40, '1 Kabel HDMI Hitam 2 100.000 200.000', [20, 65, 130, 300, 400, 500, 620]],
      [70, 'Subtotal Rp200.000', [480, 620]]
    ];
    const text = positioned.map(([, line]) => line).join('\n');
    const lines = positioned.map(([y0, line, positions]) => ({
      text: line,
      bbox: { y0, y1: y0 + 14 },
      words: line.split(' ').map((word, i) => ({
        text: word, bbox: { x0: positions[i], x1: positions[i] + word.length * 7, y0, y1: y0 + 14 }
      }))
    }));
    const parsed = parseInvoiceData(readImageOcrText({ text, lines }), 'Shopee-invoice.png');
    assert.deepEqual(parsed.items.map(({ name, qty, baseTotal }) => [name, qty, baseTotal]), [['Kabel HDMI', 2, 200000]]);
    assert.equal(isInvoiceReconciled(parsed), true);
  }
});

test('mixed batches retain fallback provenance', () => {
  const valid = parseInvoiceData('2 x Kabel Data USB Rp25.000 Rp50.000\nTotal Pembayaran Rp50.000');
  assert.equal(isInvoiceReconciled(valid), true);
  assert.equal(isInvoiceReconciled(mergeInvoiceData([valid, parseInvoiceData('Total Pembayaran Rp108.000', 'unknown.jpg') ])), false);
});
