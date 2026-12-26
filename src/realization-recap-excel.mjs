import { FUNDING_LABELS, MONTH_LABELS } from './realization-recap.mjs'

// One worksheet with the tables stacked like the BKU spreadsheet: yellow headers, bold totals in green.
const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } }
const TOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF92D050' } }
const BORDER = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } }
const MONEY = '#,##0;[Red]-#,##0'
const PERCENT = '0.0%'

export function recapFileName(year, now = new Date()) {
  return 'Rekap_Realisasi_TA' + year + '_' + now.toISOString().slice(0, 10) + '.xlsx'
}

export function buildRecapWorkbook(ExcelJS, recap, flow, { title, filters = [] }) {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'DFRI'
  const sheet = workbook.addWorksheet('Rekap Realisasi', { views: [{ state: 'frozen', ySplit: 0, xSplit: 1 }] })
  sheet.getColumn(1).width = 34
  for (let column = 2; column <= 17; column++) sheet.getColumn(column).width = 16
  let row = 1

  sheet.getCell(row, 1).value = title
  sheet.getCell(row, 1).font = { bold: true, size: 14 }
  row++
  if (filters.length) {
    sheet.getCell(row, 1).value = filters.join(' · ')
    sheet.getCell(row, 1).font = { italic: true, color: { argb: 'FF555555' } }
    row++
  }
  row++

  // formats: one entry per column, 'money' | 'percent' | 'count' | 'text'
  function table(heading, headers, rows, formats, totalRow) {
    sheet.getCell(row, 1).value = heading
    sheet.getCell(row, 1).font = { bold: true }
    row++
    headers.forEach((header, index) => {
      const cell = sheet.getCell(row, index + 1)
      cell.value = header
      cell.fill = HEADER_FILL
      cell.font = { bold: true }
      cell.border = BORDER
      cell.alignment = { horizontal: index ? 'center' : 'left', vertical: 'middle', wrapText: true }
    })
    row++
    const write = (values, total) => {
      values.forEach((value, index) => {
        const cell = sheet.getCell(row, index + 1)
        cell.value = value
        cell.border = BORDER
        if (formats[index] === 'money') cell.numFmt = MONEY
        if (formats[index] === 'percent') cell.numFmt = PERCENT
        if (formats[index] === 'text') cell.alignment = { wrapText: true, vertical: 'top' }
        if (total) {
          cell.font = { bold: true }
          if (index > 0) cell.fill = TOTAL_FILL
        }
      })
      row++
    }
    for (const values of rows) write(values, false)
    if (totalRow) write(totalRow, true)
    row++
  }

  const share = amount => recap.realized > 0 ? amount / recap.realized : 0
  const absorption = (amount, ceiling) => ceiling > 0 ? amount / ceiling : 0

  table('REALISASI PER BULAN', ['Bulan', 'Realisasi', 'Jumlah Transaksi', 'Kumulatif', '% Serapan Kumulatif', 'Menunggu Verifikasi'],
    [
      ...recap.months.map(month => [month.label, month.realized, month.count, month.cumulative, absorption(month.cumulative, recap.ceiling), month.pending]),
      ...recap.outsideYear ? [['Di luar TA ' + recap.year, recap.outsideYear, null, null, null, null]] : [],
    ],
    ['text', 'money', 'count', 'money', 'percent', 'money'],
    ['Total', recap.realized, recap.count, recap.realized, absorption(recap.realized, recap.ceiling), recap.pending])

  table('REALISASI PER METODE PENGADAAN', ['Metode', 'Realisasi', 'Jumlah Transaksi', '% dari Realisasi'],
    recap.methods.filter(method => method.key !== 'NONE' || method.realized).map(method => [method.label, method.realized, method.count, share(method.realized)]),
    ['text', 'money', 'count', 'percent'],
    ['Total', recap.realized, recap.count, share(recap.realized)])

  table('SERAPAN PER JENIS BELANJA', ['Jenis Belanja', 'Pagu Pos RAB', 'Realisasi', 'Jumlah Transaksi', 'Sisa', '% Serapan', '% dari Realisasi', 'Menunggu Verifikasi'],
    recap.jenis.map(row => [row.name, row.ceiling, row.realized, row.count, row.remaining, row.ceiling ? absorption(row.realized, row.ceiling) : null, share(row.realized), row.pending]),
    ['text', 'money', 'money', 'count', 'money', 'percent', 'percent', 'money'],
    ['Total', recap.ceiling, recap.realized, recap.count, recap.remaining, absorption(recap.realized, recap.ceiling), share(recap.realized), recap.pending])

  table('REALISASI PER SUMBER DANA', ['Sumber Dana', 'Pagu', 'Realisasi', 'Sisa', '% Serapan', 'Menunggu Verifikasi'],
    recap.sources.map(source => [FUNDING_LABELS[source.key] ?? source.key, source.ceiling, source.realized, source.remaining, absorption(source.realized, source.ceiling), source.pending]),
    ['text', 'money', 'money', 'money', 'percent', 'money'],
    ['Total', recap.ceiling, recap.realized, recap.remaining, absorption(recap.realized, recap.ceiling), recap.pending])

  const outside = recap.outsideYear > 0
  table('REALISASI PER PUSAT RISET',
    ['Pusat Riset', ...MONTH_LABELS, ...outside ? ['Di luar TA'] : [], 'Total', 'Pagu Anggaran', 'Sisa Anggaran'],
    recap.centers.map(center => [center.name, ...center.months, ...outside ? [center.outsideYear] : [], center.realized, center.ceiling, center.remaining]),
    ['text', ...MONTH_LABELS.map(() => 'money'), ...outside ? ['money'] : [], 'money', 'money', 'money'],
    ['Total', ...recap.months.map(month => month.realized), ...outside ? [recap.outsideYear] : [], recap.realized, recap.ceiling, recap.remaining])

  const researcherTotal = key => recap.researchers.reduce((total, researcher) => total + researcher[key], 0)
  table('REALISASI PER PERISET', ['Periset', 'Pusat Riset', 'Proposal', 'Pagu', 'Realisasi', 'Jumlah Transaksi', 'Sisa', '% Serapan', 'Menunggu Verifikasi'],
    recap.researchers.map(researcher => [researcher.name, researcher.center, researcher.proposal, researcher.ceiling, researcher.realized, researcher.count, researcher.remaining, researcher.ceiling ? absorption(researcher.realized, researcher.ceiling) : null, researcher.pending]),
    ['text', 'text', 'text', 'money', 'money', 'count', 'money', 'percent', 'money'],
    ['Total', null, null, researcherTotal('ceiling'), researcherTotal('realized'), researcherTotal('count'), researcherTotal('remaining'), absorption(researcherTotal('realized'), researcherTotal('ceiling')), researcherTotal('pending')])

  table('REALISASI PERISET PER JENIS BELANJA', ['Periset', 'Pusat Riset', 'Pagu Periset', 'Jenis Belanja', 'Realisasi', 'Jumlah Transaksi', '% dari Pagu Periset', 'Menunggu Verifikasi'],
    recap.researcherJenis.flatMap(researcher => researcher.lines.map((line, index) => [index ? '' : researcher.name, index ? '' : researcher.center, index ? null : researcher.ceiling, line.name, line.realized, line.count, researcher.ceiling ? absorption(line.realized, researcher.ceiling) : null, line.pending])),
    ['text', 'text', 'money', 'text', 'money', 'count', 'percent', 'money'])

  table('REALISASI PER PROPOSAL / KEGIATAN', ['Kode', 'Judul', 'Periset', 'Sumber', 'Pagu', 'Realisasi', 'Sisa', '% Serapan'],
    recap.proposals.map(proposal => [proposal.code || '—', proposal.title, proposal.researcher, proposal.source, proposal.ceiling, proposal.realized, proposal.remaining, absorption(proposal.realized, proposal.ceiling)]),
    ['text', 'text', 'text', 'text', 'money', 'money', 'money', 'percent'],
    ['Total', null, null, null, recap.ceiling, recap.realized, recap.remaining, absorption(recap.realized, recap.ceiling)])

  if (flow) table('SALDO KAS (SELURUH ORGANISASI)', ['Bulan', 'Debet (Masuk)', 'Kredit (Keluar)', 'Saldo'],
    [['Saldo awal', null, null, flow.opening], ...flow.months.map(month => [month.label, month.debit, month.credit, month.balance])],
    ['text', 'money', 'money', 'money'],
    ['Total', flow.debit, flow.credit, flow.closing])

  return workbook
}
