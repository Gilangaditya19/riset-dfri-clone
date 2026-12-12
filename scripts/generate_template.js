import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';

export async function createMasterTemplate() {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Kwitanku - BRIN System';
  workbook.lastModifiedBy = 'Kwitanku Client Engine';
  workbook.created = new Date();
  workbook.modified = new Date();

  // ==========================================
  // SHEET 1: KWITANSI
  // ==========================================
  const wsKwitansi = workbook.addWorksheet('KWITANSI', {
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      margins: { left: 0.7, right: 0.7, top: 0.7, bottom: 0.7, header: 0.3, footer: 0.3 }
    },
    views: [{ showGridLines: true }]
  });

  // Column widths A to J
  wsKwitansi.columns = [
    { key: 'A', width: 4 },
    { key: 'B', width: 4 },
    { key: 'C', width: 22 }, // Labels
    { key: 'D', width: 3 },  // Colon ':'
    { key: 'E', width: 26 }, // Values 1
    { key: 'F', width: 26 }, // Values 2
    { key: 'G', width: 14 },
    { key: 'H', width: 14 },
    { key: 'I', width: 30 }, // Tanggal & Signature
    { key: 'J', width: 4 }
  ];

  const fontTitleKwitansi = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF000000' } };
  const fontRegular = { name: 'Arial', size: 10, color: { argb: 'FF000000' } };
  const fontBold = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF000000' } };
  const fontBuktiNo = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF000000' } };

  // Row 2: Title KWITANSI
  wsKwitansi.mergeCells('C2:E2');
  wsKwitansi.getCell('C2').value = 'KWITANSI';
  wsKwitansi.getCell('C2').font = fontTitleKwitansi;
  wsKwitansi.getCell('C2').alignment = { horizontal: 'left', vertical: 'middle' };

  // Row 4: Bukti No.
  wsKwitansi.mergeCells('H4:I4');
  wsKwitansi.getCell('H4').value = 'Bukti No. 2.12/PRTP-ORPA/SBKU/KWT/2026';
  wsKwitansi.getCell('H4').font = fontBuktiNo;
  wsKwitansi.getCell('H4').alignment = { horizontal: 'right', vertical: 'middle' };

  // Row 6: Tahun Anggaran
  wsKwitansi.getCell('C6').value = 'Tahun Anggaran';
  wsKwitansi.getCell('C6').font = fontRegular;
  wsKwitansi.getCell('D6').value = ':';
  wsKwitansi.getCell('E6').value = '2026';
  wsKwitansi.getCell('E6').font = fontRegular;

  // Row 7: Mata Anggaran
  wsKwitansi.getCell('C7').value = 'Mata Anggaran';
  wsKwitansi.getCell('C7').font = fontRegular;
  wsKwitansi.getCell('D7').value = ':';
  wsKwitansi.getCell('E7').value = '521211';
  wsKwitansi.getCell('E7').font = fontRegular;

  // Row 8: Jenis Pengeluaran
  wsKwitansi.getCell('C8').value = 'Jenis Pengeluaran';
  wsKwitansi.getCell('C8').font = fontRegular;
  wsKwitansi.getCell('D8').value = ':';
  wsKwitansi.mergeCells('E8:G8');
  wsKwitansi.getCell('E8').value = 'Belanja Barang Non Operasional Lainnya';
  wsKwitansi.getCell('E8').font = fontRegular;

  // Row 11: Terima dari
  wsKwitansi.getCell('C11').value = 'Terima dari';
  wsKwitansi.getCell('C11').font = fontRegular;
  wsKwitansi.getCell('D11').value = ':';
  wsKwitansi.mergeCells('E11:I11');
  wsKwitansi.getCell('E11').value = 'Penanggung Jawab Anggaran SBK Risnov ORPA/Deputi Fasilitas Riset dan Inovasi - BRIN';
  wsKwitansi.getCell('E11').font = fontRegular;

  // Row 12: Uang Sejumlah
  wsKwitansi.getCell('C12').value = 'Uang Sejumlah';
  wsKwitansi.getCell('C12').font = fontRegular;
  wsKwitansi.getCell('D12').value = ':';
  wsKwitansi.getCell('E12').value = 2314878;
  wsKwitansi.getCell('E12').font = fontBold;
  wsKwitansi.getCell('E12').numFmt = '#,##0';
  wsKwitansi.mergeCells('F12:I12');
  wsKwitansi.getCell('F12').value = '(Dua juta tiga ratus empat belas ribu delapan ratus tujuh puluh delapan rupiah)';
  wsKwitansi.getCell('F12').font = { name: 'Arial', size: 9.5, italic: true };

  // Row 13: Untuk Keperluan
  wsKwitansi.getCell('C13').value = 'Untuk Keperluan';
  wsKwitansi.getCell('C13').font = fontRegular;
  wsKwitansi.getCell('D13').value = ':';
  wsKwitansi.mergeCells('E13:I14');
  wsKwitansi.getCell('E13').value = 'Pembelian bahan kegiatan risnov atas nama Peneliti Contoh Laboratorium Perangkat Elektronik CFC 2.12';
  wsKwitansi.getCell('E13').font = fontRegular;
  wsKwitansi.getCell('E13').alignment = { vertical: 'top', wrapText: true };

  // Row 16: Keterangan
  wsKwitansi.getCell('C16').value = 'Keterangan';
  wsKwitansi.getCell('C16').font = fontRegular;
  wsKwitansi.getCell('D16').value = ':';
  wsKwitansi.getCell('E16').value = 'Dokumen terlampir';
  wsKwitansi.getCell('E16').font = fontRegular;

  // Row 18: Tempat, Tanggal
  wsKwitansi.mergeCells('H18:I18');
  wsKwitansi.getCell('H18').value = 'Tangerang Selatan, 27 Oktober 2026';
  wsKwitansi.getCell('H18').font = fontRegular;
  wsKwitansi.getCell('H18').alignment = { horizontal: 'center' };

  // Row 19: Signatures Header
  wsKwitansi.mergeCells('C19:D19');
  wsKwitansi.getCell('C19').value = 'Menyetujui,';
  wsKwitansi.getCell('C19').font = fontRegular;

  wsKwitansi.mergeCells('F19:G19');
  wsKwitansi.getCell('F19').value = 'Yang membayarkan,';
  wsKwitansi.getCell('F19').font = fontRegular;

  wsKwitansi.mergeCells('H19:I19');
  wsKwitansi.getCell('H19').value = 'Yang menerima, ';
  wsKwitansi.getCell('H19').font = fontRegular;
  wsKwitansi.getCell('H19').alignment = { horizontal: 'center' };

  // Row 24: Names
  wsKwitansi.mergeCells('C24:D24');
  wsKwitansi.getCell('C24').value = 'Penyetuju Demo';
  wsKwitansi.getCell('C24').font = fontBold;

  wsKwitansi.mergeCells('F24:G24');
  wsKwitansi.getCell('F24').value = 'Bendahara Demo';
  wsKwitansi.getCell('F24').font = fontBold;

  wsKwitansi.mergeCells('H24:I24');
  wsKwitansi.getCell('H24').value = 'Terlampir';
  wsKwitansi.getCell('H24').font = fontRegular;
  wsKwitansi.getCell('H24').alignment = { horizontal: 'center' };

  // Row 25: NIPs
  wsKwitansi.mergeCells('C25:D25');
  wsKwitansi.getCell('C25').value = 'NIP. 000000000000000001';
  wsKwitansi.getCell('C25').font = fontRegular;

  wsKwitansi.mergeCells('F25:G25');
  wsKwitansi.getCell('F25').value = 'NIP. 000000000000000002';
  wsKwitansi.getCell('F25').font = fontRegular;


  // ==========================================
  // SHEET 2: rekap
  // ==========================================
  const wsRekap = workbook.addWorksheet('rekap', {
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 }
    },
    views: [{ showGridLines: true }]
  });

  wsRekap.columns = [
    { key: 'A', width: 6 },  // NO
    { key: 'B', width: 22 }, // KODE OUTPUT
    { key: 'C', width: 14 }, // KODE AKUN
    { key: 'D', width: 32 }, // NAMA BARANG
    { key: 'E', width: 10 }, // VOLUME
    { key: 'F', width: 10 }, // SATUAN
    { key: 'G', width: 16 }, // HARGA SATUAN
    { key: 'H', width: 18 }, // NOMINAL
    { key: 'I', width: 20 }, // TANGGAL PEMBELIAN
    { key: 'J', width: 38 }  // KETERANGAN
  ];

  const borderAllThin = {
    top: { style: 'thin', color: { argb: 'FF000000' } },
    left: { style: 'thin', color: { argb: 'FF000000' } },
    bottom: { style: 'thin', color: { argb: 'FF000000' } },
    right: { style: 'thin', color: { argb: 'FF000000' } }
  };

  // Header Titles
  wsRekap.getCell('A1').value = 'PENGADAAN BELANJA BAHAN';
  wsRekap.getCell('A1').font = { name: 'Arial', size: 11, bold: true };

  wsRekap.getCell('A2').value = 'Perancangan  - Tahap 2  a.n. Peneliti Contoh';
  wsRekap.getCell('A2').font = { name: 'Arial', size: 11, bold: true };

  wsRekap.getCell('A3').value = 'ORGANISASI RISET PENERBANGAN DAN ANTARIKSA';
  wsRekap.getCell('A3').font = { name: 'Arial', size: 10, bold: true };

  // Table Headers (Row 5 & 6)
  const headers = [
    { col: 'A', val: 'NO', merge: 'A5:A6' },
    { col: 'B', val: 'KODE OUTPUT', merge: 'B5:B6' },
    { col: 'C', val: 'KODE AKUN', merge: 'C5:C6' },
    { col: 'D', val: 'NAMA BARANG', merge: 'D5:D6' },
    { col: 'E', val: 'VOLUME', merge: 'E5:F5' }, // Merged E5:F5 for VOLUME & SATUAN
    { col: 'G', val: 'HARGA SATUAN', row2: 'Rp.' },
    { col: 'H', val: 'NOMINAL', row2: 'Rp' },
    { col: 'I', val: 'TANGGAL PEMBELIAN', merge: 'I5:I6' },
    { col: 'J', val: 'KETERANGAN', merge: 'J5:J6' }
  ];

  // Set merged headers
  wsRekap.mergeCells('A5:A6');
  wsRekap.getCell('A5').value = 'NO';
  wsRekap.mergeCells('B5:B6');
  wsRekap.getCell('B5').value = 'KODE OUTPUT';
  wsRekap.mergeCells('C5:C6');
  wsRekap.getCell('C5').value = 'KODE AKUN';
  wsRekap.mergeCells('D5:D6');
  wsRekap.getCell('D5').value = 'NAMA BARANG';
  wsRekap.mergeCells('E5:F5');
  wsRekap.getCell('E5').value = 'VOLUME';

  wsRekap.getCell('G5').value = 'HARGA SATUAN';
  wsRekap.getCell('G6').value = 'Rp.';
  wsRekap.getCell('H5').value = 'NOMINAL';
  wsRekap.getCell('H6').value = 'Rp';

  wsRekap.mergeCells('I5:I6');
  wsRekap.getCell('I5').value = 'TANGGAL PEMBELIAN';
  wsRekap.mergeCells('J5:J6');
  wsRekap.getCell('J5').value = 'KETERANGAN';

  // Apply styling to Table Headers
  const headerCells = ['A5', 'A6', 'B5', 'B6', 'C5', 'C6', 'D5', 'D6', 'E5', 'E6', 'F5', 'F6', 'G5', 'G6', 'H5', 'H6', 'I5', 'I6', 'J5', 'J6'];
  headerCells.forEach(ref => {
    const c = wsRekap.getCell(ref);
    c.font = { name: 'Arial', size: 9, bold: true };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.border = borderAllThin;
  });

  // Sample Rows in Template
  const sampleRekapRows = [
    { no: 1, output: '124.01.KB.6692.SDB', akun: '521211', barang: 'Fibocom L850-GL', vol: 2, sat: 'Pcs', hrg: 297439, nom: 594878, tgl: '27/10/2026', ket: 'Peneliti Contoh Laboratorium Perangkat Elektronik CFC 2.12' },
    { no: 2, output: '124.01.KB.6692.SDB', akun: '521211', barang: 'Foxconn Modul Dell ', vol: 2, sat: 'Pcs', hrg: 860000, nom: 1728000, tgl: '27/10/2026', ket: 'Peneliti Contoh Laboratorium Perangkat Elektronik CFC 2.12' }
  ];

  let currRow = 7;
  sampleRekapRows.forEach((r, idx) => {
    wsRekap.getCell(`A${currRow}`).value = r.no;
    wsRekap.getCell(`A${currRow}`).alignment = { horizontal: 'center' };

    wsRekap.getCell(`B${currRow}`).value = r.output;
    wsRekap.getCell(`B${currRow}`).alignment = { horizontal: 'center' };

    wsRekap.getCell(`C${currRow}`).value = r.akun;
    wsRekap.getCell(`C${currRow}`).alignment = { horizontal: 'center' };

    wsRekap.getCell(`D${currRow}`).value = r.barang;

    wsRekap.getCell(`E${currRow}`).value = r.vol;
    wsRekap.getCell(`E${currRow}`).alignment = { horizontal: 'center' };

    wsRekap.getCell(`F${currRow}`).value = r.sat;
    wsRekap.getCell(`F${currRow}`).alignment = { horizontal: 'center' };

    wsRekap.getCell(`G${currRow}`).value = r.hrg;
    wsRekap.getCell(`G${currRow}`).numFmt = '#,##0';

    wsRekap.getCell(`H${currRow}`).value = r.nom;
    wsRekap.getCell(`H${currRow}`).numFmt = '#,##0';

    wsRekap.getCell(`I${currRow}`).value = r.tgl;
    wsRekap.getCell(`I${currRow}`).alignment = { horizontal: 'center' };

    wsRekap.getCell(`J${currRow}`).value = r.ket;

    ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].forEach(col => {
      const c = wsRekap.getCell(`${col}${currRow}`);
      c.font = fontRegular;
      c.border = borderAllThin;
    });
    currRow++;
  });

  // Summary Row
  wsRekap.getCell(`A${currRow}`).value = '';
  wsRekap.getCell(`E${currRow}`).value = 4;
  wsRekap.getCell(`E${currRow}`).alignment = { horizontal: 'center' };
  wsRekap.getCell(`E${currRow}`).font = fontBold;

  wsRekap.getCell(`G${currRow}`).value = 1136437;
  wsRekap.getCell(`G${currRow}`).font = fontBold;
  wsRekap.getCell(`G${currRow}`).numFmt = '#,##0';

  wsRekap.getCell(`H${currRow}`).value = 2314878;
  wsRekap.getCell(`H${currRow}`).font = fontBold;
  wsRekap.getCell(`H${currRow}`).numFmt = '#,##0';

  ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].forEach(col => {
    const c = wsRekap.getCell(`${col}${currRow}`);
    c.border = borderAllThin;
  });

  // Signatures on Rekap
  const signStartRow = currRow + 2;
  wsRekap.mergeCells(`I${signStartRow}:J${signStartRow}`);
  wsRekap.getCell(`I${signStartRow}`).value = 'Serpong,     27 Oktober 2026';
  wsRekap.getCell(`I${signStartRow}`).font = fontRegular;
  wsRekap.getCell(`I${signStartRow}`).alignment = { horizontal: 'center' };

  wsRekap.mergeCells(`I${signStartRow + 1}:J${signStartRow + 1}`);
  wsRekap.getCell(`I${signStartRow + 1}`).value = 'a.n.Manager Program /Ketua Tim Keuangan,';
  wsRekap.getCell(`I${signStartRow + 1}`).font = fontRegular;
  wsRekap.getCell(`I${signStartRow + 1}`).alignment = { horizontal: 'center' };

  wsRekap.mergeCells(`I${signStartRow + 2}:J${signStartRow + 2}`);
  wsRekap.getCell(`I${signStartRow + 2}`).value = 'Badan Riset  dan Inovasi Nasional,';
  wsRekap.getCell(`I${signStartRow + 2}`).font = fontRegular;
  wsRekap.getCell(`I${signStartRow + 2}`).alignment = { horizontal: 'center' };

  wsRekap.mergeCells(`I${signStartRow + 6}:J${signStartRow + 6}`);
  wsRekap.getCell(`I${signStartRow + 6}`).value = 'Penyetuju Demo';
  wsRekap.getCell(`I${signStartRow + 6}`).font = fontBold;
  wsRekap.getCell(`I${signStartRow + 6}`).alignment = { horizontal: 'center' };

  wsRekap.mergeCells(`I${signStartRow + 7}:J${signStartRow + 7}`);
  wsRekap.getCell(`I${signStartRow + 7}`).value = 'NIP. 000000000000000001';
  wsRekap.getCell(`I${signStartRow + 7}`).font = fontRegular;
  wsRekap.getCell(`I${signStartRow + 7}`).alignment = { horizontal: 'center' };

  const outPath = path.resolve('public/kwitanku/template_kwitansi.xlsx');
  await workbook.xlsx.writeFile(outPath);
  console.log('Master Template with KWITANSI and rekap created at:', outPath);
}

createMasterTemplate().catch(console.error);
