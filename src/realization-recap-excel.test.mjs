import assert from 'node:assert/strict'
import test from 'node:test'
import ExcelJS from 'exceljs'
import { buildRecapWorkbook, recapFileName } from './realization-recap-excel.mjs'
import { cashFlow, realizationRecap } from './realization-recap.mjs'

const state = {
  centers: [{ id: 1, name: 'PR Roket' }],
  proposals: [{ id: 10, title: 'Roket A', researcher_name: 'Dony', total_fund: '1000', fiscal_year: 2026, funding_source: 'BKU', program_project_id: 'CFC.1.2' }],
  researchers: [{ id: 1, name: 'Dony', proposal_id: 10, pusat_riset_id: 1, pagu: '1000' }],
  transactions: [
    { id: 1, proposal_id: 10, researcher_id: 1, amount: '250', transaction_date: '2026-03-10', status: 'APPROVED', transaction_kind: 'KREDIT', procurement_method: 'E-COM' },
    { id: 2, proposal_id: null, researcher_id: null, amount: '2000', transaction_date: '2026-01-02', status: 'APPROVED', transaction_kind: 'DEBET' },
  ],
}

test('builds one worksheet with every recap table and its totals', async () => {
  const recap = realizationRecap(state, { fiscalYear: 2026 })
  const workbook = buildRecapWorkbook(ExcelJS, recap, cashFlow(state.transactions, 2026), { title: 'REKAP REALISASI TA 2026', filters: ['Semua sumber dana'] })
  const buffer = await workbook.xlsx.writeBuffer()
  const loaded = new ExcelJS.Workbook()
  await loaded.xlsx.load(buffer)
  const sheet = loaded.getWorksheet('Rekap Realisasi')
  const column = index => sheet.getColumn(index).values.filter(value => value !== undefined && value !== null)
  const labels = column(1)
  for (const heading of ['REKAP REALISASI TA 2026', 'REALISASI PER BULAN', 'REALISASI PER METODE PENGADAAN', 'REALISASI PER SUMBER DANA', 'REALISASI PER PUSAT RISET', 'REALISASI PER PERISET', 'SERAPAN PER JENIS BELANJA', 'REALISASI PERISET PER JENIS BELANJA', 'Belanja Bahan Riset', 'REALISASI PER PROPOSAL / KEGIATAN', 'SALDO KAS (SELURUH ORGANISASI)', 'Maret', 'E-Commerce', 'PR Roket', 'Dony', 'CFC.1.2', 'Saldo awal']) {
    assert.ok(labels.includes(heading), heading)
  }
  const rows = []
  sheet.eachRow(row => rows.push(row.values.slice(1)))
  const marchRow = rows.find(values => values[0] === 'Maret')
  assert.deepEqual(marchRow.slice(0, 4), ['Maret', 250, 1, 250])
  const totals = rows.filter(values => values[0] === 'Total')
  assert.equal(totals.length, 8)
  assert.deepEqual(rows.find(values => values[0] === 'Dony').slice(0, 7), ['Dony', 'PR Roket', 'CFC.1.2', 1000, 250, 1, 750])
  assert.equal(totals[0][1], 250)
  assert.deepEqual(rows.find(values => values[0] === 'Bulan').slice(0, 2), ['Bulan', 'Realisasi'])
  let yellow = 0
  sheet.eachRow(row => row.eachCell(cell => { if (cell.fill?.fgColor?.argb === 'FFFFFF00') yellow++ }))
  assert.ok(yellow > 20)
})

test('recapFileName includes the fiscal year and date', () => {
  assert.equal(recapFileName(2026, new Date('2026-12-26T03:00:00Z')), 'Rekap_Realisasi_TA2026_2026-12-26.xlsx')
})
