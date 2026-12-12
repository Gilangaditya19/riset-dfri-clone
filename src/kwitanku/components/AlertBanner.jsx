import React from 'react';
import { Cpu, ShieldCheck } from 'lucide-react';

export function AlertBanner() {
  return (
    <div className="w-full mb-4 sm:mb-6">
      <div className="rounded-xl bg-blue-50/50 border border-blue-100 p-3.5 sm:p-4 md:py-3.5 md:px-5 flex items-start md:items-center gap-3 sm:gap-3.5">
        <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-surface border border-blue-100 flex items-center justify-center text-blue-700 shrink-0 mt-0.5 md:mt-0 animate-float-3d">
          <Cpu className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-blue-700 animate-pulse" />
        </div>

        <div className="flex-1 text-left min-w-0">
          <h3 className="text-xs sm:text-sm md:text-base font-bold text-blue-950 tracking-wide flex items-center gap-2 font-serif">
            <span>Pemrosesan 100% di Memori Browser</span>
          </h3>
          <p className="text-[11px] sm:text-xs md:text-[13px] text-slate-700 font-normal leading-relaxed mt-0.5">
            Invoice e-commerce (PDF atau gambar) Anda diproses langsung di peramban tanpa pernah dikirim ke server. Data finansial Anda <strong className="text-blue-700 font-semibold">100% privat & aman</strong>.
          </p>
        </div>

        <div className="hidden lg:flex items-center gap-1 text-[11px] text-blue-700 bg-surface px-2.5 py-1 rounded-md border border-blue-100 font-medium font-mono shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 text-blue-700" />
          <span>No Server Logs</span>
        </div>
      </div>
    </div>
  );
}
