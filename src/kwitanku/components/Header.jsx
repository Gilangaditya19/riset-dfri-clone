import React from 'react';
import { BrinLogo } from './BrinLogo';
import { ShieldCheck, Zap, Volume2, VolumeX } from 'lucide-react';

export function Header({ onQuickExtract, isSoundMuted, onToggleSound }) {
  return (
    <header className="w-full border-b border-line bg-surface md:sticky top-0 z-30 px-3 sm:px-6 lg:px-8 py-3 sm:py-4">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-3 sm:gap-4">

        <div className="flex items-center gap-2.5 sm:gap-3 w-full md:w-auto justify-start group cursor-default">
          <BrinLogo className="w-9 h-9 sm:w-11 sm:h-11 shrink-0" size={40} />
          <div className="flex flex-col text-left min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span className="text-blue-950 font-extrabold text-xs sm:text-sm tracking-wider font-serif">BRIN</span>
              <span className="bg-red-50 text-red-700 border border-red-200 text-[8px] sm:text-[9px] font-bold px-1.5 py-0.5 rounded tracking-wide uppercase shadow-sm font-mono">
                BRIN SISTEM
              </span>
            </div>
            <span className="text-[9px] sm:text-[10px] text-slate-700 tracking-wider font-semibold uppercase mt-0.5 font-serif truncate">
              Badan Riset dan Inovasi Nasional
            </span>
            <span className="text-[8.5px] sm:text-[9.5px] text-red-600 tracking-wider sm:tracking-widest font-bold uppercase font-serif truncate">
              Organisasi Riset Penerbangan dan Antariksa
            </span>
            <span className="text-[8.5px] sm:text-[9.5px] text-red-600 tracking-wider sm:tracking-widest font-bold uppercase font-serif truncate">
              Biro Perencanaan dan Keuangan
            </span>
          </div>
        </div>

        <div className="text-center flex flex-col items-center">
          <h1 className="text-xl sm:text-2xl md:text-3xl font-extrabold tracking-tight text-red-800 flex items-center justify-center gap-1.5 font-serif">
            Kwitanku
          </h1>
          <div className="text-[9.5px] sm:text-[10.5px] tracking-wider text-slate-600 font-medium uppercase flex items-center gap-1.5 mt-0.5">
            <span>Generator Kwitansi Otomatis</span>
            <span className="text-slate-400">•</span>
            <span className="text-red-600 font-bold">100% Client-Side</span>
          </div>
        </div>

        <div className="flex items-center justify-center sm:justify-end gap-2 sm:gap-2.5 w-full md:w-auto flex-wrap">
          <button
            onClick={onToggleSound}
            type="button"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-all cursor-pointer ${
              isSoundMuted
                ? 'bg-slate-50 border-line text-slate-600 hover:text-blue-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
            title={isSoundMuted ? 'Suara Klik: Nonaktif (Klik untuk Mengaktifkan)' : 'Suara Klik: Dawn (React Bits) Aktif'}
          >
            {isSoundMuted ? (
              <VolumeX className="w-3.5 h-3.5 text-slate-600" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-rose-700 animate-pulse" />
            )}
            <span className="text-[10.5px] sm:text-[11px] font-mono hidden sm:inline">Dawn Sound</span>
          </button>

          <div className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 text-xs font-medium">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-700 animate-pulse" />
            <span className="text-[11px] sm:text-xs">100% Privat</span>
          </div>

          <button
            onClick={onQuickExtract}
            type="button"
            className="relative overflow-hidden inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-blue-800 to-blue-600 hover:from-blue-900 hover:to-blue-700 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-95"
            title="Muat data invoice sampel dan langsung ekstrak"
          >
            <div className="absolute inset-0 pointer-events-none opacity-20" aria-hidden="true">
              <div className="w-1/2 h-full bg-gradient-to-r from-transparent via-white to-transparent animate-shine" />
            </div>
            <Zap className="w-3.5 h-3.5 fill-current text-current animate-bounce" />
            <span className="relative z-10 text-[11px] sm:text-xs">Ekstraksi Cepat</span>
          </button>
        </div>

      </div>
    </header>
  );
}
