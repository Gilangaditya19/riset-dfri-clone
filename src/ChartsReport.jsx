import React, { useState } from 'react'
import { BarChart, Bar, CartesianGrid, LineChart, Line, PieChart, Pie, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartNoAxesCombined, ClipboardList, History, Wallet } from 'lucide-react'
import { rupiah } from './demo.mjs'
import { budgetProposalOptions } from './dashboard-budget.mjs'
import { aggregateReport, matchesReportCenter, reportYear, statusLabels } from './report-charts.mjs'
import './report-charts.css'

const series = [
  { key: 'ceiling', label: 'Pagu', color: 'var(--report-navy)' },
  { key: 'realized', label: 'Realisasi', color: 'var(--report-green)' },
  { key: 'pending', label: statusLabels.PENDING, color: 'var(--report-red)' },
]
const statusColors = { APPROVED: 'var(--report-green)', PENDING: 'var(--report-red)', REJECTED: 'var(--report-navy)' }
const axis = { fill: 'var(--muted)', fontSize: 12 }
const grid = 'var(--border)'
const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 })
const rupiahTick = value => 'Rp ' + compact.format(value)
const tooltipStyle = { background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--fg)', whiteSpace: 'normal' }
const tooltipCursor = { fill: 'var(--selected)' }

function Legend({ items }) {
  return <ul className="report-legend">{items.map(({ label, color, detail }) => <li key={label}>
    <span className="report-swatch" style={{ background: color }} aria-hidden="true" />
    <span>{label}{detail && <small>{detail}</small>}</span>
  </li>)}</ul>
}

function ChartPanel({ title, subtitle, children }) {
  return <section className="card report-panel"><h2>{title}</h2><p>{subtitle}</p>{children}</section>
}

function BudgetBars({ budgets }) {
  const labels = new Map(budgets.map((budget, index) => [budget.id, index + 1]))
  const byId = new Map(budgets.map(budget => [budget.id, budget]))
  const chartLabel = id => {
    const name = byId.get(id).name
    return labels.get(id) + '. ' + (name.length > 12 ? name.slice(0, 11) + '…' : name)
  }

  return <ChartPanel title="Pagu dan Realisasi per Periset" subtitle="Bandingkan pagu, realisasi, dan pengajuan menunggu verifikasi untuk setiap proposal.">
    <Legend items={series} />
    <div className="report-bar-scroll" tabIndex={0} aria-label="Area gulir diagram batang">
      <div className="report-plot" style={{ height: Math.max(230, budgets.length * 54 + 38) }}>
        <ResponsiveContainer>
          <BarChart data={budgets} layout="vertical" margin={{ right: 24, top: 4 }}>
            <CartesianGrid horizontal={false} stroke={grid} />
            <XAxis type="number" tick={axis} tickFormatter={rupiahTick} tickCount={4} minTickGap={12} />
            <YAxis type="category" dataKey="id" width={96} tick={axis} tickLine={false} tickFormatter={chartLabel} interval={0} />
            <Tooltip cursor={tooltipCursor} contentStyle={tooltipStyle} itemStyle={{ color: 'var(--fg)' }}
              labelFormatter={id => { const b = byId.get(id); return b ? b.name + ' · ' + b.title : '' }} formatter={rupiah} />
            {series.map(({ key, label, color }) => <Bar key={key} dataKey={key} name={label} fill={color} maxBarSize={14} radius={[0, 4, 4, 0]} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
    <details className="report-data"><summary>Lihat data anggaran per periset</summary>
      <div className="table-scroll"><table><thead><tr><th>Periset / Proposal</th>{series.map(s => <th key={s.key}>{s.label}</th>)}</tr></thead>
        <tbody>{budgets.map(b => <tr key={b.id}><th scope="row">{labels.get(b.id)}. {b.name}<small>{b.title}</small></th>{series.map(s => <td key={s.key}><code>{rupiah(b[s.key])}</code></td>)}</tr>)}</tbody>
      </table></div>
    </details>
  </ChartPanel>
}

function TransactionDonut({ statuses }) {
  const [metric, setMetric] = useState('amount')
  const items = statuses.map(s => ({ ...s, fill: statusColors[s.status], color: statusColors[s.status], detail: rupiah(s.amount) + ' · ' + s.count + ' transaksi' }))
  const total = items.reduce((sum, item) => sum + item[metric], 0)
  const format = value => metric === 'amount' ? rupiah(value) : value + ' transaksi'

  return <ChartPanel title="Status Transaksi" subtitle="Perbandingan transaksi berdasarkan status. Draf tidak disertakan.">
    <fieldset className="report-metric"><legend>Tampilkan berdasarkan</legend>
      {[['amount', 'Nominal'], ['count', 'Jumlah Transaksi']].map(([key, label]) => <label key={key}>
        <input type="radio" name="chart-status-metric" checked={metric === key} onChange={() => setMetric(key)} /> {label}
      </label>)}
    </fieldset>
    {total > 0 ? <div className="report-plot report-donut">
      <ResponsiveContainer>
        <PieChart>
          <Pie data={items.filter(item => item[metric] > 0)} dataKey={metric} nameKey="label" innerRadius="55%" outerRadius="86%" stroke="var(--bg)" isAnimationActive={false} />
          <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: 'var(--fg)' }} formatter={format} />
        </PieChart>
      </ResponsiveContainer>
    </div> : <p className="report-empty">Belum ada transaksi untuk filter ini.</p>}
    <Legend items={items} />
  </ChartPanel>
}

function MonthlyLine({ months, annualCount }) {
  return <ChartPanel title={'Tren Realisasi Bulanan · TA ' + reportYear} subtitle="Hanya transaksi disetujui, dikelompokkan berdasarkan tanggal transaksi.">
    {annualCount ? <>
      <div className="report-plot report-line">
        <ResponsiveContainer>
          <LineChart data={months} margin={{ top: 12, right: 22 }}>
            <CartesianGrid vertical={false} stroke={grid} />
            <XAxis dataKey="month" tick={axis} interval="preserveStartEnd" minTickGap={9} />
            <YAxis tick={axis} tickFormatter={rupiahTick} width={75} tickCount={5} />
            <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: 'var(--fg)' }} formatter={rupiah} />
            <Line dataKey="realized" name="Realisasi" stroke="var(--report-navy)" strokeWidth={3} dot={{ r: 3 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details className="report-data"><summary>Lihat nominal realisasi per bulan</summary>
        <dl className="report-months">{months.map(({ month, realized }) => <div key={month}><dt>{month}</dt><dd><code>{rupiah(realized)}</code></dd></div>)}</dl>
      </details>
    </> : <p className="report-empty">Belum ada transaksi disetujui pada TA {reportYear} untuk filter ini.</p>}
  </ChartPanel>
}

export default function ChartsReport({ state }) {
  const [centerId, setCenterId] = useState('')
  const [proposalId, setProposalId] = useState('')
  const options = budgetProposalOptions(state.proposals.filter(p => matchesReportCenter(p, centerId)).map(proposal => ({ proposal })))
  const { budgets, totals, statuses, months, annualCount } = aggregateReport(state, { centerId, proposalId })
  const kpis = [['Total Pagu', totals.ceiling, Wallet], ['Total Realisasi', totals.realized, ChartNoAxesCombined],
    ['Sisa Anggaran', totals.remaining, ClipboardList], [statusLabels.PENDING, totals.pending, History]]

  function changeCenter(event) {
    const nextCenterId = event.target.value
    setCenterId(nextCenterId)
    if (proposalId && !state.proposals.some(p => String(p.id) === proposalId && matchesReportCenter(p, nextCenterId))) {
      setProposalId('')
    }
  }

  return <div className="charts-report">
    <section className="dashboard-intro"><div><p className="eyebrow">Laporan &amp; Monitoring</p><h1>Laporan Diagram</h1><p>Pantau anggaran dan status transaksi dalam satu tampilan.</p></div></section>
    <section className="card report-filters" aria-label="Filter laporan">
      <label className="field"><span>Pusat Riset</span><select value={centerId} onChange={changeCenter}>
        <option value="">Semua Pusat Riset</option>
        {state.centers.map(center => <option key={center.id} value={center.id}>{center.name}</option>)}
      </select></label>
      <label className="field"><span>Proposal</span><select value={proposalId} onChange={event => setProposalId(event.target.value)}>
        <option value="">Semua Proposal</option>
        {options.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select></label>
    </section>
    {budgets.length ? <>
      <section className="dashboard-stats" aria-label="Ringkasan laporan">
        {kpis.map(([label, value, Icon]) => <div className="card stat-card" key={label}>
          <span className="stat-icon"><Icon size={19} aria-hidden="true" /></span><span>{label}</span><strong>{rupiah(value)}</strong>
        </div>)}
      </section>
      <div className="report-grid"><BudgetBars budgets={budgets} /><TransactionDonut statuses={statuses} /></div>
      <MonthlyLine months={months} annualCount={annualCount} />
    </> : statuses.some(status => status.count > 0) ? <TransactionDonut statuses={statuses} />
      : <p className="card report-empty" role="status">Tidak ada proposal yang cocok dengan filter ini.</p>}
  </div>
}
