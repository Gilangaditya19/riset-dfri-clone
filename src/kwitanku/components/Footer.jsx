import React from 'react';
import { ShieldCheck, User, Sparkles } from 'lucide-react';

export function Footer() {
  return (
    <footer className="w-full border-t border-red-800 bg-gradient-to-r from-red-700 via-red-800 to-red-900 backdrop-blur-md py-3.5 sm:py-4 px-3 sm:px-6 lg:px-8 mt-auto relative z-20">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-2.5 sm:gap-3 text-xs text-white">
        <div className="flex flex-wrap items-center justify-center md:justify-start gap-1.5 sm:gap-2 text-center md:text-left">
          <ShieldCheck className="w-4 h-4 text-white animate-pulse shrink-0" />
          <span className="text-white font-medium">100% Client-Side Processing</span>
          <span className="text-white hidden sm:inline">•</span>
          <span className="text-[11px] sm:text-xs">Data finansial aman & privat di perangkat Anda</span>
        </div>

        <div className="flex flex-wrap items-center justify-center md:justify-end gap-1.5 text-white text-center text-[11px] sm:text-xs">
          <span>Kwitanku © 2026</span>
          <span className="text-white">•</span>
          <span className="inline-flex items-center gap-1">
            <User className="w-3.5 h-3.5 text-white shrink-0" />
            <span>Dibuat oleh <strong className="text-white font-semibold hover:text-red-100 transition-colors">Gilang Aditya</strong></span>
          </span>
          <span className="text-white hidden sm:inline">•</span>
          <span className="text-white font-medium">BRIN</span>
        </div>
      </div>
    </footer>
  );
}
