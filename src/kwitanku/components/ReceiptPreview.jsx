import React, { useState } from 'react';
import { TiltCard } from './TiltCard';
import { Eye, Download, Calendar, Hash, Package, FileSpreadsheet, Check, Sparkles, Receipt, TableProperties, Loader2, Building2, UserCheck, User, CreditCard, MapPin } from 'lucide-react';
import { BrinLogo } from './BrinLogo';
import { formatReceiptNominal, formatUnitPrice, terbilang } from '../utils/terbilang';
import { formatKodeOutput, generateKwitansiFilename } from '../utils/excelGenerator';
import { isInvoiceReconciled, formatTransactionDate } from '../utils/extractor';
import { calculateReceiptRekap, getCancellationReason, getRekapItemDescription } from '../utils/rekap';
import { getCustomRekapColumnLabel, getOmittedRekapColumns } from '../utils/rekapColumns';

export function ReceiptPreview({
  data,
  isProcessing,
  isGenerated,
  onDownloadExcel
}) {
  const [activeSheetTab, setActiveSheetTab] = useState('sheet1');

  const invoiceNumber = data?.invoiceNumber || 'INV/YYYYMMDD/...';
  const transactionDate = data?.transactionDate || 'DD / MM / YYYY';
  const transactionDateText = formatTransactionDate(data?.transactionDate, data?.transactionDateText || 'DD / MM / YYYY');
  const { items, refundNote, displayTotal } = calculateReceiptRekap(data || {});
  const formattedNominal = formatReceiptNominal(displayTotal);
  const terbilangStr = terbilang(displayTotal);

  const noBukti = data?.noBukti || '2.12/PRTP-ORPA/SBKU/KWT/2026';
  const tahunAnggaran = data?.tahunAnggaran || '2026';
  const mataAnggaran = data?.mataAnggaran || '521211';
  const kodeOutput = formatKodeOutput(data?.kodeOutput);
  const jenisPengeluaran = data?.jenisPengeluaran || 'Belanja Barang Non Operasional Lainnya';
  const terimaDari = data?.terimaDari || 'Penanggung Jawab Anggaran SBK Risnov ORPA/Deputi Fasilitas Riset dan Inovasi - BRIN';
  const rawNamaKegiatan = data?.namaKegiatan || 'Pembelian bahan kegiatan risnov';
  const namaKegiatan = rawNamaKegiatan
    .replace(/(?:(?:di|pada)\s+)?(?:PT\.?\s*)?Shopee(?:\s+International)?(?:\s+Indonesia)?/gi, '')
    .replace(/\bShopee(?:Pay)?\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const kotaKwitansi = data?.kotaKwitansi || 'Tangerang Selatan';
  const kotaRekap = data?.kotaRekap || 'Serpong';
  const pejabatMenyetujui = data?.pejabatMenyetujui || 'Penyetuju Demo';
  const nipMenyetujui = data?.nipMenyetujui || '000000000000000001';
  const pejabatMembayarkan = data?.pejabatMembayarkan || 'Bendahara Demo';
  const nipMembayarkan = data?.nipMembayarkan || '000000000000000002';

  const omitted = getOmittedRekapColumns(data);
  const customRekapColumns = data?.customRekapColumns ?? [];
  const keteranganRekap = getRekapItemDescription(data);
  const totalLabelSpan = 4 - Number(omitted.has(2)) - Number(omitted.has(3));
  const totalEndSpan = 2 - Number(omitted.has(9)) - Number(omitted.has(10));

  return (
    <div className="flex flex-col gap-3.5 sm:gap-4 w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <Eye className="w-4 h-4 text-slate-600 shrink-0" />
          <div className="text-left">
            <h2 className="text-sm md:text-base font-bold text-blue-950 tracking-wide font-serif">
              Pratinjau Dokumen Excel
            </h2>
            <p className="text-[10.5px] sm:text-[11px] text-slate-600">
              Format 2 Lembar: Kwitansi Resmi & Rekap Belanja A4 Standar
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
          <div className="grid grid-cols-2 sm:flex items-center bg-surface p-1 rounded-lg border border-line w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActiveSheetTab('sheet1')}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-all ${
                activeSheetTab === 'sheet1'
                  ? 'bg-blue-700 text-white font-bold shadow-sm'
                  : 'text-slate-600 hover:text-blue-800'
              }`}
            >
              <Receipt className="w-3.5 h-3.5 shrink-0" />
              <span>Lembar 1: Kwitansi</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSheetTab('sheet2')}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-all ${
                activeSheetTab === 'sheet2'
                  ? 'bg-blue-700 text-white font-bold shadow-sm'
                  : 'text-slate-600 hover:text-blue-800'
              }`}
            >
              <TableProperties className="w-3.5 h-3.5 shrink-0" />
              <span>Lembar 2: Rekap</span>
            </button>
          </div>

          <div className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-medium shrink-0">
            <span className="w-2 h-2 rounded-full bg-blue-400 animate-ping" />
            <span>Live Preview</span>
          </div>
        </div>
      </div>

      <TiltCard maxTilt={4} scale={1.005} className="rounded-2xl">
        <div className="surface-card relative overflow-hidden rounded-2xl bg-paper border border-line p-4 sm:p-6 flex flex-col gap-4 sm:gap-5 text-left">
          <div className="absolute -right-24 -bottom-24 w-96 h-96 pointer-events-none opacity-20" aria-hidden="true">
            <div className="w-full h-full rounded-full border border-rose-500/30 animate-orbit-3d" />
            <div className="absolute inset-8 rounded-full border border-dashed border-rose-400/20 animate-orbit-3d-reverse" />
          </div>

          {activeSheetTab === 'sheet1' ? (
            <div className="flex flex-col gap-3.5 relative z-10">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between border-b border-line pb-3 gap-2.5">
                <div className="flex items-center gap-2.5 sm:gap-3">
                  <BrinLogo className="w-8 h-8 sm:w-9 sm:h-9 shrink-0" size={36} />
                  <div className="flex flex-col min-w-0">
                    <span className="text-[9.5px] sm:text-[10px] md:text-[11px] text-slate-700 font-bold tracking-wider uppercase font-serif truncate">
                      Badan Riset dan Inovasi Nasional
                    </span>
                    <span className="text-[9px] md:text-[9.5px] text-rose-600 font-bold tracking-wider uppercase font-serif">
                      Organisasi Riset Penerbangan dan Antariksa
                    </span>
                    <h3 className="text-base font-extrabold text-blue-950 tracking-wide mt-0.5 font-serif">
                      KWITANSI
                    </h3>
                  </div>
                </div>

                <div className="flex flex-col items-end">
                  <span className="text-[10px] text-slate-600 font-mono font-bold">
                    Bukti No. {noBukti}
                  </span>
                  <span className={`text-[9px] font-bold px-2 py-0.5 rounded uppercase mt-1 tracking-wide shadow-sm ${
                    isInvoiceReconciled(data)
                      ? 'bg-blue-50 text-blue-700 border border-blue-200'
                      : 'bg-red-50 text-red-700 border border-red-200'
                  }`}>
                    {isInvoiceReconciled(data) ? 'TEREKONSILIASI' : 'DRAFT REKONSILIASI'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div className="p-2 rounded bg-paper border border-line">
                  <span className="text-slate-600 text-[10px] block">Tahun Anggaran:</span>
                  <span className="font-mono text-blue-950 font-medium">{tahunAnggaran}</span>
                </div>
                <div className="p-2 rounded bg-paper border border-line">
                  <span className="text-slate-600 text-[10px] block">Mata Anggaran:</span>
                  <span className="font-mono text-blue-950 font-medium">{mataAnggaran}</span>
                </div>
                <div className="p-2 rounded bg-paper border border-line">
                  <span className="text-slate-600 text-[10px] block">Jenis Pengeluaran:</span>
                  <span className="text-slate-800 text-[11px] truncate block">{jenisPengeluaran}</span>
                </div>
              </div>

              <div className="flex flex-col gap-2 text-xs">
                <div className="p-2 rounded bg-paper border border-line flex flex-col">
                  <span className="text-slate-600 text-[10px]">Terima dari:</span>
                  <span className="text-slate-800 text-xs font-medium">{terimaDari}</span>
                </div>

                <div className="p-2.5 rounded-xl bg-blue-50/50 border border-blue-100 shadow-sm flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="text-blue-700 font-bold text-xs uppercase tracking-wider">Uang Sejumlah:</span>
                    <span className="text-blue-700 font-mono font-extrabold text-base md:text-lg">
                      {formattedNominal}
                    </span>
                  </div>
                  <span className="text-blue-700 italic text-[11px] leading-snug">
                    ({terbilangStr})
                  </span>
                </div>

                <div className="p-2 rounded bg-paper border border-line flex flex-col">
                  <span className="text-slate-600 text-[10px]">Untuk Keperluan:</span>
                  <span className="text-slate-800 text-xs font-medium leading-relaxed">{namaKegiatan}</span>
                </div>

                <div className="flex items-center justify-between p-2 rounded bg-paper border border-line text-[11px]">
                  <span className="text-slate-600">Keterangan:</span>
                  <span className="text-slate-700 font-medium">Dokumen terlampir</span>
                </div>
              </div>

              <div className="border-t border-line pt-2 text-[10px]">
                <div className="text-right text-slate-600 mb-2">
                  {kotaKwitansi}, {transactionDateText}
                </div>

                <div className="grid grid-cols-3 gap-1 sm:gap-2 text-center">
                  <div className="flex flex-col items-center min-w-0">
                    <span className="text-slate-600 text-[8.5px] sm:text-[10px]">Menyetujui,</span>
                    <div className="h-9 sm:h-10 flex items-center justify-center">
                      <span className="text-[8px] sm:text-[9px] text-blue-600 italic font-mono">(Tanda Tangan)</span>
                    </div>
                    <span className="font-bold text-blue-950 text-[8.5px] sm:text-[10px] break-words line-clamp-2 max-w-full">{pejabatMenyetujui}</span>
                    <span className="text-slate-600 text-[8px] sm:text-[9px] font-mono truncate max-w-full">NIP. {nipMenyetujui}</span>
                  </div>

                  <div className="flex flex-col items-center min-w-0">
                    <span className="text-slate-600 text-[8.5px] sm:text-[10px]">Yang membayarkan,</span>
                    <div className="h-9 sm:h-10 flex items-center justify-center">
                      <span className="text-[8px] sm:text-[9px] text-blue-600 italic font-mono">(Tanda Tangan)</span>
                    </div>
                    <span className="font-bold text-blue-950 text-[8.5px] sm:text-[10px] break-words line-clamp-2 max-w-full">{pejabatMembayarkan}</span>
                    <span className="text-slate-600 text-[8px] sm:text-[9px] font-mono truncate max-w-full">NIP. {nipMembayarkan}</span>
                  </div>

                  <div className="flex flex-col items-center min-w-0">
                    <span className="text-slate-600 text-[8.5px] sm:text-[10px]">Yang menerima,</span>
                    <div className="h-9 sm:h-10 flex items-center justify-center">
                      <span className="text-[8px] sm:text-[9px] text-slate-600 italic">Invoice</span>
                    </div>
                    <span className="font-bold text-blue-950 text-[8.5px] sm:text-[10px]">Terlampir</span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3 relative z-10 text-xs">
              <div className="border-b border-line pb-2">
                <h4 className="font-bold text-blue-950 text-xs md:text-sm uppercase tracking-wide font-serif">
                  {data?.judulPengadaanRekap || 'PENGADAAN BELANJA BAHAN'}
                </h4>
                <p className="text-[11px] text-slate-700 font-medium">
                  {data?.subJudulPengadaanRekap || 'Perancangan  - Tahap 2  a.n. Peneliti Contoh'}
                </p>
                <p className="text-[10px] text-rose-600 font-bold uppercase font-serif">
                  ORGANISASI RISET PENERBANGAN DAN ANTARIKSA
                </p>
              </div>

              <div className="overflow-x-auto rounded-lg border border-line -mx-1 sm:mx-0">
                <table className="w-full text-left text-[10px] border-collapse min-w-[680px]">
                  <thead>
                    <tr className="bg-slate-50 text-slate-700 font-bold border-b border-line">
                      <th className="py-1.5 px-1.5 text-center border-r border-line w-7">NO</th>
                      {!omitted.has(2) && <th className="py-1.5 px-2 border-r border-line">KODE OUTPUT</th>}
                      {!omitted.has(3) && <th className="py-1.5 px-2 border-r border-line">KODE AKUN</th>}
                      <th className="py-1.5 px-2 border-r border-line">NAMA BARANG</th>
                      <th className="py-1.5 px-1.5 text-center border-r border-line">VOL</th>
                      <th className="py-1.5 px-1.5 text-center border-r border-line">SAT</th>
                      <th className="py-1.5 px-2 text-right border-r border-line">HARGA SATUAN</th>
                      <th className="py-1.5 px-2 text-right border-r border-line">NOMINAL (Rp)</th>
                      {!omitted.has(9) && <th className="py-1.5 px-2 text-center border-r border-line">TANGGAL</th>}
                      {!omitted.has(10) && <th className="py-1.5 px-2">KETERANGAN</th>}
                      {customRekapColumns.map(column => (
                        <th key={column.id} className="py-1.5 px-2 min-w-24 break-words border-l border-line">
                          {getCustomRekapColumnLabel(column)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono">
                    {items.map((it, idx) => (
                      <tr key={idx} className={`hover:bg-slate-100/20 ${it.cancelled ? '[&>td[data-rekap-item]]:text-rose-700' : ''}`}>
                        <td className="py-1.5 px-1.5 text-center border-r border-line">{idx + 1}</td>
                        {!omitted.has(2) && <td data-rekap-item className="py-1.5 px-2 border-r border-line font-sans">{kodeOutput}</td>}
                        {!omitted.has(3) && <td data-rekap-item className="py-1.5 px-2 border-r border-line font-sans">{mataAnggaran}</td>}
                        <td data-rekap-item className="py-1.5 px-2 border-r border-line font-sans font-medium text-slate-800">{it.name}</td>
                        <td data-rekap-item className="py-1.5 px-1.5 text-center border-r border-line">{it.qty}</td>
                        <td data-rekap-item className="py-1.5 px-1.5 text-center border-r border-line font-sans">{it.unit || 'Pcs'}</td>
                        <td data-rekap-item className="py-1.5 px-2 text-right border-r border-line">
                          {formatUnitPrice(it.unitPrice)}
                        </td>
                        <td data-rekap-item className="py-1.5 px-2 text-right border-r border-line font-bold text-blue-700">
                          {formatReceiptNominal(it.total, false)}
                        </td>
                        {!omitted.has(9) && <td data-rekap-item className="py-1.5 px-2 text-center border-r border-line">{it.invoiceDate || transactionDate}</td>}
                        {!omitted.has(10) && <td data-rekap-item className="py-1.5 px-2 font-sans text-slate-700 text-[9.5px]">
                          {it.cancelled ? getCancellationReason(it) : keteranganRekap}
                        </td>}
                        {customRekapColumns.map(({ id }) => (
                          <td key={id} className="py-1.5 px-2 font-sans break-words border-l border-line max-w-48">
                            {it.customRekapValues?.[id]}
                          </td>
                        ))}
                      </tr>
                    ))}
                    <tr className="bg-paper font-bold text-blue-950 border-t border-line">
                      <td colSpan={totalLabelSpan} className="py-1.5 px-2 text-center border-r border-line font-sans">TOTAL</td>
                      <td className="py-1.5 px-1.5 text-center border-r border-line"></td>
                      <td className="py-1.5 px-1.5 text-center border-r border-line"></td>
                      <td className="py-1.5 px-2 text-right border-r border-line"></td>
                      <td className="py-1.5 px-2 text-right border-r border-line text-blue-700">{formatReceiptNominal(displayTotal, false)}</td>
                      {totalEndSpan + customRekapColumns.length > 0 && (
                        <td colSpan={totalEndSpan + customRekapColumns.length} className="py-1.5 px-2"></td>
                      )}
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="flex justify-between gap-3 pt-1 text-[10px]">
                <div>
                  {refundNote && <><strong>KETERANGAN:</strong><p>{refundNote}</p></>}
                </div>
                <div className="flex flex-col items-center text-center">
                  <span className="text-slate-600">{kotaRekap}, {transactionDateText}</span>
                  <span className="text-slate-700 font-medium">a.n.Manager Program /Ketua Tim Keuangan</span>
                  <span className="text-slate-600">Badan Riset dan Inovasi Nasional</span>
                  <div className="h-8 flex items-center justify-center my-1">
                    <span className="text-[9px] text-blue-600 italic font-mono">(Tanda Tangan Tersemat)</span>
                  </div>
                  <span className="font-bold text-blue-950 text-[10px]">{pejabatMenyetujui}</span>
                  <span className="text-slate-600 text-[9px] font-mono">NIP. {nipMenyetujui}</span>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-between pt-3 border-t border-line text-[11px] text-slate-600 gap-2.5 sm:gap-3 relative z-10 text-center sm:text-left">
            <div className="flex flex-col text-center sm:text-left">
              <span className="text-slate-600 font-medium">100% Client-Side Generator</span>
              <span className="text-[10px] text-slate-600">(Tanda Tangan & Format Standar Terjaga 100%)</span>
            </div>
          </div>
        </div>
      </TiltCard>

      <div className="flex flex-col gap-2">
        {data && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-paper border border-line text-xs">
            <span className="text-slate-600 flex items-center gap-1.5 font-medium">
              <FileSpreadsheet className="w-3.5 h-3.5 text-blue-700" />
              Nama File Excel yang Diunduh:
            </span>
            <span className="font-mono text-blue-700 font-bold bg-blue-50 px-2.5 py-0.5 rounded border border-blue-200 break-all text-[11px] sm:text-xs">
              {generateKwitansiFilename(data)}
            </span>
          </div>
        )}

        <button
          onClick={onDownloadExcel}
          disabled={!data || isProcessing}
          type="button"
          className={`relative overflow-hidden w-full py-3 sm:py-3.5 px-4 sm:px-6 rounded-xl font-bold text-sm md:text-base flex items-center justify-center gap-2.5 transition-[transform,box-shadow] duration-300 shadow-sm cursor-pointer ${
            data && !isProcessing
              ? 'bg-gradient-to-r from-blue-800 via-blue-700 to-blue-600 hover:from-blue-900 hover:to-blue-700 text-white motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-0.5'
              : 'bg-slate-100/60 text-slate-600 border border-line cursor-not-allowed'
          }`}
        >
          {data && !isProcessing && (
            <div className="absolute inset-0 pointer-events-none opacity-25" aria-hidden="true">
              <div className="w-1/3 h-full bg-gradient-to-r from-transparent via-white to-transparent animate-shine" />
            </div>
          )}
          {isProcessing ? (
            <>
              <Loader2 className="w-5 h-5 text-current animate-spin" />
              <span>Sedang memproses, mohon tunggu...</span>
            </>
          ) : isGenerated ? (
            <>
              <Check className="w-5 h-5 text-current" />
              <span>Unduh Ulang Kwitansi (.xlsx)</span>
            </>
          ) : (
            <>
              <Download className="w-5 h-5 text-current" />
              <span>Unduh Excel Kwitansi (.xlsx)</span>
            </>
          )}
        </button>

        {isGenerated && (
          <p className="text-[11px] text-blue-700 font-medium text-center flex items-center justify-center gap-1.5 animate-bounce">
            <Sparkles className="w-3.5 h-3.5 text-blue-700" />
            <span>Berkas .xlsx berhasil diunduh ke komputer Anda tanpa riwayat di server.</span>
          </p>
        )}
      </div>
    </div>
  );
}
