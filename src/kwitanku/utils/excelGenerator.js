import ExcelJS from 'exceljs';
import { terbilang } from './terbilang.js';
import { formatTransactionDate } from './extractor.js';
import { calculateReceiptRekap, getCancellationReason, getRekapItemDescription } from './rekap.js';
import { MONEY_ZERO_TOLERANCE, roundMoney } from './money.js';
import { getCustomRekapColumnLabel, getOmittedRekapColumns } from './rekapColumns.js';
import { remapRekapReferences } from './rekapReferences.js';

export function formatKodeOutput(kodeOutput) {
  return String(kodeOutput || '124.01.KB.6692').replace(/\.sdb/gi, '');
}

function receiptAmountFormula(expression, result) {
  return { formula: `IF(ABS(${expression})<${MONEY_ZERO_TOLERANCE},0,${expression})`, result };
}

export async function generateKwitansiExcel(data) {
  const response = await fetch('/kwitanku/template_kwitansi.xlsx');
  if (!response.ok) {
    throw new Error('Gagal memuat template Excel default');
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await response.arrayBuffer());
  workbook.worksheets.forEach(keepTemplateColumnWidths);

  const wsKwitansi = workbook.getWorksheet('KWITANSI ') ||
                     workbook.getWorksheet('KWITANSI') ||
                     workbook.worksheets[0];

  if (!wsKwitansi) {
    throw new Error('Lembar KWITANSI tidak ditemukan di berkas template');
  }
  setPortraitPrintLayout(wsKwitansi);

  const noBukti = data.noBukti || '2.12/PRTP-ORPA/SBKU/KWT/2026';
  const tahunAnggaran = data.tahunAnggaran ? (isNaN(data.tahunAnggaran) ? data.tahunAnggaran : Number(data.tahunAnggaran)) : 2026;
  const mataAnggaran = data.mataAnggaran ? (isNaN(data.mataAnggaran) ? data.mataAnggaran : Number(data.mataAnggaran)) : 521211;
  const jenisPengeluaran = data.jenisPengeluaran || 'Belanja Barang Non Operasional Lainnya';
  const terimaDari = data.terimaDari || 'Penanggung Jawab Anggaran SBK Risnov ORPA/Deputi Fasilitas Riset dan Inovasi - BRIN';
  const { items, totals, refundNote, displayTotal } = calculateReceiptRekap(data);
  const terbilangText = `(${terbilang(displayTotal)})`;
  const rawNamaKegiatan = data.namaKegiatan || 'Pembelian bahan kegiatan risnov';
  const namaKegiatan = rawNamaKegiatan
    .replace(/(?:(?:di|pada)\s+)?(?:PT\.?\s*)?Shopee(?:\s+International)?(?:\s+Indonesia)?/gi, '')
    .replace(/\bShopee(?:Pay)?\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const kotaKwitansi = data.kotaKwitansi || 'Tangerang Selatan';
  const tanggalKwitansiText = formatTransactionDate(data.transactionDate, data.transactionDateText || '');
  const pejabatMenyetujui = data.pejabatMenyetujui || 'Penyetuju Demo';
  const nipMenyetujui = data.nipMenyetujui ? (data.nipMenyetujui.startsWith('NIP.') ? data.nipMenyetujui : `NIP. ${data.nipMenyetujui}`) : 'NIP. 000000000000000001';
  const pejabatMembayarkan = data.pejabatMembayarkan || 'Bendahara Demo';
  const nipMembayarkan = data.nipMembayarkan ? (data.nipMembayarkan.startsWith('NIP.') ? data.nipMembayarkan : `NIP. ${data.nipMembayarkan}`) : 'NIP. 000000000000000002';
  const pejabatMenerima = data.pejabatMenerima || 'Terlampir';

  wsKwitansi.getCell('H4').value = `Bukti No. ${noBukti}`;
  wsKwitansi.getCell('E6').value = tahunAnggaran;
  wsKwitansi.getCell('E7').value = mataAnggaran;
  wsKwitansi.getCell('E8').value = jenisPengeluaran;
  wsKwitansi.getCell('E11').value = terimaDari;
  const receiptNominal = wsKwitansi.getCell('E12');
  receiptNominal.value = totals.total;
  if (!Number.isInteger(displayTotal)) {
    receiptNominal.numFmt = receiptNominal.numFmt?.includes('#,##0')
      ? receiptNominal.numFmt.replace(/#,##0(?:\.[0#]+)?/g, '#,##0.00')
      : '#,##0.00';
  }
  wsKwitansi.getCell('F12').value = terbilangText;
  wsKwitansi.getCell('E13').value = namaKegiatan;
  wsKwitansi.getCell('D16').value = ': Dokumen terlampir';
  wsKwitansi.getCell('I18').value = `${kotaKwitansi},  ${tanggalKwitansiText}`;
  wsKwitansi.getCell('C24').value = pejabatMenyetujui;
  wsKwitansi.getCell('C25').value = nipMenyetujui;
  wsKwitansi.getCell('F24').value = pejabatMembayarkan;
  wsKwitansi.getCell('F25').value = nipMembayarkan;
  wsKwitansi.getCell('I24').value = pejabatMenerima;

  const wsRekap = workbook.getWorksheet('Rekap') ||
                  workbook.getWorksheet('rekap') ||
                  workbook.worksheets[1];

  if (wsRekap) {
    const totRowNum = 7 + items.length;
    const omitted = getOmittedRekapColumns(data);
    const customColumns = data.customRekapColumns ?? [];
    const retained = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter(column => !omitted.has(column));
    const columnAt = column => column - [...omitted].filter(removed => removed < column).length
      + (column > 10 ? customColumns.length : 0);
    const columnLetter = column => wsRekap.getColumn(columnAt(column)).letter;
    const lastColumn = retained.length + customColumns.length;
    const resized = omitted.size > 0 || customColumns.length > 0;
    if (resized) resizeRekapColumns(wsRekap, omitted, columnAt, customColumns.length);
    setPortraitPrintLayout(wsRekap);
    wsRekap.pageSetup.horizontalCentered = true;
    const rekapWidths = [4, 8, 7.5, 16, 4.5, 4.5, 13, 13, 11, 12.5]
      .filter((_, index) => !omitted.has(index + 1));
    const customWidth = 15;
    rekapWidths.push(...customColumns.map(() => customWidth));
    wsRekap.pageSetup.paperSize = 9;
    wsRekap.pageSetup.margins = {
      header: 0.3, footer: 0.3,
      ...wsRekap.pageSetup.margins,
      left: 0.2, right: 0.2, top: 0.75, bottom: 0.75
    };
    isolateCellStyles(wsRekap);
    wsRekap.getCell('A1').value = data.judulPengadaanRekap || 'PENGADAAN BELANJA BAHAN';
    const rawSubJudul = data.subJudulPengadaanRekap || 'Perancangan  - Tahap 2  a.n. Peneliti Contoh';
    const subJudul = rawSubJudul
      .replace(/(?:(?:di|pada)\s+)?(?:PT\.?\s*)?Shopee(?:\s+International)?(?:\s+Indonesia)?/gi, '')
      .replace(/\bShopee(?:Pay)?\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    wsRekap.getCell('A2').value = subJudul;
    wsRekap.getCell('A3').value = 'ORGANISASI RISET PENERBANGAN DAN ANTARIKSA';
    rekapWidths.forEach((width, index) => {
      wsRekap.getColumn(index + 1).width = width;
    });
    for (let n = 1; n <= 3; n++) {
      const row = wsRekap.getRow(n);
      const cell = row.getCell(1);
      const titleWidths = rekapWidths.filter((_, index) => row.findCell(index + 1)?.master === cell);
      if (titleWidths.length < 2) continue;
      const titleWidth = titleWidths.reduce((sum, width) => sum + width, 0);
      cell.alignment = { ...cell.alignment, wrapText: true };
      const height = wrappedTextLines(cell.value, titleWidth) * 15;
      row.height = Math.max(row.height || 0, Math.min(409, height));
    }
    const header = wsRekap.getRow(5);
    header.height = Math.max(header.height || 0, 36);
    customColumns.forEach((column, index) => {
      const cell = header.getCell(retained.length + index + 1);
      const label = getCustomRekapColumnLabel(column);
      cell.style = { ...header.getCell(1).style };
      cell.value = label;
      wsRekap.mergeCells(`${cell.address}:${wsRekap.getRow(6).getCell(cell.col).address}`);
      header.height = Math.min(409, Math.max(header.height, wrappedTextLines(label, customWidth) * 13 + 4));
    });
    header.eachCell(cell => {
      if (cell.master === cell) {
        cell.alignment = { ...cell.alignment, wrapText: true };
      }
    });

    const kodeOutput = formatKodeOutput(data.kodeOutput);
    const tanggalRekap = data.transactionDate || '27/10/2026';
    const keteranganRekap = getRekapItemDescription(data) || null;

    const thin = { style: 'thin', color: { argb: 'FF000000' } };
    const borderAllThin = { top: thin, left: thin, bottom: thin, right: thin };
    const fontRegular = { name: 'Calibri', size: 10.75, color: { argb: 'FF000000' } };
    const fontCancelled = { ...fontRegular, color: { argb: 'FFFF0000' } };
    const fontBold = { ...fontRegular, bold: true };
    const fontSign = { ...fontRegular, size: 12 };
    const fillHeader = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFA8D08D' } };
    const numFmtAccounting = '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)';
    const numFmtAmount = '#,##0;(#,##0);"-"';
    const numFmtNominal = amount => Number.isInteger(roundMoney(amount)) ? numFmtAmount : '#,##0.00;(#,##0.00);"-"';
    const middle = (extra = {}) => ({ vertical: 'middle', ...extra });

    const oldMerges = [...(wsRekap.model.merges || [])];
    oldMerges.forEach(range => {
      const match = range.match(/^[A-Z]+(\d+):[A-Z]+(\d+)$/);
      if (match && parseInt(match[1], 10) >= 7) {
        try { wsRekap.unMergeCells(range); } catch {}
      }
    });

    const maxR = Math.max(wsRekap.rowCount, 40);
    for (let r = 7; r <= maxR; r++) {
      const row = wsRekap.getRow(r);
      row.height = undefined;
      for (let c = 1; c <= lastColumn; c++) {
        const cell = row.getCell(c);
        cell.value = null;
        cell.style = {};
      }
    }

    items.forEach((it, idx) => {
      const rowNum = 7 + idx;
      const { qty: vol, total: nom, unitPrice: hrgSat } = it;

      const r = wsRekap.getRow(rowNum);
      const values = [idx + 1, kodeOutput, mataAnggaran, it.name, vol, it.unit || 'Pcs',
        receiptAmountFormula(`${columnLetter(8)}${rowNum}/${columnLetter(5)}${rowNum}`, hrgSat),
        nom, it.invoiceDate || tanggalRekap, it.cancelled ? getCancellationReason(it) : keteranganRekap];
      const wrappedColumns = [2, 3, 4, 6, 9, 10];
      for (const c of retained) {
        const cell = r.getCell(columnAt(c));
        cell.value = values[c - 1];
        cell.font = it.cancelled && c > 1 ? fontCancelled : fontRegular;
        cell.border = borderAllThin;
        if ([5, 7, 8].includes(c)) {
          cell.numFmt = c === 5 ? numFmtAccounting : c === 7 ? numFmtAmount : numFmtNominal(nom);
          cell.alignment = middle({ shrinkToFit: true });
        } else if ([1, 2, 3, 9].includes(c)) {
          cell.alignment = middle({ horizontal: 'center', wrapText: true });
        } else {
          cell.alignment = middle(c === 4 ? { horizontal: 'left', wrapText: true } : { wrapText: true });
        }
      }

      let lines = Math.max(...wrappedColumns.filter(c => !omitted.has(c)).map(c =>
        wrappedTextLines(values[c - 1], rekapWidths[columnAt(c) - 1])));
      customColumns.forEach(({ id }, index) => {
        const cell = r.getCell(retained.length + index + 1);
        cell.value = it.customRekapValues?.[id] || null;
        cell.font = fontRegular;
        cell.border = borderAllThin;
        cell.alignment = middle({ horizontal: 'left', wrapText: true });
        lines = Math.max(lines, wrappedTextLines(cell.value, customWidth));
      });
      r.height = Math.min(409, Math.max(30, lines * 13 + 4));
    });

    const totRow = wsRekap.getRow(totRowNum);
    totRow.height = 34.5;
    wsRekap.mergeCells(`A${totRowNum}:${columnLetter(4)}${totRowNum}`);
    const nominalColumn = columnLetter(8);
    if (!omitted.has(9)) wsRekap.mergeCells(`${nominalColumn}${totRowNum}:${columnLetter(9)}${totRowNum}`);
    totRow.getCell(1).value = 'TOTAL';
    const totalNominal = totRow.getCell(columnAt(8));
    totalNominal.value = items.length
      ? receiptAmountFormula(`SUM(${nominalColumn}7:${nominalColumn}${totRowNum - 1})`, totals.total)
      : totals.total;

    for (let c = 1; c <= lastColumn; c++) {
      const cell = totRow.getCell(c);
      cell.font = fontBold;
      cell.fill = fillHeader;
      cell.border = borderAllThin;
      cell.alignment = middle();
      if (c >= columnAt(5) && c <= retained.length) cell.numFmt = numFmtAccounting;
    }
    totRow.getCell(1).alignment = middle({ horizontal: 'center' });
    totalNominal.alignment = middle({ horizontal: 'left' });
    totalNominal.numFmt = numFmtNominal(displayTotal);

    const kotaRekap = data.kotaRekap || 'Serpong';
    const signRow = totRowNum + 2;
    const signColumn = columnLetter(5);
    const signColumnIndex = columnAt(5) - 1;
    const signWidth = rekapWidths.slice(signColumnIndex)
      .reduce((sum, width) => sum + width, 0);
    const imageBounds = { left: 1, right: rekapWidths.length };
    const imageRows = placeRekapSignatureImages(wsRekap, signRow + 2, signColumnIndex, imageBounds, resized);
    const signerOffset = 3 + Math.max(2, imageRows);
    const lastSignerRow = signRow + signerOffset + 1;
    const lastColumnLetter = wsRekap.getColumn(lastColumn).letter;
    if (resized) {
      wsRekap.pageSetup.printArea = `A1:${lastColumnLetter}${lastSignerRow}`;
    }
    const signLines = [
      [0, `${kotaRekap},     ${tanggalKwitansiText}`, fontSign, 19.5],
      [1, 'a.n.Manager Program /Ketua Tim Keuangan', fontRegular, 15.75],
      [2, 'Badan Riset  dan Inovasi Nasional', fontRegular, 15.75],
      [signerOffset, pejabatMenyetujui, fontSign, 15.75],
      [signerOffset + 1, nipMenyetujui, fontSign, 15.75]
    ];
    for (const [offset, value, font, height] of signLines) {
      const rowNum = signRow + offset;
      wsRekap.mergeCells(`${signColumn}${rowNum}:${lastColumnLetter}${rowNum}`);
      const cell = wsRekap.getCell(`${signColumn}${rowNum}`);
      cell.value = value;
      cell.font = font;
      cell.alignment = middle({ horizontal: 'left' });
      if (offset === 0 && signatureDateExceedsWidth(value, font.size, signWidth)) {
        cell.alignment.shrinkToFit = true;
      }
      const row = wsRekap.getRow(rowNum);
      row.height = height;
      if (offset >= signerOffset) row.hidden = false;
    }
    if (refundNote) {
      const noteRow = signRow;
      wsRekap.mergeCells(`A${noteRow}:${columnLetter(4)}${noteRow}`);
      const cell = wsRekap.getCell(`A${noteRow}`);
      cell.value = `KETERANGAN:\n${refundNote}`;
      cell.font = fontBold;
      cell.alignment = middle({ horizontal: 'left', wrapText: true });
      const noteWidth = rekapWidths.slice(0, signColumnIndex).reduce((sum, width) => sum + width, 0);
      const lines = wrappedTextLines(cell.value, noteWidth * 6, text => estimatePrintedTextWidth(text, fontBold.size));
      const row = wsRekap.getRow(noteRow);
      row.height = Math.max(row.height || 0, lines * 14 + 4);
    }
  }

  workbook.worksheets.forEach(anchorPrintAreaRows);
  const uint8Array = await workbook.xlsx.writeBuffer();
  const blob = new Blob([uint8Array], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  const filename = generateKwitansiFilename(data);

  return {
    blob,
    filename,
    download: () => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };
}

function setPortraitPrintLayout(worksheet) {
  Object.assign(worksheet.pageSetup, {
    orientation: 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0
  });
}

// ExcelJS writes print areas by prefixing "$" to each corner, so "A5:D11"
// becomes "$A5:$D11"; LibreOffice ignores that relative-row range.
function anchorPrintAreaRows(worksheet) {
  const { printArea } = worksheet.pageSetup;
  if (!printArea) return;
  worksheet.pageSetup.printArea = printArea.split('&&')
    .map(range => range.replace(/([A-Z]+)\$?(\d+)/gi, '$1$$$2'))
    .join('&&');
}

function getRekapRanges(worksheet, ranges) {
  return ranges.flatMap(area => {
    const bounds = area.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
    if (!bounds) return [];
    return [{
      left: worksheet.getColumn(bounds[1]).number,
      right: worksheet.getColumn(bounds[3]).number,
      top: Number(bounds[2]),
      bottom: Number(bounds[4])
    }];
  });
}

function resizeRekapColumns(sheet, omitted, columnAt, added) {
  const lastOriginalColumn = columnAt(11) - added - 1;
  const formulas = [];
  sheet.eachRow(row => row.eachCell(cell => {
    if (cell.formula && !omitted.has(cell.col)) {
      formulas.push({ row: cell.row, column: cell.col, formula: cell.formula, result: cell.result });
    }
  }));
  const remapFormula = formula => remapRekapReferences(formula, sheet, omitted, columnAt);
  const mapRange = ({ left, right, top, bottom }) => {
    while (omitted.has(left)) left++;
    while (omitted.has(right)) right--;
    return left <= right ? { left: columnAt(left), right: columnAt(right), top, bottom } : null;
  };
  const formatRange = ({ left, right, top, bottom }) =>
    `${sheet.getColumn(left).letter}${top}:${sheet.getColumn(right).letter}${bottom}`;
  const merges = getRekapRanges(sheet, sheet.model.merges || []).map(range => {
    const master = sheet.getCell(range.top, range.left);
    const { value, style } = master;
    const styles = [];
    for (let row = range.top; row <= range.bottom; row++) {
      for (let column = range.left; column <= range.right; column++) {
        const cell = sheet.getCell(row, column);
        styles.push([cell, cell.style]);
      }
    }
    sheet.unMergeCells(formatRange(range));
    for (const [cell, originalStyle] of styles) cell.style = originalStyle;
    if (range.top >= 5 && range.top <= 6 && omitted.has(range.left)) return null;
    const mapped = mapRange(range);
    return mapped && { ...mapped, value, style, movedMaster: omitted.has(range.left) };
  });
  for (const column of [...omitted].sort((a, b) => b - a)) sheet.spliceColumns(column, 1);
  if (added) sheet.spliceColumns(lastOriginalColumn + 1, 0, ...Array.from({ length: added }, () => []));
  for (const merge of merges.filter(Boolean)) {
    const { left, right, top, bottom, value, style, movedMaster } = merge;
    if (movedMaster) Object.assign(sheet.getCell(top, left), { value, style });
    if (left !== right || top !== bottom) sheet.mergeCellsWithoutStyle(formatRange(merge));
  }
  for (const { row, column, formula, result } of formulas) {
    const remapped = remapFormula(formula);
    sheet.getCell(row, columnAt(column)).value = { formula: remapped, result: remapped.includes('#REF!') ? undefined : result };
  }
  if (formulas.length) sheet.workbook.calcProperties.fullCalcOnLoad = true;
}

function rekapImageFits(worksheet, { tl, br, ext }, shift, right) {
  if (br) {
    const end = br.nativeCol + shift;
    return end < right || (end === right && br.nativeColOff === 0);
  }
  const start = tl.nativeCol + shift;
  return tl.nativeColOff / 9525 + ext.width <= rekapImageWidth(worksheet, start, right);
}

function rekapImageWidth(worksheet, start, right) {
  let pixels = 0;
  for (let column = start + 1; column <= right; column++) {
    const width = worksheet.getColumn(column).width ?? worksheet.properties.defaultColWidth ?? 8.43;
    pixels += Math.floor(width * 7);
  }
  return pixels;
}

function fitRekapImage(worksheet, range, preferredColumn, { left, right }) {
  const { tl, br, ext } = range;
  let start = Math.max(left - 1, Math.min(preferredColumn, right - 1));
  while (start > left - 1 && !rekapImageFits(worksheet, range, start - tl.nativeCol, right)) start--;
  if (br) {
    const end = br.nativeCol + start - tl.nativeCol;
    if (end >= right) br.nativeColOff = 0;
    br.nativeCol = Math.min(end, right);
  } else if (!rekapImageFits(worksheet, range, start - tl.nativeCol, right)) {
    tl.nativeColOff = 0;
    const available = rekapImageWidth(worksheet, start, right);
    ext.height *= available / ext.width;
    ext.width = available;
  }
  tl.nativeCol = start;
}

function placeRekapSignatureImages(worksheet, firstRow, firstColumn, { left, right }, resized) {
  const images = worksheet.getImages().filter(({ range }) => range.tl.nativeRow >= 6)
    .sort((a, b) => a.range.tl.nativeRow - b.range.tl.nativeRow ||
      a.range.tl.nativeRowOff - b.range.tl.nativeRowOff);
  if (!images.length) return 0;

  const leftmostCol = Math.min(...images.map(({ range: { tl, br } }) =>
    Math.min(tl.nativeCol, br?.nativeCol ?? tl.nativeCol)
  ));
  const emusPerPoint = 12700;
  const emusPerPixel = 9525;
  const minColShift = left - 1 - leftmostCol;
  let colShift = Math.max(minColShift, firstColumn - images[0].range.tl.nativeCol);
  while (colShift > minColShift && !images.every(({ range }) => rekapImageFits(worksheet, range, colShift, right))) colShift--;
  const rowHeight = (worksheet.properties.defaultRowHeight || 15) * emusPerPoint;
  let nextRow = firstRow;
  for (const { range } of images) {
    const { tl, br, ext } = range;
    if (resized) fitRekapImage(worksheet, range, tl.nativeCol + colShift, { left, right });
    else {
      tl.nativeCol += colShift;
      if (br) br.nativeCol += colShift;
    }
    const bottom = br
      ? (br.nativeRow - tl.nativeRow) * rowHeight + br.nativeRowOff
      : tl.nativeRowOff + ext.height * emusPerPixel;
    const rowShift = nextRow - tl.nativeRow;
    tl.nativeRow += rowShift;
    if (br) {
      br.nativeRow += rowShift;
    }
    nextRow += Math.max(1, Math.ceil(bottom / rowHeight));
  }
  return nextRow - firstRow;
}

function signatureDateExceedsWidth(text, fontSize, columnWidth) {
  // Compare estimated glyph widths with the merged columns, allowing for cell padding.
  return estimatePrintedTextWidth(text, fontSize) + 2 > columnWidth * 6;
}

function estimatePrintedTextWidth(text, fontSize) {
  let emWidth = 0;
  for (const glyph of text) {
    if (/[ilIjtfr .,]/.test(glyph)) emWidth += 0.33;
    else if (/[MW@%&]/.test(glyph) || glyph.codePointAt(0) > 0x024f) emWidth += 1;
    else if (/[A-Z]/.test(glyph)) emWidth += 0.72;
    else if (/[0-9]/.test(glyph)) emWidth += 0.64;
    else emWidth += 0.59;
  }
  return emWidth * fontSize;
}

function wrappedTextLines(text, width, measure = word => word.length) {
  const lineWidth = Math.max(1, Math.floor(width));
  const spaceWidth = measure(' ');
  return String(text ?? '').split(/\r?\n/).reduce((lines, paragraph) => {
    let used = 0;
    for (const word of paragraph.trim().split(/\s+/)) {
      const wordWidth = measure(word);
      if (used && used + spaceWidth + wordWidth > lineWidth) {
        lines++;
        used = 0;
      }
      if (used) used += spaceWidth;
      const extraLines = Math.max(0, Math.ceil(wordWidth / lineWidth) - 1);
      lines += extraLines;
      used += wordWidth - extraLines * lineWidth;
    }
    return lines + 1;
  }, 0);
}

// ExcelJS shares one style object between all loaded cells with the same template style,
// so editing a Rekap cell's style would otherwise restyle matching KWITANSI cells too.
// ExcelJS treats a column width of 9 as its own default and leaves it out of the
// saved file, so Excel falls back to the sheet's defaultColWidth (14.43 in the
// template). Nudge those widths just enough to be written out unchanged.
function keepTemplateColumnWidths(worksheet) {
  if ((worksheet.properties.defaultColWidth ?? 9) === 9) return;
  for (const column of worksheet.columns ?? []) {
    if (column.width === 9) column.width = 9.0001;
  }
}

function isolateCellStyles(worksheet) {
  worksheet.eachRow({ includeEmpty: true }, row => {
    row.eachCell({ includeEmpty: true }, cell => {
      cell.style = structuredClone(cell.style);
    });
  });
}

export function generateKwitansiFilename(data) {
  const rawKe = data?.pembelianKe || '1';
  const cleanKe = String(rawKe).replace(/^\(+|\)+$/g, '').trim() || '1';

  const dateText = formatTransactionDate(data?.transactionDate, (data?.transactionDateText || '').trim() || '27 Oktober 2026');
  const cleanDate = dateText.replace(/[/\\?%*:|"<>]/g, '-').trim();

  return `KWITANSI PEMBELIAN (${cleanKe}) ${cleanDate}.xlsx`;
}
