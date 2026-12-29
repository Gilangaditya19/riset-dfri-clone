import React, { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, CheckCircle2, Download } from 'lucide-react'
import { rupiah } from './demo.mjs'
import { researcherCenterOptions } from './researcher-filter.mjs'
import { fundingLabel, fundingOptions } from './funding-types.mjs'
import {
  MONTH_LABELS, cashFlow, crossCheck, realizationRecap, recapPercent, recapScope, recapYearOptions,
} from './realization-recap.mjs'

const percentFormat = new Intl.NumberFormat('id-ID', { style: 'percent', maximumFractionDigits: 1 })
const percent = (amount, ceiling) => percentFormat.format(recapPercent(amount, ceiling))
const number = value => value ? new Intl.NumberFormat('id-ID').format(value) : '0'
const money = value => <span className={value < 0 ? 'recap-negative' : undefined}>{number(value)}</span>

const SECTIONS = [
  ['rekap-bulan', 'Per Bulan'], ['rekap-metode', 'Metode Pengadaan'], ['rekap-jenis', 'Jenis Belanja'], ['rekap-sumber', 'Sumber Dana'],
  ['rekap-pusat', 'Pusat Riset'], ['rekap-periset', 'Periset'], ['rekap-periset-jenis', 'Periset × Jenis'], ['rekap-proposal', 'Proposal'], ['rekap-kas', 'Saldo Kas'],
]

function Section({ id, title, description, children }) {
  return <section className="card recap-section" id={id} aria-labelledby={id + '-title'}>
    <div><h2 id={id + '-title'}>{title}</h2>{description && <p>{description}</p>}</div>
    <div className="recap-table-wrap">{children}</div>
  </section>
}

function defaultYear(years, state) {
  const current = new Date().getFullYear()
  const withProposals = new Set(state.proposals.map(proposal => Number(proposal.fiscal_year)))
  return String(withProposals.has(current) ? current : years.find(year => withProposals.has(year)) ?? current)
}

export default function RealizationRecap({ state }) {
  const years = useMemo(() => recapYearOptions(state), [state])
  const [year, setYear] = useState(() => defaultYear(years, state))
  const [fundingSource, setFundingSource] = useState('')
  const [centerId, setCenterId] = useState('')
  const [exporting, setExporting] = useState(false)
  const yearScope = useMemo(() => recapScope(state, { fiscalYear: year, fundingSource }), [state, year, fundingSource])
  const centerOptions = researcherCenterOptions(yearScope.researchers, state.centers ?? [])
  const recap = useMemo(() => realizationRecap(state, { fiscalYear: year, fundingSource, centerId }), [state, year, fundingSource, centerId])
  const flow = useMemo(() => cashFlow(state.transactions, year), [state.transactions, year])
  const checks = crossCheck(recap)
  const mismatches = checks.filter(check => check.difference !== 0)
  const centerName = centerOptions.find(option => option.key === centerId)?.name
  const sourceOptions = fundingOptions(state, year)
  const sourceOption = sourceOptions.find(option => option.kode === fundingSource)
  const filters = ['TA ' + year, fundingSource ? 'Sumber dana ' + (sourceOption ? fundingLabel(sourceOption) : fundingSource) : 'Semua sumber dana', centerName ?? 'Semua pusat riset']
  const outside = recap.outsideYear > 0
  const scoped = Boolean(fundingSource || centerId)
  const researcherTotals = recap.researchers.reduce((total, row) => ({ ceiling: total.ceiling + row.ceiling, realized: total.realized + row.realized, remaining: total.remaining + row.remaining, pending: total.pending + row.pending, count: total.count + row.count }), { ceiling: 0, realized: 0, remaining: 0, pending: 0, count: 0 })

  async function exportExcel() {
    if (exporting) return
    setExporting(true)
    try {
      const [{ default: ExcelJS }, { buildRecapWorkbook, recapFileName }] = await Promise.all([import('exceljs'), import('./realization-recap-excel.mjs')])
      const workbook = buildRecapWorkbook(ExcelJS, recap, scoped ? null : flow, { title: 'REKAP REALISASI TA ' + year, filters })
      const buffer = await workbook.xlsx.writeBuffer()
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const link = document.createElement('a')
      link.href = url
      link.download = recapFileName(year)
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast.success('Rekap Realisasi diunduh.')
    } catch (err) {
      toast.error('Ekspor Excel gagal: ' + err.message)
    } finally {
      setExporting(false)
    }
  }

  return <div className="recap-page">
    <header className="page-heading">
      <div><h1>Rekap Realisasi</h1><p>Realisasi = transaksi Kredit yang sudah disetujui, termasuk realisasi SPPD. Semua tabel dijumlahkan dari data yang sama.</p></div>
      <button type="button" className="button primary" onClick={exportExcel} disabled={exporting}><Download size={16} /> {exporting ? 'Menyiapkan…' : 'Unduh Excel'}</button>
    </header>

    <section className="card recap-filters">
      <label className="field"><span>Tahun anggaran</span><select value={year} onChange={event => {
        const next = event.target.value
        setYear(next)
        setCenterId('')
        if (!fundingOptions(state, next).some(option => option.kode === fundingSource)) setFundingSource('')
      }}>
        {years.map(option => <option key={option} value={option}>TA {option}</option>)}
      </select></label>
      <label className="field"><span>Sumber dana</span><select value={fundingSource} onChange={event => { setFundingSource(event.target.value); setCenterId('') }}>
        <option value="">Semua sumber dana</option>
        {sourceOptions.map(option => <option key={option.kode} value={option.kode}>{fundingLabel(option)}</option>)}
      </select></label>
      <label className="field"><span>Pusat riset</span><select value={centerId} onChange={event => setCenterId(event.target.value)}>
        <option value="">Semua pusat riset</option>
        {centerOptions.map(option => <option key={option.key} value={option.key}>{option.name} ({option.count} periset)</option>)}
      </select></label>
    </section>

    <section className="dashboard-stats recap-stats" aria-label="Ringkasan realisasi">
      <div className="card stat-card"><span>Pagu Anggaran</span><strong>{rupiah(recap.ceiling)}</strong><small>{recap.proposals.length} proposal · {recap.researcherCount} periset</small></div>
      <div className="card stat-card"><span>Realisasi</span><strong>{rupiah(recap.realized)}</strong><small>{recap.count} transaksi disetujui</small></div>
      <div className="card stat-card"><span>Sisa Anggaran</span><strong>{rupiah(recap.remaining)}</strong><small>Pagu dikurangi realisasi</small></div>
      <div className="card stat-card"><span>Serapan</span><strong>{percent(recap.realized, recap.ceiling)}</strong><small>Realisasi ÷ pagu</small></div>
      <div className="card stat-card"><span>Menunggu Verifikasi</span><strong>{rupiah(recap.pending)}</strong><small>Belum masuk realisasi</small></div>
      {!scoped && <div className="card stat-card"><span>Saldo Kas Akhir</span><strong>{rupiah(flow.closing)}</strong><small>Debet dikurangi Kredit</small></div>}
    </section>

    {mismatches.length
      ? <p className="purchase-warning recap-check" role="alert"><AlertTriangle size={16} aria-hidden="true" /> Ada tabel yang tidak cocok dengan total realisasi {rupiah(recap.realized)}: {mismatches.map(check => check.label + ' (selisih ' + rupiah(check.difference) + ')').join(', ')}.</p>
      : <p className="recap-check ok"><CheckCircle2 size={16} aria-hidden="true" /> Semua tabel cocok dengan total realisasi {rupiah(recap.realized)} (selisih 0).</p>}

    <nav className="recap-jump" aria-label="Lompat ke tabel">
      {SECTIONS.filter(([id]) => id !== 'rekap-kas' || !scoped).map(([id, label]) => <a key={id} href={'#' + id}>{label}</a>)}
    </nav>

    <Section id="rekap-bulan" title="Realisasi per Bulan" description={'Menurut tanggal transaksi.' + (outside ? ' Transaksi proposal TA ' + year + ' yang bertanggal di luar tahun itu ditampilkan terpisah.' : '')}>
      <table className="recap-table">
        <thead><tr><th scope="col">Bulan</th><th scope="col">Realisasi</th><th scope="col">Transaksi</th><th scope="col">Kumulatif</th><th scope="col">% Serapan Kumulatif</th><th scope="col">Menunggu Verifikasi</th></tr></thead>
        <tbody>
          {recap.months.map(month => <tr key={month.index}><th scope="row">{month.label}</th><td>{money(month.realized)}</td><td>{month.count}</td><td>{money(month.cumulative)}</td><td>{percent(month.cumulative, recap.ceiling)}</td><td>{money(month.pending)}</td></tr>)}
          {outside && <tr><th scope="row">Di luar TA {year}</th><td>{money(recap.outsideYear)}</td><td>—</td><td>—</td><td>—</td><td>—</td></tr>}
        </tbody>
        <tfoot><tr><th scope="row">Total</th><td>{money(recap.realized)}</td><td>{recap.count}</td><td>{money(recap.realized)}</td><td>{percent(recap.realized, recap.ceiling)}</td><td>{money(recap.pending)}</td></tr></tfoot>
      </table>
    </Section>

    <Section id="rekap-metode" title="Realisasi per Metode Pengadaan">
      <table className="recap-table">
        <thead><tr><th scope="col">Metode</th><th scope="col">Realisasi</th><th scope="col">Transaksi</th><th scope="col">% dari Realisasi</th></tr></thead>
        <tbody>{recap.methods.filter(method => method.key !== 'NONE' || method.realized).map(method => <tr key={method.key}><th scope="row">{method.label}</th><td>{money(method.realized)}</td><td>{method.count}</td><td>{percent(method.realized, recap.realized)}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row">Total</th><td>{money(recap.realized)}</td><td>{recap.count}</td><td>{percent(recap.realized, recap.realized)}</td></tr></tfoot>
      </table>
    </Section>

    <Section id="rekap-jenis" title="Serapan per Jenis Belanja" description={centerId ? 'Realisasi dikelompokkan menurut jenis belanja yang dipilih di transaksi. Pagu periset tidak dibagi per jenis, jadi pagu per jenis tidak ditampilkan saat memfilter pusat riset.' : 'Realisasi dikelompokkan menurut jenis belanja yang dipilih di transaksi. Pagu adalah pos RAB proposal dengan nama jenis tersebut; jenis yang dicatat pada pos umum proposal (Semua Jenis Belanja, atau Anggaran Proposal pada data lama) tidak punya pagu sendiri. Baris pos umum menampilkan pagunya; sisa dan serapannya dihitung dari semua transaksi yang dicatat di pos itu, sedangkan realisasinya tetap masuk ke baris jenis masing-masing.'}>
      <table className="recap-table">
        <thead><tr><th scope="col">Jenis Belanja</th><th scope="col">Pagu Pos RAB</th><th scope="col">Realisasi</th><th scope="col">Transaksi</th><th scope="col">Sisa</th><th scope="col">% Serapan</th><th scope="col">% dari Realisasi</th><th scope="col">Menunggu Verifikasi</th></tr></thead>
        <tbody>{recap.jenis.map(row => <tr key={row.name}><th scope="row">{row.name}</th><td>{row.ceiling == null ? '—' : money(row.ceiling)}</td><td>{money(row.realized)}</td><td>{row.count}</td><td>{row.remaining == null ? '—' : money(row.remaining)}</td><td>{row.ceiling ? percent(row.posRealized ?? row.realized, row.ceiling) : '—'}</td><td>{percent(row.realized, recap.realized)}</td><td>{money(row.pending)}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row">Total</th><td>{money(recap.ceiling)}</td><td>{money(recap.realized)}</td><td>{recap.count}</td><td>{money(recap.remaining)}</td><td>{percent(recap.realized, recap.ceiling)}</td><td>{percent(recap.realized, recap.realized)}</td><td>{money(recap.pending)}</td></tr></tfoot>
      </table>
    </Section>

    <Section id="rekap-sumber" title="Realisasi per Sumber Dana">
      <table className="recap-table">
        <thead><tr><th scope="col">Sumber Dana</th><th scope="col">Pagu</th><th scope="col">Realisasi</th><th scope="col">Sisa</th><th scope="col">% Serapan</th><th scope="col">Menunggu Verifikasi</th></tr></thead>
        <tbody>{recap.sources.map(source => <tr key={source.key}><th scope="row">{source.label}</th><td>{money(source.ceiling)}</td><td>{money(source.realized)}</td><td>{money(source.remaining)}</td><td>{percent(source.realized, source.ceiling)}</td><td>{money(source.pending)}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row">Total</th><td>{money(recap.ceiling)}</td><td>{money(recap.realized)}</td><td>{money(recap.remaining)}</td><td>{percent(recap.realized, recap.ceiling)}</td><td>{money(recap.pending)}</td></tr></tfoot>
      </table>
    </Section>

    <Section id="rekap-pusat" title="Realisasi per Pusat Riset" description="Pusat riset mengikuti periset pada transaksi. Pagu adalah jumlah pagu periset di pusat tersebut.">
      <table className="recap-table recap-wide">
        <thead><tr><th scope="col">Pusat Riset</th>{MONTH_LABELS.map(label => <th scope="col" key={label}>{label.slice(0, 3)}</th>)}{outside && <th scope="col">Di luar TA</th>}<th scope="col">Total</th><th scope="col">Pagu Anggaran</th><th scope="col">Sisa Anggaran</th><th scope="col">% Serapan</th></tr></thead>
        <tbody>{recap.centers.map(center => <tr key={center.key}><th scope="row">{center.name}</th>{center.months.map((value, index) => <td key={index}>{money(value)}</td>)}{outside && <td>{money(center.outsideYear)}</td>}<td>{money(center.realized)}</td><td>{money(center.ceiling)}</td><td>{money(center.remaining)}</td><td>{percent(center.realized, center.ceiling)}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row">Total</th>{recap.months.map(month => <td key={month.index}>{money(month.realized)}</td>)}{outside && <td>{money(recap.outsideYear)}</td>}<td>{money(recap.realized)}</td><td>{money(recap.ceiling)}</td><td>{money(recap.remaining)}</td><td>{percent(recap.realized, recap.ceiling)}</td></tr></tfoot>
      </table>
    </Section>

    <Section id="rekap-periset" title="Realisasi per Periset" description="Pagu adalah pagu periset; sisa = pagu dikurangi realisasi. Periset yang belum punya realisasi tetap ditampilkan.">
      <table className="recap-table">
        <thead><tr><th scope="col">Periset</th><th scope="col">Pusat Riset</th><th scope="col">Proposal</th><th scope="col">Pagu</th><th scope="col">Realisasi</th><th scope="col">Transaksi</th><th scope="col">Sisa</th><th scope="col">% Serapan</th><th scope="col">Menunggu</th></tr></thead>
        <tbody>{recap.researchers.length ? recap.researchers.map(researcher => <tr key={researcher.key}>
          <th scope="row">{researcher.name}</th><td className="recap-text">{researcher.center}</td><td className="recap-text">{researcher.proposal}</td>
          <td>{money(researcher.ceiling)}</td><td>{money(researcher.realized)}</td><td>{researcher.count}</td><td>{money(researcher.remaining)}</td><td>{researcher.ceiling ? percent(researcher.realized, researcher.ceiling) : '—'}</td><td>{money(researcher.pending)}</td>
        </tr>) : <tr><td colSpan={9} className="recap-text">Belum ada periset pada TA {year}.</td></tr>}</tbody>
        <tfoot><tr><th scope="row" colSpan={3}>Total</th><td>{money(researcherTotals.ceiling)}</td><td>{money(researcherTotals.realized)}</td><td>{researcherTotals.count}</td><td>{money(researcherTotals.remaining)}</td><td>{percent(researcherTotals.realized, researcherTotals.ceiling)}</td><td>{money(researcherTotals.pending)}</td></tr></tfoot>
      </table>
    </Section>

    <Section id="rekap-periset-jenis" title="Realisasi Periset per Jenis Belanja" description="Semua jenis belanja mengambil dari pagu periset yang sama; tabel ini menunjukkan pembagian realisasinya.">
      <table className="recap-table">
        <thead><tr><th scope="col">Periset</th><th scope="col">Jenis Belanja</th><th scope="col">Realisasi</th><th scope="col">Transaksi</th><th scope="col">% dari Pagu Periset</th><th scope="col">Menunggu</th></tr></thead>
        <tbody>{recap.researcherJenis.length ? recap.researcherJenis.flatMap(researcher => researcher.lines.map((line, index) => <tr key={researcher.key + '-' + line.name} className={index === 0 ? 'recap-group-start' : undefined}>
          {index === 0 && <th scope="rowgroup" rowSpan={researcher.lines.length}>{researcher.name}<small>{researcher.center}</small><small>Pagu {number(researcher.ceiling)} · Sisa {number(researcher.remaining)}</small></th>}
          <td className="recap-text">{line.name}</td><td>{money(line.realized)}</td><td>{line.count}</td><td>{researcher.ceiling ? percent(line.realized, researcher.ceiling) : '—'}</td><td>{money(line.pending)}</td>
        </tr>)) : <tr><td colSpan={6} className="recap-text">Belum ada periset pada TA {year}.</td></tr>}</tbody>
      </table>
    </Section>

    <Section id="rekap-proposal" title="Realisasi per Proposal / Kegiatan" description="Kode diambil dari ID proyek Tim Program, atau nomor kontrak bila belum ada.">
      <table className="recap-table">
        <thead><tr><th scope="col">Kode</th><th scope="col">Judul</th><th scope="col">Sumber</th><th scope="col">Pagu</th><th scope="col">Realisasi</th><th scope="col">Sisa</th><th scope="col">% Serapan</th><th scope="col">Menunggu</th></tr></thead>
        <tbody>{recap.proposals.length ? recap.proposals.map(proposal => <tr key={proposal.id}>
          <th scope="row">{proposal.code || '—'}</th><td className="recap-text">{proposal.title}<small>{proposal.researcher}</small></td><td className="recap-text">{proposal.source}</td>
          <td>{money(proposal.ceiling)}</td><td>{money(proposal.realized)}</td><td>{money(proposal.remaining)}</td><td>{percent(proposal.realized, proposal.ceiling)}</td><td>{money(proposal.pending)}</td>
        </tr>) : <tr><td colSpan={8} className="recap-text">Belum ada proposal pada TA {year}.</td></tr>}</tbody>
        <tfoot><tr><th scope="row" colSpan={3}>Total</th><td>{money(recap.ceiling)}</td><td>{money(recap.realized)}</td><td>{money(recap.remaining)}</td><td>{percent(recap.realized, recap.ceiling)}</td><td>{money(recap.pending)}</td></tr></tfoot>
      </table>
    </Section>

    {!scoped && <Section id="rekap-kas" title="Saldo Kas" description="Seluruh organisasi: Debet (kas masuk) dikurangi Kredit (kas keluar) yang disetujui. Saldo awal dari tahun-tahun sebelumnya.">
      <table className="recap-table">
        <thead><tr><th scope="col">Bulan</th><th scope="col">Debet (Masuk)</th><th scope="col">Kredit (Keluar)</th><th scope="col">Saldo</th></tr></thead>
        <tbody>
          <tr><th scope="row">Saldo awal</th><td>—</td><td>—</td><td>{money(flow.opening)}</td></tr>
          {flow.months.map(month => <tr key={month.index}><th scope="row">{month.label}</th><td>{money(month.debit)}</td><td>{money(month.credit)}</td><td>{money(month.balance)}</td></tr>)}
        </tbody>
        <tfoot><tr><th scope="row">Total</th><td>{money(flow.debit)}</td><td>{money(flow.credit)}</td><td>{money(flow.closing)}</td></tr></tfoot>
      </table>
    </Section>}
  </div>
}
