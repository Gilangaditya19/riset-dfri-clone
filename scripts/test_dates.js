import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mockBuiltInWorkbook } from './fixtures/builtInWorkbook.js';
import ExcelJS from 'exceljs';
import { formatTransactionDate, mergeInvoiceData, parseInvoiceData } from '../src/kwitanku/utils/extractor.js';
import { generateKwitansiExcel, generateKwitansiFilename } from '../src/kwitanku/utils/excelGenerator.js';
import { sampleInvoices } from '../src/kwitanku/data/sampleInvoices.js';

test('edited single-file and multi-file dates override stale text in filename and workbook', async ({ mock }) => {
  mockBuiltInWorkbook(mock);
  const invoices = sampleInvoices.slice(0, 2).map(s => ({ ...parseInvoiceData(s.rawText, s.filename), ...s }));
  for (const data of [mergeInvoiceData(invoices.slice(0, 1)), mergeInvoiceData(invoices)]) {
    data.transactionDate = '26/04/2026';
    assert.notEqual(data.transactionDateText, '26 April 2026');
    assert.equal(formatTransactionDate(data.transactionDate, data.transactionDateText), '26 April 2026');
    const expectedFilename = `KWITANSI PEMBELIAN (${data.pembelianKe}) 26 April 2026.xlsx`;
    assert.equal(generateKwitansiFilename(data), expectedFilename);
    const { blob, filename } = await generateKwitansiExcel(data);
    assert.equal(filename, expectedFilename);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await blob.arrayBuffer());
    assert.equal(workbook.worksheets[0].getCell('I18').value, 'Tangerang Selatan,  26 April 2026');
    const footer = workbook.worksheets[1].getCell(`E${7 + data.items.length + 2}`).value;
    assert.equal(footer, 'Serpong,     26 April 2026');
  }
});

test('workbook export reports an unavailable built-in workbook', async ({ mock }) => {
  const fetch = mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  await assert.rejects(generateKwitansiExcel({}), /Gagal memuat template Excel default/);
  assert.deepEqual(fetch.mock.calls[0].arguments, ['/kwitanku/template_kwitansi.xlsx']);
});

test('partial, empty and impossible dates use safe fallback text', () => {
  for (const value of ['', null, undefined, '26/04/', 'not a date', '31/04/2026', '29/02/2025', '00/04/2026', '26/13/2026', '26/00/2026']) {
    assert.equal(formatTransactionDate(value, '27 Oktober 2026'), '27 Oktober 2026');
    assert.equal(formatTransactionDate(value), '');
    assert.equal(generateKwitansiFilename({ transactionDate: value, transactionDateText: '27 Oktober 2026' }), 'KWITANSI PEMBELIAN (1) 27 Oktober 2026.xlsx');
  }
  assert.equal(formatTransactionDate('29/02/2024'), '29 Februari 2024');
  assert.equal(formatTransactionDate('1/1/2026'), '1 Januari 2026');
});
