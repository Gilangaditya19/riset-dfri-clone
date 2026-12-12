import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, Calculator, Check, Copy, FileImage, Info, Loader2, RotateCcw, RotateCw, ScanLine, ShieldCheck, Sparkles, UploadCloud, Wallet } from 'lucide-react';
import { calculateTax, findReceiptAmounts, parseRupiah, TAX_SCHEMES } from '../utils/taxCalculator';
import { extractTextFromImage } from '../utils/extractor';

const money = (value) => `Rp ${value.toLocaleString('id-ID')}`;
const panel = 'surface-card rounded-2xl border border-line bg-surface';

async function rotatedImage(url, rotation) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  const sideways = Math.abs(rotation % 180) === 90;
  canvas.width = sideways ? image.naturalHeight : image.naturalWidth;
  canvas.height = sideways ? image.naturalWidth : image.naturalHeight;
  const context = canvas.getContext('2d');
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(rotation * Math.PI / 180);
  context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Gambar tidak dapat dibaca.')), 'image/png'));
}

export function TaxChecker() {
  const [source, setSource] = useState('manual');
  const [amount, setAmount] = useState('');
  const [includesTax, setIncludesTax] = useState(true);
  const [scheme, setScheme] = useState('nonLuxury');
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [rotation, setRotation] = useState(0);
  const [isReading, setIsReading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [candidates, setCandidates] = useState([]);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef(null);
  const request = useRef(0);
  const result = calculateTax(amount, { includesTax, scheme });
  const invalidAmount = amount.trim() !== '' && (!result || parseRupiah(amount) < 1);

  useEffect(() => {
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => () => { request.current += 1; }, []);
  useEffect(() => { setCopyStatus(''); }, [amount, scheme, includesTax]);

  const reset = () => {
    request.current += 1;
    setAmount(''); setFile(null); setRotation(0); setCandidates([]);
    setError(''); setIsReading(false); setProgress(0); setCopyStatus('');
    setIncludesTax(true); setScheme('nonLuxury');
  };

  const selectFile = (selected) => {
    if (!selected) return;
    if (!/\.(png|jpe?g|webp)$/i.test(selected.name) || (selected.type && !['image/png', 'image/jpeg', 'image/webp'].includes(selected.type))) {
      setError('Gunakan gambar JPG, PNG, atau WebP.'); return;
    }
    if (selected.size > 15 * 1024 * 1024) { setError('Ukuran gambar maksimal 15 MB.'); return; }
    request.current += 1;
    setFile(selected); setRotation(0); setCandidates([]); setAmount(''); setError(''); setIsReading(false); setProgress(0);
  };

  const readReceipt = async () => {
    if (!preview || isReading) return;
    const id = ++request.current;
    setIsReading(true); setProgress(0); setError(''); setCandidates([]); setAmount('');
    try {
      const image = await rotatedImage(preview, rotation);
      const text = await extractTextFromImage(image, value => { if (id === request.current) setProgress(value); });
      if (id !== request.current) return;
      const found = findReceiptAmounts(text);
      setCandidates(found);
      if (found.length) setAmount(found[0].amount.toLocaleString('id-ID', { maximumFractionDigits: 2 }));
      else setError('Nominal belum terbaca. Coba foto lebih jelas, putar gambar, atau masukkan harga secara manual.');
    } catch {
      if (id === request.current) setError('Gagal membaca gambar. Coba lagi atau masukkan harga secara manual.');
    } finally {
      if (id === request.current) setIsReading(false);
    }
  };

  const copyResult = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText([
        'Rincian PPN & DPP — Kwitanku', TAX_SCHEMES[scheme].label,
        `Harga sebelum PPN: ${money(result.sellingPrice)}`,
        `DPP${scheme === 'nonLuxury' ? ' nilai lain (11/12)' : ''}: ${money(result.dpp)}`,
        `PPN ${Math.round(result.rate * 100)}%: ${money(result.ppn)}`,
        `Total termasuk PPN: ${money(result.total)}`,
        'Dibulatkan ke rupiah terdekat. Tidak termasuk PPh atau PPnBM.',
      ].join('\n'));
      setCopyStatus('Rincian berhasil disalin.');
    } catch { setCopyStatus('Tidak dapat menyalin. Izinkan akses clipboard pada browser.'); }
  };

  return (
    <section aria-labelledby="tax-title" className="py-5 sm:py-8">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-blue-700"><span className="h-px w-7 bg-blue-500" /> Lebih jelas, lebih pasti</div>
          <h2 id="tax-title" className="font-serif text-3xl font-bold tracking-tight text-blue-950 sm:text-4xl">Cek PPN <span className="text-blue-700">&</span> DPP</h2>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-600">Dari harga barang atau foto kwitansi, temukan dasar pengenaan pajak dan PPN dalam satu tampilan.</p>
        </div>
        <span className="flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-700"><ShieldCheck size={14} /> Diproses privat di browser</span>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-6">
        <div className={`${panel} p-5 sm:p-7`}>
          <div className="mb-6 flex items-center gap-3"><span className="rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-rose-700"><Wallet size={20} /></span><div><h3 className="font-semibold text-blue-950">Mulai dari nominalnya</h3><p className="mt-0.5 text-xs text-slate-600">Dua cara mudah, hasil yang sama.</p></div></div>
          <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl border border-line bg-surface p-1" aria-label="Sumber harga">
            {[['manual', Calculator, 'Input harga'], ['receipt', ScanLine, 'Foto kwitansi']].map(([key, Icon, label]) => <button type="button" key={key} aria-pressed={source === key} onClick={() => setSource(key)} className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm transition-colors ${source === key ? 'bg-blue-700 text-white shadow-sm' : 'text-slate-600 hover:text-blue-800'}`}><Icon size={16} />{label}</button>)}
          </div>

          {source === 'receipt' && <div className="mb-6">
            <input ref={fileInput} id="tax-receipt" type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Unggah foto kwitansi" onChange={event => { selectFile(event.target.files?.[0]); event.target.value = ''; }} />
            <button type="button" onClick={() => fileInput.current?.click()} onDragOver={event => { event.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={event => { event.preventDefault(); setDragOver(false); selectFile(event.dataTransfer.files?.[0]); }} className={`flex w-full flex-col items-center rounded-xl border border-dashed px-4 py-5 text-center transition-colors ${dragOver ? 'border-blue-400 bg-blue-50' : 'border-line bg-slate-50/40 hover:border-blue-500'}`}>
              <UploadCloud size={25} className="mb-2 text-blue-700" /><span className="text-sm font-medium text-slate-800">{file ? 'Ganti foto kwitansi' : 'Pilih atau letakkan foto di sini'}</span><span className="mt-1 text-xs text-slate-600">JPG, PNG, WebP · Maksimal 15 MB</span>
            </button>
            {preview && file && <div className="mt-3 rounded-xl border border-line bg-surface p-3">
              <div className="flex h-44 items-center justify-center overflow-hidden rounded-lg bg-slate-100/50"><img src={preview} alt="Pratinjau kwitansi untuk dibaca" className="max-h-40 max-w-[65%] object-contain transition-transform" style={{ transform: `rotate(${rotation}deg)` }} /></div>
              <div className="mt-3 flex items-center gap-2"><FileImage size={15} className="shrink-0 text-slate-600" /><span className="min-w-0 flex-1 truncate text-xs text-slate-600">{file.name}</span><button type="button" disabled={isReading} onClick={() => setRotation(value => value - 90)} aria-label="Putar foto ke kiri" className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 disabled:opacity-40"><RotateCcw size={16} /></button><button type="button" disabled={isReading} onClick={() => setRotation(value => value + 90)} aria-label="Putar foto ke kanan" className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 disabled:opacity-40"><RotateCw size={16} /></button></div>
              <p className="mb-3 text-xs text-slate-600">Putar foto hingga teks tegak, lalu baca nominal.</p>
              <button type="button" disabled={isReading} onClick={readReceipt} className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60">{isReading ? <Loader2 size={16} className="animate-spin" /> : <ScanLine size={16} />}{isReading ? `Membaca kwitansi… ${progress}%` : 'Baca nominal kwitansi'}</button>
              {isReading && <progress aria-label="Progres pembacaan kwitansi" value={progress} max="100" className="mt-3 h-1.5 w-full accent-blue-400" />}
            </div>}
            {candidates.length > 0 && <div className="mt-3"><p className="mb-2 text-xs leading-relaxed text-amber-700">Nominal terdeteksi. Cocokkan dengan kwitansi atau pilih nominal lain, lalu koreksi bila perlu.</p><div className="flex flex-wrap gap-2">{candidates.map(candidate => <button type="button" key={candidate.amount} title={candidate.label} onClick={() => setAmount(candidate.amount.toLocaleString('id-ID', { maximumFractionDigits: 2 }))} className={`rounded-lg border px-2.5 py-1.5 text-xs ${parseRupiah(amount) === candidate.amount ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-line text-slate-700 hover:border-line'}`}>{money(candidate.amount)}</button>)}</div></div>}
            {error && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
          </div>}

          <label htmlFor="tax-amount" className="mb-2 block text-sm font-medium text-slate-800">Harga barang / total kwitansi</label>
          <div className={`flex items-center rounded-xl border bg-field transition-colors focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/10 ${invalidAmount ? 'border-rose-500' : 'border-line'}`}><span className="pl-4 text-base font-medium text-slate-600" aria-hidden="true">Rp</span><input id="tax-amount" type="text" inputMode="decimal" autoComplete="off" placeholder="0" value={amount} disabled={isReading} onChange={event => setAmount(event.target.value)} aria-invalid={invalidAmount} aria-describedby="tax-amount-help" className="w-full min-w-0 bg-transparent px-3 py-4 font-mono text-2xl font-semibold tracking-tight text-blue-950 outline-none placeholder:text-slate-600 disabled:opacity-50" /></div>
          <p id="tax-amount-help" className={`mt-2 text-xs ${invalidAmount ? 'text-rose-700' : 'text-slate-600'}`}>{invalidAmount ? 'Masukkan nominal Rp 1–999.999.999.999, contoh: 98.600.000.' : 'Gunakan format Indonesia, contoh: 98.600.000 atau 1.234,50.'}</p>
          <button type="button" disabled={isReading} onClick={() => { setAmount('98.600.000'); setIncludesTax(true); setScheme('nonLuxury'); }} className="mb-6 mt-3 inline-flex items-center gap-1.5 text-xs text-blue-700 hover:text-blue-700 disabled:opacity-50"><Sparkles size={13} /> Coba contoh Rp 98.600.000 <ArrowRight size={13} /></button>

          <fieldset className="mb-5"><legend className="mb-2 text-sm font-medium text-slate-800">Harga yang dimasukkan</legend><div className="grid grid-cols-2 gap-2">{[[true, 'Termasuk PPN'], [false, 'Belum termasuk PPN']].map(([value, label]) => <label key={String(value)} className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 text-xs sm:text-sm ${includesTax === value ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-line text-slate-600'}`}><input type="radio" name="tax-inclusion" checked={includesTax === value} onChange={() => setIncludesTax(value)} className="accent-blue-500" />{label}</label>)}</div></fieldset>
          <fieldset><legend className="mb-2 text-sm font-medium text-slate-800">Skema perhitungan</legend><div className="space-y-2">{Object.entries(TAX_SCHEMES).map(([key, settings]) => <label key={key} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-3 text-sm transition-colors ${scheme === key ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-line bg-surface text-slate-700 hover:border-line'}`}><input type="radio" name="tax-scheme" value={key} checked={scheme === key} onChange={() => setScheme(key)} className="accent-blue-500" />{settings.label}</label>)}</div></fieldset>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">{scheme === 'nonLuxury' ? 'Sesuai contoh faktur: PPN 12% × DPP nilai lain (11/12 harga jual), setara 11% harga sebelum pajak.' : 'DPP sama dengan harga sebelum pajak. Pilih sesuai tarif dan ketentuan pada faktur Anda.'}</p>
          <button type="button" onClick={reset} className="mt-6 inline-flex items-center gap-2 text-xs text-slate-600 hover:text-blue-800"><RotateCcw size={13} /> Reset perhitungan</button>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <div className={`${panel} overflow-hidden`}>
            <div className="flex items-center justify-between border-b border-line px-5 py-4 sm:px-7"><h3 className="flex items-center gap-2 text-sm font-semibold text-blue-950"><Calculator size={17} className="text-blue-700" /> Rincian pajak Anda</h3><span className="text-[10px] font-medium uppercase tracking-widest text-slate-600">{result ? 'Hasil langsung' : 'Menunggu nominal'}</span></div>
            {result ? <div className="p-5 sm:p-7" aria-live="polite" aria-atomic="true">
              <div className="mb-6"><p className="mb-2 text-xs text-slate-600">Total harga termasuk PPN</p><p className="break-words font-mono text-3xl font-semibold tracking-tight text-blue-950 sm:text-4xl">{money(result.total)}</p><span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-[11px] text-blue-700"><Check size={12} />{TAX_SCHEMES[scheme].label}</span></div>
              <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4"><span className="text-xs text-slate-600">Harga sebelum PPN</span><span className="text-right font-mono text-sm text-slate-800">{money(result.sellingPrice)}</span></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="min-w-0 rounded-xl border border-blue-200 bg-blue-50 p-4"><p className="text-xs font-medium text-blue-700">{scheme === 'nonLuxury' ? 'DPP nilai lain' : 'Dasar pengenaan pajak'}</p><p className="mt-3 break-words font-mono text-xl font-semibold text-blue-950">{money(result.dpp)}</p><p className="mt-2 text-[11px] text-slate-600">{scheme === 'nonLuxury' ? '11/12 × harga sebelum PPN' : '100% harga sebelum PPN'}</p></div>
                <div className="min-w-0 rounded-xl border border-rose-200 bg-rose-50 p-4"><p className="text-xs font-medium text-rose-700">PPN {Math.round(result.rate * 100)}%</p><p className="mt-3 break-words font-mono text-xl font-semibold text-blue-950">{money(result.ppn)}</p><p className="mt-2 text-[11px] text-slate-600">{Math.round(result.rate * 100)}% × DPP{scheme === 'nonLuxury' ? ' nilai lain' : ''}</p></div>
              </div>
              <details className="mt-5 rounded-xl border border-line px-4 py-3"><summary className="cursor-pointer text-xs text-slate-700">Lihat cara menghitung</summary><div className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600"><p>Harga sebelum PPN = {includesTax ? `harga input ÷ ${(1 + result.effectiveRate).toLocaleString('id-ID')}` : 'harga input'}</p><p>DPP = {scheme === 'nonLuxury' ? '11/12 × harga sebelum PPN' : 'harga sebelum PPN'}</p><p>PPN = {Math.round(result.rate * 100)}% × DPP</p><p>Total = harga sebelum PPN + PPN</p></div></details>
              <p className="mt-3 text-[11px] leading-relaxed text-slate-600">Dihitung dengan presisi penuh, lalu dibulatkan ke rupiah terdekat. PPN ditampilkan sebagai selisih total dan harga sebelum pajak agar jumlah tetap seimbang.</p>
              <button type="button" onClick={copyResult} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 py-3 text-sm font-medium text-blue-700 transition-colors hover:bg-blue-50"><Copy size={15} /> Salin rincian</button><p role="status" className="mt-2 text-xs text-slate-600">{copyStatus}</p>
            </div> : <div className="flex min-h-[350px] flex-col items-center justify-center px-7 py-12 text-center"><div className="mb-5 rounded-2xl border border-line bg-slate-100/60 p-5 text-blue-700"><Calculator size={35} strokeWidth={1.3} /></div><h4 className="font-serif text-xl text-slate-800">Angkanya di sini. Jelas rinciannya.</h4><p className="mt-3 max-w-xs text-sm leading-relaxed text-slate-600">Masukkan harga atau baca foto kwitansi. Rincian DPP dan PPN akan muncul otomatis.</p><ArrowDown size={17} className="mt-5 -rotate-90 text-slate-400" /></div>}
          </div>
          <div className="flex items-start gap-3 rounded-xl border border-line bg-slate-50/60 p-4"><Info size={17} className="mt-0.5 shrink-0 text-slate-600" /><div className="text-xs leading-relaxed text-slate-600"><p className="mb-1 font-medium text-slate-700">Kenali dasar perhitungannya</p><p>DPP nilai lain berbeda dari harga sebelum pajak. Skema non-mewah mengikuti <a href="https://www.pajak.go.id/id/siaran-pers/ppn-2025-kebijakan-baru-beban-pajak-tetap-ringan-untuk-masyarakat" target="_blank" rel="noreferrer" className="text-blue-700 underline decoration-blue-800 underline-offset-2 hover:text-blue-700">PMK 131/2024</a>. Perhitungan ini untuk transaksi kena PPN; tidak mencakup PPh, PPnBM, pembebasan, atau skema khusus.</p></div></div>
        </div>
      </div>
    </section>
  );
}
