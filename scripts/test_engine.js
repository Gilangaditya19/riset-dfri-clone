import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { allocateOtherFees, allocateOtherFeesPerInvoice, appendInvoiceData, deleteReceiptItem, extractTextFromPdf, mergeInvoiceData, parseInvoiceData, removeInvoiceData, updateReceiptItem } from '../src/kwitanku/utils/extractor.js';
import { calculateReceiptRekap, calculateRekap } from '../src/kwitanku/utils/rekap.js';
import { formatKodeOutput, generateKwitansiExcel } from '../src/kwitanku/utils/excelGenerator.js';
import { terbilang, formatReceiptNominal, formatRupiah, formatUnitPrice } from '../src/kwitanku/utils/terbilang.js';
import { sampleInvoices } from '../src/kwitanku/data/sampleInvoices.js';
import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';
import { mockBuiltInWorkbook } from './fixtures/builtInWorkbook.js';

const withoutSubCentResidue = formula => `IF(ABS(${formula})<0.005,0,${formula})`;

console.log('--- TEST 1: Terbilang & Format Rupiah ---');
console.log('385.000:', terbilang(385000));
console.log('745.000:', terbilang(745000));
console.log('1.250.000:', terbilang(1250000));
console.log('Formatted:', formatRupiah(1250000));
assert.equal(formatRupiah(95000.5), 'Rp 95.000,5');
assert.equal(formatRupiah(-14999.5), 'Rp -14.999,5');
assert.equal(formatRupiah(95000), 'Rp 95.000,-');
assert.equal(formatReceiptNominal(10000.005, false), '10.000,01');
assert.equal(formatReceiptNominal(-10000.005, false), '-10.000,01');
assert.equal(formatReceiptNominal(10000.0049, false), '10.000');
assert.equal(terbilang(10000.005), 'Sepuluh Ribu Rupiah Satu Sen');

console.log('\n--- TEST 2: Regex Invoice Parser ---');
for (const sample of sampleInvoices) {
  const parsed = sample.isBundle
    ? mergeInvoiceData(sample.bundleList.map(file => parseInvoiceData(file.rawText, file.filename)))
    : parseInvoiceData(sample.rawText, sample.filename);
  assert.equal(parsed.invoiceNumber, sample.invoiceNumber);
  if (sample.isBundle) {
    assert.equal(parsed.totalAmount, sample.totalAmount);
  }
  console.log(`[${sample.platform}]`);
  console.log('  No Invoice:', parsed.invoiceNumber);
  console.log('  Tanggal:', parsed.transactionDate);
  console.log('  Seller:', parsed.sellerName);
  console.log('  Total Nominal:', parsed.totalAmount);
  console.log('  Uraian:', parsed.productDescription.slice(0, 50) + '...');
}

console.log('\n--- Invoice label regressions ---');
for (const label of ['No. Invoice:', 'Nomor Invoice:', 'Invoice No:', 'No Invoice', 'Invoice Number:', 'Invoice No.:']) {
  for (const heading of ['', 'INVOICE\n', 'Invoice\r\n']) {
    for (const separator of [' ', '\n']) {
      const parsed = parseInvoiceData(`${heading}${label}${separator}INV-20260421-003\nTanggal: 21 April 2026`);
      assert.equal(parsed.invoiceNumber, 'INV-20260421-003', `${heading}${label}${separator}`);
    }
  }
}
for (const invoiceNumber of ['Invoice-20260421-003', 'No-123456', 'Date/2026/001']) {
  assert.equal(parseInvoiceData(`No. Invoice: ${invoiceNumber}`).invoiceNumber, invoiceNumber);
}
for (const labelWord of ['Invoice', 'Nomor', 'Number', 'No', 'Tanggal', 'Date']) {
  assert.match(parseInvoiceData(`No. Invoice: ${labelWord}`).invoiceNumber, /^INV\/\d{8}\/GEN\/\d{8}$/);
}
for (const text of ['', 'INVOICE\nNo. Invoice:', 'No. Invoice: ???', 'No. Invoice:\nTanggal: 21 April 2026']) {
  assert.match(parseInvoiceData(text).invoiceNumber, /^INV\/\d{8}\/GEN\/\d{8}$/);
}
assert.equal(parseInvoiceData('INVOICE\nNo. Invoice:\nNo. Pesanan: 586000000000000001').invoiceNumber, '586000000000000001');
console.log('Invoice labels, standalone headings, empty/malformed values and order fallback passed.');

console.log('\n--- Append invoice regression ---');
const [firstInvoice, secondInvoice, thirdInvoice] = [
  'tokopedia-brin-cfc', 'tokopedia-multi-items', 'tokopedia-single-item'
].map(id => {
  const sample = sampleInvoices.find(invoice => invoice.id === id);
  return parseInvoiceData(sample.rawText, sample.filename);
});
const firstReceipt = mergeInvoiceData([firstInvoice]);
const renamedItem = { ...updateReceiptItem(firstReceipt.items[0], 'total', 600000), name: 'Barang diedit' };
const addedItem = { id: 'item-manual', name: 'Barang tambahan', total: 5000 };
const edits = {
  transactionDate: '30/04/2026',
  noBukti: '',
  kodeOutput: 'QA.6692',
  feeAllocationMethod: 'first_item_only',
  items: [renamedItem, addedItem],
  totalAmount: 605000,
  productDescription: 'Barang diedit, Barang tambahan'
};
const editedReceipt = { ...firstReceipt, ...edits };
const editedFields = new Set(Object.keys(edits));
const appended = appendInvoiceData(editedReceipt, [firstInvoice, secondInvoice], 1, editedFields);
const appendedAgain = appendInvoiceData(appended, [firstInvoice, secondInvoice, thirdInvoice], 2, editedFields);
for (const [receipt, parsedList] of [
  [appended, [firstInvoice, secondInvoice]],
  [appendedAgain, [firstInvoice, secondInvoice, thirdInvoice]]
]) {
  assert.equal(receipt.transactionDate, edits.transactionDate);
  assert.equal(receipt.noBukti, edits.noBukti);
  assert.equal(receipt.kodeOutput, edits.kodeOutput);
  assert.equal(receipt.feeAllocationMethod, edits.feeAllocationMethod);
  assert.equal(receipt.invoiceNumber, parsedList.map(invoice => invoice.invoiceNumber).join(', '));
  assert.equal(receipt.sourceFiles.length, parsedList.length);
  assert.deepEqual(receipt.items.map(item => item.name), [
    renamedItem.name, addedItem.name, ...parsedList.slice(1).flatMap(invoice => invoice.items.map(item => item.name))
  ]);
  assert.deepEqual(receipt.items[0], { ...renamedItem, sourceFile: firstInvoice.filename, sourceInvoice: firstInvoice.invoiceNumber, invoiceDate: edits.transactionDate });
  assert.deepEqual(receipt.items[1], addedItem);
  assert.equal(receipt.items[2].invoiceIndex, 1);
  assert.equal(receipt.items[2].extraFee, secondInvoice.otherFees);
  assert.equal(receipt.items[3].extraFee, 0);
  assert.equal(new Set(receipt.items.map(item => item.id)).size, receipt.items.length);
  assert.equal(receipt.totalAmount, edits.totalAmount + parsedList.slice(1).reduce((total, invoice) => total + invoice.totalAmount, 0));
  assert.equal(receipt.productDescription, receipt.items.map(item => item.name).join(', '));
}
assert.deepEqual(appendedAgain.items.slice(0, appended.items.length), appended.items);
console.log('Manual fields, edited/added/deleted rows, totals and fees survive repeated appends.');

const correctedIdentity = { ...firstReceipt, invoiceNumber: 'INV-KOREKSI', sellerName: 'Toko Koreksi' };
const identityFields = new Set(['invoiceNumber', 'sellerName']);
const invoiceWithNewSeller = { ...secondInvoice, sellerName: 'Toko Baru, Jakarta' };
const combinedIdentity = appendInvoiceData(correctedIdentity, [firstInvoice, invoiceWithNewSeller], 1, identityFields);
assert.equal(combinedIdentity.invoiceNumber, `INV-KOREKSI, ${secondInvoice.invoiceNumber}`);
assert.equal(combinedIdentity.sellerName, 'Toko Koreksi, Toko Baru, Jakarta');
const repeatedIdentity = appendInvoiceData(combinedIdentity, [firstInvoice, invoiceWithNewSeller, invoiceWithNewSeller], 2, identityFields);
assert.equal(repeatedIdentity.invoiceNumber, combinedIdentity.invoiceNumber);
assert.equal(repeatedIdentity.sellerName, combinedIdentity.sellerName);
console.log('Corrected numbers and sellers retain new source values without duplicates.');

const commaSellerReceipt = { ...firstReceipt, sellerName: 'Toko A, Cabang B' };
const branchSellerInvoice = { ...secondInvoice, sellerName: 'Cabang B' };
const combinedSellers = appendInvoiceData(commaSellerReceipt, [firstInvoice, branchSellerInvoice], 1, new Set(['sellerName']));
assert.equal(combinedSellers.sellerName, 'Toko A, Cabang B, Cabang B');
console.log('A comma in a manually corrected seller does not hide a distinct appended seller.');

console.log('\n--- TEST 3: Excel Injection Test ---');
assert.equal(formatKodeOutput(), '124.01.KB.6692', 'Kode Output default for preview and export');
assert.equal(formatKodeOutput('QA.6692.sDb'), 'QA.6692', 'Kode Output formatting for preview and export');
assert.equal(formatKodeOutput('QA.6692'), 'QA.6692', 'Keep a Kode Output without .sdb unchanged');
console.log('Verified shared Kode Output formatter for preview and export');

const stressRekapData = {
  transactionDate: '15/09/2024',
  kotaRekap: 'Kota Administrasi Jakarta Selatan',
  totalAmount: 123456789,
  items: [
    { name: 'Perangkat pengukuran', qty: 2, total: 100000000 },
    { name: 'Perlengkapan laboratorium', qty: 2, total: 23456789 }
  ]
};

function assertLegibleRekapFooter(sheet) {
  const totalRow = 7 + stressRekapData.items.length;
  const total = sheet.getCell(`H${totalRow}`);
  assert.equal(total.formula, withoutSubCentResidue(`SUM(H7:H${totalRow - 1})`));
  assert.equal(total.result, stressRekapData.totalAmount);
  assert.equal(sheet.getCell(`I${totalRow}`).master.address, total.address);
  assert.ok(!total.alignment.shrinkToFit, 'The nominal total uses the body font size');
  assert.equal(total.font.size, sheet.getCell('D7').font.size);

  const signRow = totalRow + 2;
  const date = sheet.getCell(`E${signRow}`);
  const role = sheet.getCell(`E${signRow + 1}`);
  assert.equal(date.value, 'Kota Administrasi Jakarta Selatan,     15 September 2024');
  assert.equal(role.value, 'a.n.Manager Program /Ketua Tim Keuangan');
  for (const cell of [date, role]) {
    assert.equal(sheet.getCell(`J${cell.row}`).master.address, cell.address);
    assert.ok(!cell.alignment.wrapText && !cell.alignment.shrinkToFit, cell.address);
    assert.ok(cell.font.size >= sheet.getCell('D7').font.size, cell.address);
  }
}

async function testExcelInjection() {
  mockBuiltInWorkbook(mock);
  const { blob: appendedBlob } = await generateKwitansiExcel({ ...appended, transactionDate: '01/05/2026' });
  const appendedWorkbook = new ExcelJS.Workbook();
  await appendedWorkbook.xlsx.load(Buffer.from(await appendedBlob.arrayBuffer()));
  const appendedRekap = appendedWorkbook.getWorksheet('Rekap');
  assert.equal(appendedRekap.getCell('I7').value, edits.transactionDate);
  assert.equal(appendedRekap.getCell('I8').value, '01/05/2026');
  assert.equal(appendedRekap.getCell('I9').value, secondInvoice.transactionDate);
  console.log('Verified corrected invoice dates survive later changes to the combined date.');

  const sample = sampleInvoices.find(invoice => invoice.id === 'tokopedia-single-item');
  const parsed = parseInvoiceData(sample.rawText, sample.filename);
  const { blob } = await generateKwitansiExcel(parsed);

  const testOutPath = path.resolve('dist/test_output_kwitansi.xlsx');
  fs.mkdirSync(path.dirname(testOutPath), { recursive: true });
  fs.writeFileSync(testOutPath, Buffer.from(await blob.arrayBuffer()));
  console.log('Output written to:', testOutPath);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(testOutPath);
  assertPortraitPrintLayout(workbook);
  const singleRekap = workbook.getWorksheet('Rekap');
  assert.equal(singleRekap.getCell('A2').alignment.wrapText, true);
  assert.equal(singleRekap.getCell('I5').value, 'TANGGAL PEMBELIAN');
  assert.ok(singleRekap.getColumn('J').width >= 12.5, 'KETERANGAN fits on one line at the template header size');
  assert.equal(singleRekap.getCell('I7').value, '15/09/2024');
  assert.equal(singleRekap.getCell('I7').alignment.wrapText, true);
  assert.equal(singleRekap.getCell('J7').alignment.wrapText, true);
  assert.equal(singleRekap.getCell('A10').value, null, 'No refund note when no item is cancelled');
  assert.ok(singleRekap.getRow(7).height > 45, 'Wrapped remarks have room on a compact row');
  for (const [sheet, cell, expected] of [
    ['KWITANSI ', 'E12', 385000],
    ['KWITANSI ', 'F12', '(Tiga Ratus Delapan Puluh Lima Ribu Rupiah)'],
    ['KWITANSI ', 'I18', 'Tangerang Selatan,  15 September 2024'],
    ['Rekap', 'B7', '124.01.KB.6692'],
    ['Rekap', 'D7', 'ESP32-WROOM-32D Development Board WiFi BLE'],
    ['Rekap', 'H7', 385000]
  ]) {
    const address = `${sheet.trim()}!${cell}`;
    const actual = workbook.getWorksheet(sheet)?.getCell(cell).value;
    assert.equal(actual, expected, address);
    console.log(`Verified cell ${address}:`, actual);
  }
  assert.equal(workbook.getWorksheet('Rekap').getCell('B7').font.color.argb, 'FF000000', 'Rekap!B7 font color');

  const multiItemSample = sampleInvoices.find(invoice => invoice.id === 'tokopedia-multi-items');
  const multiItems = Array.from({ length: 10 }, (_, idx) => multiItemSample.items[idx % multiItemSample.items.length]);
  const multiItemData = {
    ...parseInvoiceData(multiItemSample.rawText, multiItemSample.filename),
    kodeOutput: '123.45.KB.6789.sDb',
    totalAmount: multiItems.reduce((sum, item) => sum + item.total, 0),
    items: multiItems
  };
  const { blob: multiItemBlob } = await generateKwitansiExcel(multiItemData);
  const multiItemWorkbook = new ExcelJS.Workbook();
  await multiItemWorkbook.xlsx.load(Buffer.from(await multiItemBlob.arrayBuffer()));
  const kwitansiSheet = multiItemWorkbook.getWorksheet('KWITANSI ');
  for (const address of ['C3', 'H4', 'C6', 'D6', 'C11', 'C16']) {
    const cell = kwitansiSheet.getCell(address);
    assert.equal(Object.keys(cell.border || {}).length, 0, `KWITANSI!${address} border`);
    assert.notEqual(cell.alignment?.horizontal, 'center', `KWITANSI!${address} alignment`);
    assert.notEqual(cell.font?.name, 'Arial', `KWITANSI!${address} font`);
  }
  assert.equal(kwitansiSheet.getCell('C9').border?.bottom?.style, 'medium', 'KWITANSI!C9 divider');
  console.log('Verified KWITANSI layout is untouched by Rekap styling (10 items)');

  const rekapSheet = multiItemWorkbook.getWorksheet('Rekap');
  const rekapTotalRow = 7 + multiItemData.items.length;
  assert.equal(rekapSheet.getCell(`A${rekapTotalRow}`).value, 'TOTAL', 'Rekap total row');
  for (let rowNum = 7; rowNum < rekapTotalRow; rowNum++) {
    const kodeOutputCell = rekapSheet.getCell(`B${rowNum}`);
    assert.equal(kodeOutputCell.value, '123.45.KB.6789', `Rekap!${kodeOutputCell.address} code`);
    assert.equal(kodeOutputCell.font.color.argb, 'FF000000', `Rekap!${kodeOutputCell.address} font color`);
    assert.equal(rekapSheet.getCell(`H${rowNum}`).fill?.fgColor?.argb, undefined, `Rekap!H${rowNum} fill`);
    assert.equal(rekapSheet.getCell(`D${rowNum}`).alignment?.vertical, 'middle', `Rekap!D${rowNum} alignment`);
    assert.equal(rekapSheet.getRow(rowNum).height, rekapSheet.getRow(7).height, `Rekap row ${rowNum} height`);
  }
  console.log('Verified black Rekap output codes without .sdb (10 items)');
  assert.equal(rekapSheet.getCell(`H${rekapTotalRow}`).fill?.fgColor?.argb, 'FFA8D08D', 'Rekap total fill');
  const signRow = rekapTotalRow + 2;
  assert.match(rekapSheet.getCell(`E${signRow}`).value, /^Serpong,/, 'Rekap signature date');
  assert.equal(rekapSheet.getCell(`E${signRow + 5}`).value, 'Penyetuju Demo', 'Rekap signer name');
  for (const offset of [0, 1, 2, 5, 6]) {
    const row = signRow + offset;
    const cell = rekapSheet.getCell(`E${row}`);
    assert.equal(rekapSheet.getCell(`J${row}`).master.address, cell.address);
    assert.ok(!cell.alignment.wrapText, 'Rekap signature lines do not wrap');
    assert.ok(!cell.alignment.shrinkToFit, 'Rekap signature lines do not shrink');
  }
  const [signature] = rekapSheet.getImages();
  assert.equal(signature.range.tl.nativeRow, signRow + 2, 'Rekap signature image row');
  assert.equal(signature.range.tl.nativeCol, 4, 'Rekap signature image column');
  console.log('Verified Rekap rows, total and signature block (10 items)');
  const firstSample = sampleInvoices[0];
  const firstSampleData = { ...parseInvoiceData(firstSample.rawText, firstSample.filename), ...firstSample };
  firstSampleData.items = allocateOtherFees(firstSampleData.items, firstSampleData.otherFees, firstSampleData.feeAllocationMethod);
  const qaInvoices = [];
  for (const filename of ['QA-1.pdf', 'QA-odd.pdf']) {
    const text = await extractTextFromPdf(fs.readFileSync(new URL(`./fixtures/${filename}`, import.meta.url)));
    qaInvoices.push(parseInvoiceData(text, filename));
  }
  const qaFirst = mergeInvoiceData([qaInvoices[0]]);
  const manualRow = updateReceiptItem({
    id: 'item-12345', name: 'Manual freight entry', qty: 1, unit: 'Pcs', extraFee: 0
  }, 'total', 100000);
  const manualReceipt = {
    ...qaFirst,
    items: [...qaFirst.items, manualRow],
    totalAmount: 282000,
    productDescription: `${qaFirst.productDescription}, ${manualRow.name}`
  };
  const qaAppended = appendInvoiceData(manualReceipt, qaInvoices, 1, new Set(['items', 'totalAmount', 'productDescription']));
  assert.ok(qaAppended.items.some(item => item.invoiceIndex === 1), 'QA-odd products were appended');
  assert.deepEqual(qaAppended.items.find(item => item.id === manualRow.id), manualRow);
  const qaRemaining = removeInvoiceData(qaAppended, [qaInvoices[0]], 1);
  assert.deepEqual(qaRemaining.items, manualReceipt.items);
  assert.equal(qaRemaining.totalAmount, 282000);
  assert.equal(qaRemaining.productDescription, manualReceipt.productDescription);
  console.log('QA-1 manual Rp100.000 row survives appending and removing QA-odd; total stays Rp282.000.');

  const mixedData = mergeInvoiceData(qaInvoices);
  mixedData.items = allocateOtherFeesPerInvoice(mixedData.items, 'split_equal');
  mixedData.totalAmount = mixedData.items.reduce((sum, item) => sum + Number(item.total), 0);
  const negativeEditorData = mergeInvoiceData([qaInvoices[0]]);
  negativeEditorData.items = negativeEditorData.items.map((item, index) => index === 0 ? updateReceiptItem(item, 'total', -1001) : item);
  negativeEditorData.totalAmount = negativeEditorData.items.reduce((sum, item) => sum + item.total, 0);
  assert.equal(negativeEditorData.items[0].unitPrice, -500, 'Edited item retains legacy rounded metadata');
  const discountData = mergeInvoiceData([parseInvoiceData(`Tokopedia | INVOICE
No. Invoice: INV/20260421/QA/DISCOUNT
Tanggal Pembayaran: 21 April 2026
Penjual: Toko Teknik
INFO PRODUK
2 x Kabel Data USB Rp50 Rp100
1 x Adaptor HDMI Rp1.000 Rp1.000
Subtotal Produk: Rp1.100
Diskon: Rp602
Total Pembayaran: Rp498`, 'discount.pdf')]);
  assert.equal(discountData.items[0].total, -201, 'Discount allocation can produce negative Rekap lines');
  assert.equal(calculateRekap(discountData).items[0].unitPrice, -100.5);
  for (const [input, expected] of [[100.5, '100,50'], [-100.5, '-100,50'], [100.49, '100,49'], [-100.49, '-100,49'], [0, '0']]) {
    assert.equal(formatReceiptNominal(input, false), expected, `Receipt amount display for ${input}`);
  }
  for (const data of [
    { items: [{ qty: 1, total: 999999999 }] },
    firstSampleData,
    mixedData,
    negativeEditorData,
    discountData,
    { items: [{ qty: 2, total: -201 }] },
    { totalAmount: 29999.6, items: [{ qty: 3, total: 29999.6 }] },
    { totalAmount: -29999.5, items: [{ qty: 3, total: -29999.5 }] },
    { items: [{ qty: 1, total: 1000.5 }, { qty: 1, total: 2000.5 }] },
    { items: [{ qty: 2, total: 20000.01 }] },
    { items: [{ qty: 1.1, total: 11000.55 }] },
    { items: [{ qty: 2, total: 20000.99 }] },
    { items: [{ qty: 3, total: 910708.5 }] },
    { items: [], totalAmount: 0 },
    { items: [{ qty: 'invalid', total: 'invalid' }, { qty: 0, total: 10 }] },
    { totalAmount: 999, items: [{ qty: 2, total: 11, unitPrice: 100 }] }
  ]) {
    const { blob } = await generateKwitansiExcel(data);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(await blob.arrayBuffer()));
    const sheet = workbook.getWorksheet('Rekap');
    const preview = calculateRekap(data);
    const count = data.items.length || 1;
    let nominalTotal = 0;
    for (let row = 7; row < 7 + count; row++) {
      const volume = sheet.getCell(`E${row}`).value;
      const nominal = sheet.getCell(`H${row}`).value;
      const unitPrice = sheet.getCell(`G${row}`).value;
      assert.equal(unitPrice.formula, withoutSubCentResidue(`H${row}/E${row}`));
      assert.equal(unitPrice.result ?? 0, nominal / volume, `Rekap!G${row} cached quotient`);
      assert.equal(preview.items[row - 7].unitPrice, nominal / volume, `Preview row ${row} unit price`);
      assert.equal(preview.items[row - 7].qty, volume, `Preview row ${row} volume`);
      assert.equal(preview.items[row - 7].total, nominal, `Preview row ${row} nominal`);
      nominalTotal += nominal;
    }
    const nominalTotalCell = sheet.getCell(`H${7 + count}`);
    assert.equal(nominalTotalCell.formula, withoutSubCentResidue(`SUM(H7:H${6 + count})`));
    assert.equal(nominalTotalCell.result ?? 0, nominalTotal, `Rekap!${nominalTotalCell.address} cached sum`);
    const kwitansi = workbook.getWorksheet('KWITANSI ');
    assert.equal(kwitansi.getCell('E12').value, nominalTotal, 'KWITANSI uses the Rekap sum');
    if (nominalTotal === -201) {
      assert.equal(kwitansi.getCell('F12').value, '(Minus Dua Ratus Satu Rupiah)');
    }
    if (nominalTotal === 29999.6 || nominalTotal === -29999.5) {
      const { displayTotal } = calculateReceiptRekap(data);
      assert.equal(displayTotal, nominalTotal);
      assert.match(kwitansi.getCell('E12').numFmt, /#,##0\.00/);
      assert.equal(kwitansi.getCell('F12').value, nominalTotal > 0
        ? '(Dua Puluh Sembilan Ribu Sembilan Ratus Sembilan Puluh Sembilan Rupiah Enam Puluh Sen)'
        : '(Minus Dua Puluh Sembilan Ribu Sembilan Ratus Sembilan Puluh Sembilan Rupiah Lima Puluh Sen)');
    }
    if (nominalTotal === 3001) {
      assert.deepEqual(preview.items.map(item => formatReceiptNominal(item.total, false)), ['1.000,50', '2.000,50']);
      assert.equal(formatReceiptNominal(calculateReceiptRekap(data).displayTotal, false), '3.001');
      for (const address of ['H7', 'H8']) {
        assert.equal(sheet.getCell(address).numFmt, '#,##0.00;(#,##0.00);"-"');
      }
      for (const address of ['G7', 'G8']) {
        assert.equal(sheet.getCell(address).numFmt, '#,##0;(#,##0);"-"');
      }
      assert.equal(sheet.getCell('H9').numFmt, '#,##0;(#,##0);"-"');
    }
    if (nominalTotal === 20000.01) {
      const unitPrice = sheet.getCell('G7');
      assert.equal(unitPrice.result, 10000.005, 'Excel keeps the unrounded quotient');
      assert.equal(unitPrice.numFmt, '#,##0;(#,##0);"-"');
      assert.equal(formatUnitPrice(preview.items[0].unitPrice), '10.000');
    }
    if (nominalTotal === 11000.55 || nominalTotal === 20000.99) {
      const exactHalf = nominalTotal === 11000.55;
      const amount = preview.items[0].unitPrice;
      assert.equal(formatUnitPrice(amount), exactHalf ? '10.001' : '10.000');
      assert.equal(formatUnitPrice(-amount), exactHalf ? '-10.001' : '-10.000');
      assert.equal(formatUnitPrice(calculateReceiptRekap(data).items[0].unitPrice), exactHalf ? '10.001' : '10.000');
      assert.equal(sheet.getCell('G7').numFmt, '#,##0;(#,##0);"-"');
    }
    if (nominalTotal === 910708.5) {
      assert.equal(formatUnitPrice(calculateReceiptRekap(data).items[0].unitPrice), '303.570');
      assert.equal(sheet.getCell('G7').result, 303569.5, 'Excel retains the exact unit price');
      assert.equal(sheet.getCell('G7').numFmt, '#,##0;(#,##0);"-"');
      assert.equal(sheet.getCell('H7').numFmt, '#,##0.00;(#,##0.00);"-"');
      assert.equal(nominalTotalCell.numFmt, '#,##0.00;(#,##0.00);"-"');
      assert.match(kwitansi.getCell('E12').numFmt, /#,##0\.00/);
    }
    for (const col of ['E', 'F', 'G', 'J']) {
      assert.equal(sheet.getCell(`${col}${7 + count}`).value, null, `Rekap!${col}${7 + count} has no total`);
    }
    assert.deepEqual(preview.totals, { total: nominalTotal }, 'Preview only totals the nominal');
    if (nominalTotal === 999999999) {
      for (const col of ['G', 'H']) {
        assert.ok(sheet.getColumn(col).width >= 13, `Rekap!${col} fits nine-digit amounts`);
        assert.equal(sheet.getCell(`${col}7`).font.size, sheet.getCell('D7').font.size);
        assert.equal(sheet.getCell(`${col}7`).numFmt, '#,##0;(#,##0);"-"');
      }
    }
    if (data === negativeEditorData) {
      const editorRows = calculateRekap(data).items;
      const editorDisplay = formatUnitPrice(editorRows[0].unitPrice);
      const previewDisplay = formatUnitPrice(preview.items[0].unitPrice);
      assert.equal(sheet.getCell('G7').result, -500.5, 'Workbook caches -1001/2 without rounding');
      assert.equal(editorDisplay, '-501', 'Editor displays whole-rupiah unit prices');
      assert.equal(previewDisplay, '-501', 'Rekap preview matches Excel display');
      assert.equal(sheet.getCell('G7').numFmt, '#,##0;(#,##0);"-"', 'Calc G7 displays whole rupiah');
    }
    if (data === discountData) {
      assert.equal(formatUnitPrice(preview.items[0].unitPrice), '-101');
    }
  }
  console.log('Verified preview and Rekap formula caches match inputs and the nominal-only total (empty/invalid inputs and stale unit prices)');
  console.log('Verified discount allocation preserves negative decimal Rekap prices');
  console.log('Verified edited QA-1 nominal -1001 / qty 2 displays -501 in editor, preview and Excel (G7 cached -500.5)');

  const voucherInvoice = parseInvoiceData(`Tokopedia | INVOICE
No. Invoice: INV/20260421/QA/VOUCHER
Tanggal Pembayaran: 21 April 2026
Penjual: Toko Teknik
INFO PRODUK
1 x Sensor Rp100.000 Rp100.000
2 x Baut Rp5.000 Rp10.000
Subtotal Produk: Rp110.000
Diskon: Rp15.000
Total Pembayaran: Rp95.000`, 'voucher.pdf');
  const unrelatedInvoice = {
    filename: 'unrelated.pdf',
    totalAmount: 1000,
    items: [{ name: 'Adaptor', qty: 3, baseTotal: 1000 }]
  };
  for (const [invoices, expectedTotal, expectedWords] of [
    [[voucherInvoice], 0, '(Nol Rupiah)'],
    [[voucherInvoice, unrelatedInvoice], 1000, '(Seribu Rupiah)']
  ]) {
    const receipt = mergeInvoiceData(invoices);
    assert.deepEqual(receipt.items.slice(0, 2).map(item => item.total), [92500, 2500]);
    const items = deleteReceiptItem(receipt.items, 0, receipt.feeAllocationMethod);
    const totalAmount = items.reduce((sum, item) => sum + item.total, 0);
    assert.equal(items[0].total, -5000);

    const data = { ...receipt, items, totalAmount };
    const preview = calculateReceiptRekap(data);
    assert.equal(preview.items[0].total, 0);
    assert.equal(preview.items[0].unitPrice, 0);
    assert.equal(preview.totals.total, expectedTotal);
    assert.equal(data.items[0].total, -5000, 'Preview and export leave editable amounts unchanged');

    const { blob } = await generateKwitansiExcel(data);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await blob.arrayBuffer());
    const kwitansi = workbook.getWorksheet('KWITANSI ');
    const rekap = workbook.getWorksheet('Rekap');
    assert.equal(kwitansi.getCell('E12').value, preview.totals.total);
    assert.equal(kwitansi.getCell('F12').value, expectedWords);
    assert.equal(rekap.getCell('H7').value, 0);
    assert.equal(rekap.getCell('G7').formula, withoutSubCentResidue('H7/E7'));
    assert.equal(rekap.getCell('G7').result, 0);
    const lastRow = 6 + items.length;
    const total = rekap.getCell(`H${lastRow + 1}`);
    assert.equal(total.formula, withoutSubCentResidue(`SUM(H7:H${lastRow})`));
    assert.equal(total.result, expectedTotal);
    if (invoices.length > 1) {
      assert.equal(rekap.getCell('H8').value, 1000);
      assert.deepEqual(rekap.getCell('G8').value, { formula: withoutSubCentResidue('H8/E8'), result: 1000 / 3 });
    }
  }
  console.log('Verified oversized discounts export as zero and leave other invoices unchanged.');

  const oversizedPdfText = `Tokopedia | INVOICE
No. Invoice: INV/20260421/QA/OVERSIZED
Tanggal Pembayaran: 21 April 2026
Penjual: Toko Teknik
INFO PRODUK
1 x Sensor Rp100.000 Rp100.000
2 x Baut Rp5.000 Rp10.000
Subtotal Produk: Rp110.000
Diskon: Rp120.000`;
  for (const [declaration, expectedTotal] of [
    ['', 110000],
    ['Total Pembayaran: Rp0', 0],
    ['Total Pembayaran: -Rp10.000', -10000],
    ['Total Pembayaran: Rp-10.000', -10000],
    ['Total Pembayaran: − Rp10.000', -10000]
  ]) {
    const parsed = parseInvoiceData(`${oversizedPdfText}\n${declaration}`, 'oversized.pdf');
    assert.equal(parsed.totalAmount, expectedTotal, declaration);
    assert.equal(parsed.subtotalProducts, 110000);
    assert.equal(parsed.otherFees, expectedTotal - 110000);
    const data = mergeInvoiceData([parsed]);
    if (!declaration) continue;
    const preview = calculateReceiptRekap(data);
    assert.equal(preview.displayTotal, 0);
    const expectedRows = expectedTotal < 0 ? [0, 0] : [45000, -45000];
    assert.deepEqual(preview.items.map(item => item.total), expectedRows);
    const { blob } = await generateKwitansiExcel(data);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await blob.arrayBuffer());
    const kwitansi = workbook.getWorksheet('KWITANSI ');
    const rekap = workbook.getWorksheet('Rekap');
    assert.equal(kwitansi.getCell('E12').value, 0);
    assert.equal(kwitansi.getCell('F12').value, '(Nol Rupiah)');
    assert.deepEqual(['H7', 'H8'].map(address => rekap.getCell(address).value), expectedRows);
    assert.equal(rekap.getCell('H9').result, 0);
  }
  console.log('Verified explicit zero and signed PDF totals reach the zero-value preview and workbook.');

  for (const [amount, expectedTotal] of [
    ['Rp. 95000', 95000],
    ['-Rp. 95000', -95000],
    ['Rp. 95000,00', 95000],
    ['-Rp95000,50', -95000.5],
    ['Rp. 95.000', 95000],
    ['Rp. 95.000,00', 95000],
    ['Rp95,000', 95000]
  ]) {
    const parsed = parseInvoiceData(`${oversizedPdfText}\nTotal Pembayaran: ${amount}`, 'oversized.pdf');
    assert.equal(parsed.totalAmount, expectedTotal, amount);
  }

  const shopeeOrderText = `Shopee
Rincian Pesanan
Kabel Data
Rp50.000 x2`;
  for (const [declaration, expectedTotal] of [
    ['Total Pesanan (1 produk) Rp0', 0],
    ['Total Pesanan (1 produk) -Rp10.000', -10000],
    ['Total Pesanan (1 produk) Rp. 95000', 95000],
    ['Total Pesanan (1 produk) Rp. 95000,00', 95000],
    ['Total Pesanan:', 100000],
    ['Total Pesanan (1 produk) Rp100.000\nTotal Pembayaran Rp0', 0]
  ]) {
    const parsed = parseInvoiceData(`${shopeeOrderText}\n${declaration}`, 'Shopee.pdf');
    assert.deepEqual(parsed.items.map(item => item.baseTotal), [100000]);
    assert.equal(parsed.totalAmount, expectedTotal, declaration);
  }

  const signedBundle = mergeInvoiceData([voucherInvoice, {
    ...unrelatedInvoice,
    totalAmount: 20000,
    items: [{ name: 'Adaptor', qty: 1, baseTotal: 20000 }]
  }]);
  const signedItems = signedBundle.items.map((item, index) =>
    index === 0 ? updateReceiptItem(item, 'total', -20000) : item);
  const signedTotal = signedItems.reduce((sum, item) => sum + item.total, 0);
  assert.equal(signedItems[0].baseTotal + signedItems[1].baseTotal, -2500);
  const { blob: signedBlob } = await generateKwitansiExcel({
    ...signedBundle, items: signedItems, totalAmount: signedTotal
  });
  const signedWorkbook = new ExcelJS.Workbook();
  await signedWorkbook.xlsx.load(await signedBlob.arrayBuffer());
  const signedRekap = signedWorkbook.getWorksheet('Rekap');
  assert.deepEqual(['H7', 'H8', 'H9'].map(address => signedRekap.getCell(address).value), [-20000, 2500, 20000]);
  assert.equal(signedRekap.getCell('H10').result, 2500);
  assert.equal(signedWorkbook.getWorksheet('KWITANSI ').getCell('E12').value, 2500);

  for (const col of ['F', 'G', 'I', 'J']) {
    const width = kwitansiSheet.getColumn(col).width;
    assert.ok(Math.abs(width - 9) < 0.01, `KWITANSI column ${col} width ${width}`);
  }
  console.log('Verified KWITANSI keeps the template column widths');

  const { blob: stressBlob } = await generateKwitansiExcel(stressRekapData);
  const stressWorkbook = new ExcelJS.Workbook();
  await stressWorkbook.xlsx.load(await stressBlob.arrayBuffer());
  assertPortraitPrintLayout(stressWorkbook);
  assertLegibleRekapFooter(stressWorkbook.getWorksheet('Rekap'));

  const extremeCity = 'Kota Administrasi Jakarta Selatan Wilayah Metropolitan dan Kawasan Pemerintahan Regional Terpadu';
  const { blob: extremeCityBlob } = await generateKwitansiExcel({ ...stressRekapData, kotaRekap: extremeCity });
  const extremeCityWorkbook = new ExcelJS.Workbook();
  await extremeCityWorkbook.xlsx.load(await extremeCityBlob.arrayBuffer());
  const extremeDate = extremeCityWorkbook.getWorksheet('Rekap').getCell(`E${9 + stressRekapData.items.length}`);
  assert.equal(extremeDate.value, `${extremeCity},     15 September 2024`);
  assert.equal(extremeDate.alignment.shrinkToFit, true, 'An oversized city/date line shrinks to stay visible');
  assert.ok(!extremeDate.alignment.wrapText, 'The oversized city/date still stays on one line');

  console.log('Verified a large Rekap total and long signature lines use full-sized text');
  console.log('ALL TESTS PASSED!');
}

function assertPortraitPrintLayout(workbook) {
  for (const name of ['KWITANSI ', 'Rekap']) {
    const { orientation, fitToPage, fitToWidth, fitToHeight } = workbook.getWorksheet(name).pageSetup;
    assert.deepEqual(
      { orientation, fitToPage, fitToWidth, fitToHeight },
      { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
      name.trim()
    );
  }
  const rekap = workbook.getWorksheet('Rekap');
  assert.equal(rekap.pageSetup.horizontalCentered, true, 'Rekap is centered horizontally when printed');
  assert.ok(!workbook.getWorksheet('KWITANSI ').pageSetup.horizontalCentered, 'KWITANSI print alignment is unchanged');
  assert.equal(rekap.pageSetup.paperSize, 9, 'Rekap uses A4');
  assert.ok(rekap.columns.slice(0, 10).reduce((sum, column) => sum + column.width, 0) <= 94,
    'Rekap keeps all ten columns within the compact print width');
}

testExcelInjection().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
