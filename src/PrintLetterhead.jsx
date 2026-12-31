import React from 'react'

// Kop ORPA untuk halaman cetak (RPD dan Rekap Pembelian); gayanya di .rpd-print-brand.
export default function PrintLetterhead() {
  return <header className="rpd-print-brand">
    <img src="/kwitanku/brin_logo_official.svg" alt="Logo BRIN" />
    <div>
      <h1>ORGANISASI RISET PENERBANGAN DAN ANTARIKSA</h1>
      <p>Jalan Raya Jakarta-Bogor KM. 46, Cibinong, Jawa Barat 16911</p>
      <p>Telepon/WA: 081110684678 · Surel: orpa@brin.go.id</p>
      <p>Laman: https://www.brin.go.id</p>
    </div>
  </header>
}
