import React, { useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { rupiah } from './demo.mjs'
import { budgetTrendData } from './dashboard-budget.mjs'
import './report-charts.css'

const axis = { fill: 'var(--muted)', fontSize: 12 }
const periods = [
  ['monthly', 'Bulanan'],
  ['quarterly', 'Triwulanan'],
  ['annual', 'Tahunan'],
]
const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 })

export default function BudgetTrendChart({ state, fiscalYear }) {
  const [period, setPeriod] = useState('monthly')
  const { ceiling, points } = budgetTrendData(state, fiscalYear, period)
  const last = points[points.length - 1]

  return <section className="card report-panel charts-report budget-trend-chart">
    <div className="budget-trend-heading">
      <div>
        <h2>Grafik Anggaran Keluar &amp; Sisa Anggaran</h2>
        <p>Realisasi kumulatif dari Kredit yang disetujui pada TA {fiscalYear}; sisa anggaran = total pagu dikurangi realisasi.</p>
      </div>
      <div className="segmented" role="group" aria-label="Periode grafik anggaran">
        {periods.map(([value, label]) => <button key={value} type="button" className="button" aria-pressed={period === value} onClick={() => setPeriod(value)}>{label}</button>)}
      </div>
    </div>
    {state.proposals.length ? <>
      <div className="report-plot report-line" role="img" aria-label={'Realisasi dan sisa anggaran TA ' + fiscalYear}>
        <ResponsiveContainer>
          <LineChart data={points} margin={{ top: 14, right: 24 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" tick={axis} />
            <YAxis tick={axis} tickFormatter={value => 'Rp ' + compact.format(value)} width={78} />
            <Tooltip contentStyle={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--fg)' }}
              itemStyle={{ color: 'var(--fg)' }} formatter={value => rupiah(value)} />
            <Line dataKey="realized" name="Realisasi kumulatif" stroke="var(--report-navy)" strokeWidth={3} dot={{ r: 3 }} isAnimationActive={false} />
            <Line dataKey="remaining" name="Sisa anggaran" stroke="var(--report-green)" strokeWidth={3} dot={{ r: 3 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="budget-trend-summary">
        <span>Total pagu <strong>{rupiah(ceiling)}</strong></span>
        <span>Realisasi <strong>{rupiah(last.realized)}</strong></span>
        <span>Sisa anggaran <strong>{rupiah(last.remaining)}</strong></span>
      </div>
    </> : <p className="report-empty" role="status">Belum ada proposal anggaran untuk TA {fiscalYear}.</p>}
  </section>
}
