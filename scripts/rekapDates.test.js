import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import ExcelJS from 'exceljs';
import { appendInvoiceData, mergeInvoiceData, parseInvoiceData, removeInvoiceData, updateReceiptItem } from '../src/kwitanku/utils/extractor.js';
import { generateKwitansiExcel } from '../src/kwitanku/utils/excelGenerator.js';
import { calculateReceiptRekap, calculateRekap, getRekapItemDescription } from '../src/kwitanku/utils/rekap.js';
import { mockBuiltInWorkbook } from './fixtures/builtInWorkbook.js';

mockBuiltInWorkbook(mock);

const withoutSubCentResidue = formula => `IF(ABS(${formula})<0.005,0,${formula})`;

const invoice = (transactionDate, count = 1) => ({
  transactionDate,
  totalAmount: count * 100,
  items: Array.from({ length: count }, (_, i) => ({
    name: `Product ${i + 1}`, qty: 1, baseTotal: 100, total: 100
  }))
});

async function workbookDates(data) {
  const { blob } = await generateKwitansiExcel(data);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  return data.items.map((_, i) => workbook.worksheets[1].getCell(`I${7 + i}`).value);
}

test('mixed-date invoices preserve each source date, including multi-item invoices', async () => {
  const first = invoice('22/04/2026', 2);
  const second = invoice('21/04/2026');
  const data = mergeInvoiceData([first, second]);
  const expected = ['22/04/2026', '22/04/2026', '21/04/2026'];
  assert.deepEqual(data.items.map(it => it.invoiceDate), expected);
  assert.equal(data.transactionDate, '22/04/2026');
  assert.equal(first.items[0].invoiceDate, undefined);
  data.transactionDate = '23/04/2026';
  assert.deepEqual(await workbookDates(data), expected);
});

test('missing source dates fall back to the edited combined date', async () => {
  const data = mergeInvoiceData([invoice('22/04/2026'), invoice('')]);
  data.transactionDate = '23/04/2026';
  assert.deepEqual(await workbookDates(data), ['22/04/2026', '23/04/2026']);
});

test('parser default dates fall back to the edited combined date', async () => {
  const undated = { ...invoice('27/10/2026'), transactionDateIsDefault: true };
  const data = mergeInvoiceData([invoice('22/04/2026'), undated]);
  assert.equal(data.items[1].invoiceDate, '');
  data.transactionDate = '23/04/2026';
  assert.deepEqual(await workbookDates(data), ['22/04/2026', '23/04/2026']);
});

test('single-file manual edits apply to every row', async () => {
  for (const count of [1, 2]) {
    const data = mergeInvoiceData([invoice('22/04/2026', count)]);
    data.transactionDate = '23/04/2026';
    assert.deepEqual(await workbookDates(data), Array(count).fill('23/04/2026'));
  }
});

test('Rekap exports cleared Keterangan as blank while keeping defaults and cancellation reasons', async () => {
  const data = invoice('22/04/2026', 3);
  data.items[2].cancelled = true;
  data.items[2].cancellationReason = 'Stok habis';

  for (const [fields, expected] of [
    [{}, 'Peneliti Contoh Laboratorium Perangkat Elektronik CFC 2.12'],
    [{ keteranganBarangRekap: '' }, null]
  ]) {
    const { blob } = await generateKwitansiExcel({ ...data, ...fields });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await blob.arrayBuffer());
    const sheet = workbook.getWorksheet('Rekap');
    assert.deepEqual(['J7', 'J8', 'J9'].map(cell => sheet.getCell(cell).value), [expected, expected, 'Stok habis']);
  }
});

test('Rekap exports Shopee verbatim as a Keterangan on each row', async () => {
  const data = { ...invoice('22/04/2026', 3), keteranganBarangRekap: 'Shopee' };
  const { blob } = await generateKwitansiExcel(data);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  const sheet = workbook.getWorksheet('Rekap');
  assert.deepEqual(['J7', 'J8', 'J9'].map(cell => sheet.getCell(cell).value), ['Shopee', 'Shopee', 'Shopee']);
});

test('omitting the purchase date compacts and centers Rekap without changing the signing dates', async () => {
  const data = { ...invoice('22/04/2026'), omittedRekapColumns: ['transactionDate'] };
  const workbook = new ExcelJS.Workbook();
  const { blob } = await generateKwitansiExcel(data);
  await workbook.xlsx.load(await blob.arrayBuffer());
  const sheet = workbook.getWorksheet('Rekap');
  assert.equal(sheet.getCell('I5').value, 'KETERANGAN');
  assert.equal(sheet.getCell('I6').master.address, 'I5');
  assert.equal(sheet.getCell('J5').value, null);
  assert.match(sheet.getCell('I7').value, /Peneliti Contoh/);
  assert.equal(sheet.getCell('H8').isMerged, false);
  assert.equal(sheet.getCell('I10').master.address, 'E10');
  assert.match(sheet.getCell('E10').value, /22 April 2026/);
  assert.match(workbook.worksheets[0].getCell('I18').value, /22 April 2026/);
  assert.equal(sheet.pageSetup.horizontalCentered, true);
  assert.match(sheet.pageSetup.printArea, /^A1:I\d+$/);
});

test('omitting multiple columns remaps formulas, merges, and the built-in print area', async () => {
  const { blob } = await generateKwitansiExcel({
    ...invoice('22/04/2026', 2),
    omittedRekapColumns: ['kodeOutput', 'mataAnggaran', 'transactionDate', 'keteranganBarangRekap']
  });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  const sheet = workbook.getWorksheet('Rekap');
  assert.equal(sheet.getCell('F1').master.address, 'A1');
  assert.equal(sheet.getCell('B5').value, 'NAMA BARANG');
  assert.equal(sheet.getCell('F5').value, 'NOMINAL');
  assert.equal(sheet.getCell('G5').value, null);
  assert.deepEqual(sheet.getCell('E7').value, { formula: withoutSubCentResidue('F7/C7'), result: 100 });
  assert.deepEqual(sheet.getCell('F9').value, { formula: withoutSubCentResidue('SUM(F7:F8)'), result: 200 });
  assert.match(sheet.pageSetup.printArea, /^A1:F\d+$/);
  assert.equal(sheet.pageSetup.horizontalCentered, true);
});

test('custom Rekap columns append labeled, per-item text and stay within the centered print area', async () => {
  for (const omitDate of [false, true]) {
    const data = invoice('22/04/2026', 2);
    data.customRekapColumns = [{ id: 'location', label: '  Lokasi  ' }, { id: 'inventory', label: '' }];
    data.items[0].customRekapValues = { location: 'Lab 1', inventory: '0012' };
    data.items[1].customRekapValues = { location: 'Lab 2' };
    if (omitDate) data.omittedRekapColumns = ['transactionDate'];
    const { blob } = await generateKwitansiExcel(data);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await blob.arrayBuffer());
    const sheet = workbook.getWorksheet('Rekap');
    const [description, location, inventory] = omitDate ? ['I', 'J', 'K'] : ['J', 'K', 'L'];
    assert.equal(sheet.getCell(`${description}5`).value, 'KETERANGAN');
    assert.equal(sheet.getCell(`${location}5`).value, 'Lokasi');
    assert.equal(sheet.getCell(`${location}6`).master.address, `${location}5`);
    assert.equal(sheet.getCell(`${inventory}5`).value, 'Kolom Tambahan');
    assert.equal(sheet.getCell(`${location}7`).value, 'Lab 1');
    assert.equal(sheet.getCell(`${location}8`).value, 'Lab 2');
    assert.equal(sheet.getCell(`${inventory}7`).value, '0012');
    assert.equal(sheet.getCell(`${inventory}8`).value, null);
    assert.equal(sheet.getCell('H9').formula, withoutSubCentResidue('SUM(H7:H8)'));
    assert.equal(sheet.getCell(`${inventory}11`).master.address, 'E11');
    assert.equal(sheet.pageSetup.horizontalCentered, true);
    assert.equal(sheet.pageSetup.fitToWidth, 1);
    assert.match(sheet.pageSetup.printArea, new RegExp(`^A1:${inventory}\\d+$`));
    assert.match(workbook.worksheets[0].getCell('I18').value, /22 April 2026/);
  }
});

test('removing an invoice preserves columns and keeps values with their original items', () => {
  const first = invoice('20/04/2026');
  const second = invoice('21/04/2026', 2);
  const third = invoice('22/04/2026');
  const receipt = mergeInvoiceData([first, second, third]);
  receipt.customRekapColumns = [{ id: 'location', label: 'Lokasi' }];
  receipt.items[0].customRekapValues = { location: 'Removed' };
  receipt.items[2].customRekapValues = { location: 'Lab 2' };
  receipt.items[3].customRekapValues = { location: 'Lab 3' };
  receipt.items = receipt.items.filter(item => item !== receipt.items[1]);

  const remaining = removeInvoiceData(receipt, [second, third], 0);
  assert.deepEqual(remaining.customRekapColumns, receipt.customRekapColumns);
  assert.deepEqual(remaining.items.map(item => item.customRekapValues?.location), ['Lab 2', 'Lab 3']);
  const appended = appendInvoiceData(remaining, [second, third, first], 2, new Set());
  assert.deepEqual(appended.customRekapColumns, receipt.customRekapColumns);
  assert.deepEqual(appended.items.map(item => item.customRekapValues?.location), ['Lab 2', 'Lab 3', undefined]);

  const oneLeft = removeInvoiceData(remaining, [third], 0);
  assert.equal(oneLeft.items[0].customRekapValues?.location, 'Lab 3');
  const secondOnly = removeInvoiceData(remaining, [second], 1);
  assert.deepEqual(secondOnly.items.map(item => item.customRekapValues?.location), ['Lab 2']);
  const reappended = appendInvoiceData(secondOnly, [second, first], 1, new Set());
  assert.deepEqual(removeInvoiceData(reappended, [second], 1).items.map(item => item.customRekapValues?.location), ['Lab 2']);
});

test('optional Rekap columns remain deleted through invoice removal and a later append', () => {
  const invoices = [invoice('20/04/2026'), invoice('21/04/2026')];
  const omittedRekapColumns = ['kodeOutput', 'transactionDate'];
  const current = { ...mergeInvoiceData(invoices), omittedRekapColumns };
  const remaining = removeInvoiceData(current, [invoices[0]], 1);
  assert.deepEqual(remaining.omittedRekapColumns, omittedRekapColumns);
  assert.deepEqual(appendInvoiceData(remaining, invoices, 1, new Set()).omittedRekapColumns, omittedRekapColumns);
});

test('an edited Rekap description survives adding, removing, and re-adding an invoice', () => {
  const first = { ...invoice('20/04/2026'), keteranganBarangRekap: 'Keterangan pertama' };
  const second = { ...invoice('21/04/2026'), keteranganBarangRekap: 'Keterangan kedua' };
  const invoices = [first, second];
  const editedFields = new Set(['keteranganBarangRekap']);

  for (const description of ['', 'Shopee']) {
    const current = { ...mergeInvoiceData([first]), keteranganBarangRekap: description };
    const appended = appendInvoiceData(current, invoices, 1, editedFields);
    assert.equal(getRekapItemDescription(appended), description);
    const remaining = removeInvoiceData(appended, [first], 1, editedFields);
    assert.equal(getRekapItemDescription(remaining), description);
    assert.equal(getRekapItemDescription(appendInvoiceData(remaining, invoices, 1, editedFields)), description);
  }

  const untouched = mergeInvoiceData(invoices);
  assert.equal(getRekapItemDescription(removeInvoiceData(untouched, [second], 0, new Set())), 'Keterangan kedua');
});

test('removing an invoice leaves Rekap empty if all retained items were deleted', async () => {
  const first = invoice('20/04/2026');
  const second = invoice('21/04/2026', 2);
  const current = mergeInvoiceData([first, second]);
  current.items = current.items.filter(item => item.invoiceIndex === 0);
  const remaining = removeInvoiceData(current, [second], 0);

  const { blob } = await generateKwitansiExcel(remaining);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  const sheet = workbook.getWorksheet('Rekap');
  assert.equal(sheet.getCell('A7').value, 'TOTAL', `Unexpected first product: ${sheet.getCell('D7').value}`);
  assert.equal(sheet.getCell('H7').value, 0);
  assert.deepEqual(calculateRekap(remaining), { items: [], totals: { total: 0 }, refundNote: null });
});

test('removing or appending an invoice does not move or discard cancellations on retained lines', () => {
  const invoices = [invoice('20/04/2026'), invoice('21/04/2026', 2)];
  const current = mergeInvoiceData(invoices);
  current.items[0].cancelled = true;
  current.items[2] = { ...current.items[2], cancelled: true, cancellationReason: 'Stok habis' };
  const remaining = removeInvoiceData(current, [invoices[1]], 0);
  assert.deepEqual(remaining.items.map(item => item.cancelled), [undefined, true]);
  assert.equal(remaining.items[1].cancellationReason, 'Stok habis');
  const appended = appendInvoiceData(remaining, [invoices[1], invoices[0]], 1, new Set());
  assert.deepEqual(appended.items.map(item => item.cancelled), [undefined, true, undefined]);
  assert.equal(appended.items[1].cancellationReason, 'Stok habis');
});

test('Rekap keeps cancelled nominal in the total and prints the sum refunded beside the signature', async () => {
  const data = {
    totalAmount: 1548862,
    keteranganBarangRekap: 'Barang diterima',
    customRekapColumns: [{ id: 'location', label: 'Lokasi' }],
    items: [
      { name: 'Barang pertama', qty: 1, total: 85108, cancelled: false, cancellationReason: 'Tidak ditampilkan' },
      { name: 'Barang kedua', qty: 3, total: 731877, cancelled: true, customRekapValues: { location: 'Lab' } },
      { name: 'Barang ketiga', qty: 3, total: 731877, cancelled: true, cancellationReason: 'Stok habis' }
    ]
  };
  const workbook = new ExcelJS.Workbook();
  const { blob } = await generateKwitansiExcel(data);
  await workbook.xlsx.load(await blob.arrayBuffer());
  const sheet = workbook.getWorksheet('Rekap');
  assert.deepEqual(sheet.getCell('H10').value, { formula: withoutSubCentResidue('SUM(H7:H9)'), result: 1548862 });
  assert.deepEqual(sheet.getCell('G8').value, { formula: withoutSubCentResidue('H8/E8'), result: 243959 });
  assert.equal(sheet.getCell('J7').value, 'Barang diterima');
  assert.equal(sheet.getCell('J8').value, 'dibatalkan oleh penjual');
  assert.equal(sheet.getCell('J9').value, 'Stok habis');
  for (const row of [8, 9]) {
    for (let column = 2; column <= 10; column++) {
      assert.equal(sheet.getRow(row).getCell(column).font.color.argb, 'FFFF0000');
    }
    assert.equal(sheet.getCell(`A${row}`).font.color.argb, 'FF000000');
    assert.equal(sheet.getCell(`K${row}`).font.color.argb, 'FF000000');
  }
  assert.equal(sheet.getCell('B7').font.color.argb, 'FF000000');
  assert.equal(sheet.getCell('A12').value, 'KETERANGAN:\nJumlah yang di refund Rp.1.463.754,-');
  assert.equal(sheet.getCell('D12').master.address, 'A12');
  assert.equal(sheet.getCell('F12').master.address, 'E12');
  assert.equal(sheet.pageSetup.horizontalCentered, true);
  assert.equal(sheet.pageSetup.fitToWidth, 1);
  assert.equal(workbook.worksheets[0].getCell('E12').value, 1548862);
});

test('the preview and workbook use the same normalized refund for an over-discounted cancelled row', async () => {
  const data = {
    totalAmount: -5000,
    items: [{ name: 'Baut', qty: 2, total: -5000, extraFee: -15000, cancelled: true }]
  };
  const { refundNote } = calculateReceiptRekap(data);
  assert.equal(refundNote, 'Jumlah yang di refund Rp.0,-');
  const { blob } = await generateKwitansiExcel(data);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  const rekap = workbook.getWorksheet('Rekap');
  assert.equal(rekap.getCell('A10').value, `KETERANGAN:\n${refundNote}`);
  assert.equal(rekap.getCell('H7').value, 0);
});

test('fractional refund notes retain the cents of the cancelled line', async () => {
  const data = { items: [{ name: 'Baut', qty: 1, total: 20000.5, cancelled: true }] };
  const preview = calculateReceiptRekap(data);
  assert.equal(preview.refundNote, 'Jumlah yang di refund Rp.20.000,50');
  const { blob } = await generateKwitansiExcel(data);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  const rekap = workbook.getWorksheet('Rekap');
  assert.equal(rekap.getCell('H7').value, 20000.5);
  assert.equal(rekap.getCell('A10').value, `KETERANGAN:\n${preview.refundNote}`);
});

test('offsetting edits on a zero-net discounted invoice retain line values and refund amounts', async () => {
  const data = mergeInvoiceData([{
    totalAmount: 95000,
    items: [
      { name: 'Sensor', qty: 1, baseTotal: 100000 },
      { name: 'Baut', qty: 2, baseTotal: 10000, cancelled: true }
    ]
  }]);
  data.items[0] = updateReceiptItem(data.items[0], 'total', -2500);
  data.totalAmount = 0;
  const preview = calculateReceiptRekap(data);
  assert.deepEqual(preview.items.map(item => item.total), [-2500, 2500]);
  assert.equal(preview.displayTotal, 0);
  assert.equal(preview.refundNote, 'Jumlah yang di refund Rp.2.500,-');
  const { blob } = await generateKwitansiExcel(data);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  const rekap = workbook.getWorksheet('Rekap');
  assert.deepEqual(['H7', 'H8'].map(address => rekap.getCell(address).value), [-2500, 2500]);
  assert.equal(rekap.getCell('H9').result, 0);
  assert.equal(rekap.getCell('A11').value, `KETERANGAN:\n${preview.refundNote}`);
  assert.equal(workbook.getWorksheet('KWITANSI ').getCell('E12').value, 0);
});

test('a full voucher cannot produce a negative refund for a cancelled line', async () => {
  const data = mergeInvoiceData([{
    totalAmount: 0,
    items: [
      { name: 'Sensor', qty: 1, baseTotal: 100000 },
      { name: 'Baut', qty: 2, baseTotal: 10000, cancelled: true }
    ]
  }]);
  const preview = calculateReceiptRekap(data);
  assert.deepEqual(preview.items.map(item => item.total), [45000, -45000]);
  assert.equal(preview.displayTotal, 0);
  assert.equal(preview.refundNote, 'Jumlah yang di refund Rp.0,-');
  const { blob } = await generateKwitansiExcel(data);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  const rekap = workbook.getWorksheet('Rekap');
  assert.equal(rekap.getCell('H8').value, -45000);
  assert.equal(rekap.getCell('H9').result, 0);
  assert.equal(rekap.getCell('A11').value, `KETERANGAN:\n${preview.refundNote}`);
});

test('a full voucher preserves decimal lines whose raw sum is just below zero', async () => {
  const rawText = `Tokopedia | INVOICE
INFO PRODUK
1 x Sensor Rp1000,10 Rp1000,10
1 x Baut Rp2000000,20 Rp2000000,20
Subtotal Produk: Rp2001000,30
Total Pembayaran: Rp0`;
  const parse = text => mergeInvoiceData([parseInvoiceData(text, 'decimal-voucher.pdf')]);
  const data = parse(rawText);
  const expectedRows = data.items.map(item => item.total);
  const rawTotal = expectedRows.reduce((sum, total) => sum + total, 0);
  assert.equal(data.totalAmount, 0);
  assert.ok(rawTotal < 0 && rawTotal > -1e-8);
  const preview = calculateReceiptRekap(data);
  assert.deepEqual(preview.items.map(item => item.total), expectedRows);
  assert.equal(preview.totals.total, 0);

  const { blob } = await generateKwitansiExcel(data);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  const rekap = workbook.getWorksheet('Rekap');
  assert.deepEqual(['H7', 'H8'].map(address => rekap.getCell(address).value), expectedRows);
  assert.equal(rekap.getCell('H9').formula, withoutSubCentResidue('SUM(H7:H8)'));
  assert.equal(rekap.getCell('H9').result, 0);
  assert.equal(workbook.getWorksheet('KWITANSI ').getCell('E12').value, 0);
  assert.equal(workbook.getWorksheet('KWITANSI ').getCell('F12').value, '(Nol Rupiah)');

  const overDiscounted = parse(rawText.replace('Total Pembayaran: Rp0', 'Total Pembayaran: -Rp0,01'));
  assert.equal(overDiscounted.totalAmount, -0.01);
  assert.deepEqual(calculateReceiptRekap(overDiscounted).items.map(item => item.total), [0, 0]);
});

test('sub-cent line amounts and formula results export as exactly zero', async () => {
  const data = { items: [{ qty: 1, total: -0.004 }, { qty: 10, total: 0.01 }] };
  const preview = calculateReceiptRekap(data);
  assert.deepEqual(preview.items.map(({ total, unitPrice }) => [total, unitPrice]), [[0, 0], [0.01, 0]]);
  const { blob } = await generateKwitansiExcel(data);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  const rekap = workbook.getWorksheet('Rekap');
  assert.equal(rekap.getCell('H7').value, 0);
  assert.equal(rekap.getCell('H8').value, 0.01);
  assert.equal(rekap.getCell('G8').formula, withoutSubCentResidue('H8/E8'));
  assert.equal(rekap.getCell('G8').result, 0);
  assert.equal(rekap.getCell('H9').result, 0.01);
});

test('empty batches and invoices without rows remain safe', () => {
  assert.equal(mergeInvoiceData([]), null);
  assert.equal(mergeInvoiceData(null), null);
  assert.deepEqual(mergeInvoiceData([invoice('', 0), invoice('', 0)]).items, []);
});
