import { isDebit } from './transaction-ledger.mjs'
import { STANDARD_RAB_ITEMS, jenisBelanja, standardJenis, standardRabIndex } from './rab-items.mjs'
import { fundingLabel, fundingOptions } from './funding-types.mjs'
import { researcherWithKode } from './researcher-filter.mjs'

// Rekap Realisasi: approved Kredit transactions of one fiscal year, summed by month, procurement method,
// funding source, research center, researcher and proposal, plus the cash balance. Every table adds up to the same
// realisasi total; crossCheck reports any table that does not.

export const realizationRecapPath = '/reports/realization'
export const MONTH_LABELS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
export const METHOD_LABELS = { 'E-COM': 'E-Commerce', PENYEDIA: 'Penyedia', SWAKELOLA: 'Swakelola', NONE: 'Tanpa metode' }
export const NO_CENTER = 'none'
export const UNALLOCATED = 'unallocated'
export const NO_RESEARCHER = 'no-researcher'
export const NO_ITEM = 'Tanpa pos RAB'

const amountOf = transaction => Number(transaction.amount) || 0
const yearOf = date => Number(String(date ?? '').slice(0, 4))
const monthIndex = date => Number(String(date ?? '').slice(5, 7)) - 1
const emptyMonths = () => Array(12).fill(0)
const sum = values => values.reduce((total, value) => total + value, 0)

// Proposals and researchers in scope. With a center filter the ceiling is the pagu of that center's
// researchers, otherwise the full pagu of every proposal.
export function recapScope(state, { fiscalYear, fundingSource = '', centerId = '' }) {
  const year = Number(fiscalYear)
  const proposals = state.proposals.filter(proposal => Number(proposal.fiscal_year) === year
    && (!fundingSource || (proposal.funding_source ?? 'BKU') === fundingSource))
  const proposalIds = new Set(proposals.map(proposal => proposal.id))
  const centerKey = researcher => researcher?.pusat_riset_id == null ? NO_CENTER : String(researcher.pusat_riset_id)
  const researchers = state.researchers.filter(researcher => proposalIds.has(researcher.proposal_id)
    && (!centerId || centerKey(researcher) === String(centerId)))
  const researcherById = new Map(state.researchers.map(researcher => [researcher.id, researcher]))
  const inScope = transaction => proposalIds.has(transaction.proposal_id) && !isDebit(transaction)
    && (!centerId || centerKey(researcherById.get(transaction.researcher_id)) === String(centerId))
  const transactions = state.transactions.filter(inScope)
  return { year, proposals, researchers, transactions, researcherById, centerKey }
}

export function realizationRecap(state, options) {
  const { year, proposals, researchers, transactions, researcherById, centerKey } = recapScope(state, options)
  const centerFiltered = Boolean(options.centerId)
  const approved = transactions.filter(transaction => transaction.status === 'APPROVED')
  const pendingRows = transactions.filter(transaction => transaction.status === 'PENDING')

  // Per bulan. Transactions dated outside the fiscal year still count toward the total.
  const months = MONTH_LABELS.map((label, index) => ({ index, label, realized: 0, count: 0, pending: 0, cumulative: 0 }))
  let outsideYear = 0
  for (const transaction of approved) {
    const month = months[monthIndex(transaction.transaction_date)]
    if (yearOf(transaction.transaction_date) === year && month) {
      month.realized += amountOf(transaction)
      month.count++
    } else outsideYear += amountOf(transaction)
  }
  for (const transaction of pendingRows) {
    const month = months[monthIndex(transaction.transaction_date)]
    if (yearOf(transaction.transaction_date) === year && month) month.pending += amountOf(transaction)
  }
  let running = 0
  for (const month of months) month.cumulative = running += month.realized

  const realized = sum(approved.map(amountOf))
  const pending = sum(pendingRows.map(amountOf))

  // Ceiling: researcher pagu per center; without a center filter, pagu not yet allocated to a researcher
  // is shown on its own row so the column still adds up to the proposals' total.
  const researcherCeiling = sum(researchers.map(researcher => Number(researcher.pagu) || 0))
  const proposalCeiling = sum(proposals.map(proposal => Number(proposal.total_fund) || 0))
  const ceiling = centerFiltered ? researcherCeiling : proposalCeiling

  // Per metode pengadaan.
  const methods = Object.keys(METHOD_LABELS).map(key => ({ key, label: METHOD_LABELS[key], realized: 0, count: 0 }))
  for (const transaction of approved) {
    const method = methods.find(row => row.key === transaction.procurement_method) ?? methods.find(row => row.key === 'NONE')
    method.realized += amountOf(transaction)
    method.count++
  }

  // Per sumber dana: jenis anggaran TA ini (jenis_anggaran), ditambah kode lain yang masih dipakai proposalnya.
  const proposalById = new Map(proposals.map(proposal => [proposal.id, proposal]))
  const sources = fundingOptions(state, year).map(option => ({ key: option.kode, label: fundingLabel(option), ceiling: 0, realized: 0, pending: 0 }))
  const sourceOf = proposal => {
    const key = proposal?.funding_source ?? 'BKU'
    let row = sources.find(source => source.key === key)
    if (!row) sources.push(row = { key, label: key, ceiling: 0, realized: 0, pending: 0 })
    return row
  }
  if (centerFiltered) for (const researcher of researchers) sourceOf(proposalById.get(researcher.proposal_id)).ceiling += Number(researcher.pagu) || 0
  else for (const proposal of proposals) sourceOf(proposal).ceiling += Number(proposal.total_fund) || 0
  for (const transaction of approved) sourceOf(proposalById.get(transaction.proposal_id)).realized += amountOf(transaction)
  for (const transaction of pendingRows) sourceOf(proposalById.get(transaction.proposal_id)).pending += amountOf(transaction)
  for (const source of sources) source.remaining = source.ceiling - source.realized

  // Pusat riset × bulan, with ceiling and remaining.
  const centerNames = new Map((state.centers ?? []).map(center => [String(center.id), center.name]))
  const centerRows = new Map()
  const centerName = key => key === NO_CENTER ? 'Tanpa pusat riset' : key === UNALLOCATED ? 'Belum dialokasikan ke periset' : key === NO_RESEARCHER ? 'Tanpa periset (data lama)' : centerNames.get(key) ?? 'Pusat riset #' + key
  const centerRow = key => {
    if (!centerRows.has(key)) {
      centerRows.set(key, { key, name: centerName(key), months: emptyMonths(), outsideYear: 0, realized: 0, ceiling: 0 })
    }
    return centerRows.get(key)
  }
  for (const researcher of researchers) centerRow(centerKey(researcher)).ceiling += Number(researcher.pagu) || 0
  if (!centerFiltered && proposalCeiling !== researcherCeiling) centerRow(UNALLOCATED).ceiling += proposalCeiling - researcherCeiling
  for (const transaction of approved) {
    const row = centerRow(transaction.researcher_id == null ? NO_RESEARCHER : centerKey(researcherById.get(transaction.researcher_id)))
    const index = monthIndex(transaction.transaction_date)
    if (yearOf(transaction.transaction_date) === year && index >= 0 && index < 12) row.months[index] += amountOf(transaction)
    else row.outsideYear += amountOf(transaction)
    row.realized += amountOf(transaction)
  }
  const centers = [...centerRows.values()]
    .map(row => ({ ...row, remaining: row.ceiling - row.realized }))
    .sort((a, b) => (a.key === UNALLOCATED) - (b.key === UNALLOCATED) || (a.key === NO_RESEARCHER) - (b.key === NO_RESEARCHER) || (a.key === NO_CENTER) - (b.key === NO_CENTER) || a.name.localeCompare(b.name, 'id'))

  // Per periset: every researcher in scope (also those without realisasi yet), plus legacy transactions
  // that have no researcher.
  const researcherRows = new Map()
  const researcherRow = (key, researcher) => {
    if (!researcherRows.has(key)) {
      const proposal = researcher ? proposalById.get(researcher.proposal_id) : null
      researcherRows.set(key, {
        key, id: researcher?.id ?? null, name: researcher ? researcherWithKode(researcher) : 'Tanpa periset (data lama)',
        center: researcher ? centerName(centerKey(researcher)) : '—',
        proposal: proposal ? proposal.program_project_id || proposal.contract_number || proposal.title : '—',
        ceiling: researcher ? Number(researcher.pagu) || 0 : 0, realized: 0, pending: 0, count: 0,
      })
    }
    return researcherRows.get(key)
  }
  for (const researcher of researchers) researcherRow(String(researcher.id), researcher)
  for (const transaction of approved) {
    const researcher = researcherById.get(transaction.researcher_id)
    const row = researcherRow(researcher ? String(researcher.id) : NO_RESEARCHER, researcher)
    row.realized += amountOf(transaction)
    row.count++
  }
  for (const transaction of pendingRows) {
    const researcher = researcherById.get(transaction.researcher_id)
    researcherRow(researcher ? String(researcher.id) : NO_RESEARCHER, researcher).pending += amountOf(transaction)
  }
  const researcherList = [...researcherRows.values()]
    .map(row => ({ ...row, remaining: row.ceiling - row.realized }))
    .sort((a, b) => (a.key === NO_RESEARCHER) - (b.key === NO_RESEARCHER) || a.center.localeCompare(b.center, 'id') || a.name.localeCompare(b.name, 'id'))

  // Per jenis belanja: realisasi grouped by the jenis belanja of each transaction. The ceiling is the
  // proposals' pos pagu; with a center filter there is none, since researcher pagu is not divided per pos.
  const itemNameOf = (proposalId, itemId) => {
    const item = (proposalById.get(proposalId)?.budget_items ?? []).find(row => Number(row.id) === Number(itemId))
    return (item && jenisBelanja(item.name)) || NO_ITEM
  }
  // The jenis chosen on the transaction wins; older transactions fall back to their pos name.
  const jenisOf = transaction => standardJenis(transaction.jenis_belanja) ?? itemNameOf(transaction.proposal_id, transaction.budget_item_id)
  const jenisRows = new Map()
  const jenisRow = name => {
    if (!jenisRows.has(name)) jenisRows.set(name, { name, ceiling: centerFiltered ? null : 0, realized: 0, pending: 0, count: 0 })
    return jenisRows.get(name)
  }
  for (const name of STANDARD_RAB_ITEMS) jenisRow(name)
  if (!centerFiltered) for (const proposal of proposals) {
    const items = proposal.budget_items ?? []
    for (const item of items) jenisRow(jenisBelanja(item.name) || NO_ITEM).ceiling += Number(item.amount) || 0
    const unitemized = (Number(proposal.total_fund) || 0) - sum(items.map(item => Number(item.amount) || 0))
    if (unitemized) jenisRow(NO_ITEM).ceiling += unitemized
  }
  for (const transaction of approved) {
    const row = jenisRow(jenisOf(transaction))
    row.realized += amountOf(transaction)
    row.count++
  }
  for (const transaction of pendingRows) jenisRow(jenisOf(transaction)).pending += amountOf(transaction)
  // A general pos (Semua Jenis Belanja, or an older name such as Anggaran Proposal) keeps its own pagu, while
  // its transactions count under the jenis chosen on them. Its sisa is the pagu minus everything booked on it.
  const bookedOn = name => sum(approved.filter(transaction => itemNameOf(transaction.proposal_id, transaction.budget_item_id) === name).map(amountOf))
  const jenis = [...jenisRows.values()]
    .filter(row => standardRabIndex(row.name) < STANDARD_RAB_ITEMS.length || row.ceiling || row.realized || row.pending)
    .map(row => {
      const general = standardRabIndex(row.name) >= STANDARD_RAB_ITEMS.length && row.name !== NO_ITEM && row.ceiling
      const posRealized = general ? bookedOn(row.name) : null
      return { ...row, posRealized, remaining: row.ceiling ? row.ceiling - (general ? posRealized : row.realized) : null }
    })
    .sort((a, b) => standardRabIndex(a.name) - standardRabIndex(b.name) || a.name.localeCompare(b.name, 'id'))

  // Periset × jenis belanja: how each researcher's realisasi (taken from their one pagu) splits over the pos.
  const researcherJenis = researcherList.map(row => {
    const own = transaction => row.id == null ? !researcherById.has(transaction.researcher_id) : transaction.researcher_id === row.id
    const lines = new Map(STANDARD_RAB_ITEMS.map(name => [name, { name, realized: 0, pending: 0, count: 0 }]))
    const line = name => lines.get(name) ?? lines.set(name, { name, realized: 0, pending: 0, count: 0 }).get(name)
    for (const transaction of approved.filter(own)) {
      const target = line(jenisOf(transaction))
      target.realized += amountOf(transaction)
      target.count++
    }
    for (const transaction of pendingRows.filter(own)) line(jenisOf(transaction)).pending += amountOf(transaction)
    return {
      key: row.key, name: row.name, center: row.center, ceiling: row.ceiling, realized: row.realized, remaining: row.remaining,
      lines: [...lines.values()].filter(item => standardRabIndex(item.name) < STANDARD_RAB_ITEMS.length || item.realized || item.pending)
        .sort((a, b) => standardRabIndex(a.name) - standardRabIndex(b.name) || a.name.localeCompare(b.name, 'id')),
    }
  })

  // Per proposal (kegiatan).
  const proposalRows = proposals.map(proposal => {
    const own = approved.filter(transaction => transaction.proposal_id === proposal.id)
    const proposalResearchers = researchers.filter(researcher => researcher.proposal_id === proposal.id)
    const rowCeiling = centerFiltered ? sum(proposalResearchers.map(researcher => Number(researcher.pagu) || 0)) : Number(proposal.total_fund) || 0
    const rowRealized = sum(own.map(amountOf))
    return {
      id: proposal.id, code: proposal.program_project_id || proposal.contract_number || '', title: proposal.title,
      researcher: proposal.researcher_name, source: proposal.funding_source ?? 'BKU',
      ceiling: rowCeiling, realized: rowRealized, pending: sum(pendingRows.filter(row => row.proposal_id === proposal.id).map(amountOf)), remaining: rowCeiling - rowRealized,
    }
  }).filter(row => !centerFiltered || row.ceiling > 0 || row.realized > 0)
    .sort((a, b) => a.code.localeCompare(b.code, 'id', { numeric: true }) || a.title.localeCompare(b.title, 'id'))

  return {
    year, ceiling, realized, pending, remaining: ceiling - realized, outsideYear,
    count: approved.length, months, methods, sources, centers, researchers: researcherList, jenis, researcherJenis, proposals: proposalRows,
    researcherCount: researchers.length, researcherById,
  }
}

// Saldo kas per month for the whole organization: approved Debet in, approved Kredit out.
export function cashFlow(transactions, fiscalYear) {
  const year = Number(fiscalYear)
  let opening = 0
  const months = MONTH_LABELS.map((label, index) => ({ index, label, debit: 0, credit: 0, balance: 0 }))
  for (const transaction of transactions) {
    if (transaction.status !== 'APPROVED') continue
    const signed = isDebit(transaction) ? amountOf(transaction) : -amountOf(transaction)
    const transactionYear = yearOf(transaction.transaction_date)
    if (transactionYear < year) opening += signed
    else if (transactionYear === year) {
      const month = months[monthIndex(transaction.transaction_date)]
      if (!month) continue
      if (isDebit(transaction)) month.debit += amountOf(transaction)
      else month.credit += amountOf(transaction)
    }
  }
  let balance = opening
  for (const month of months) balance = month.balance = balance + month.debit - month.credit
  return { opening, months, closing: balance, debit: sum(months.map(month => month.debit)), credit: sum(months.map(month => month.credit)) }
}

// Every table must add up to the same realisasi total.
export function crossCheck(recap) {
  const checks = [
    ['Per bulan', sum(recap.months.map(month => month.realized)) + recap.outsideYear],
    ['Per metode pengadaan', sum(recap.methods.map(row => row.realized))],
    ['Per sumber dana', sum(recap.sources.map(row => row.realized))],
    ['Per pusat riset', sum(recap.centers.map(row => row.realized))],
    ['Per periset', sum(recap.researchers.map(row => row.realized))],
    ['Per jenis belanja', sum(recap.jenis.map(row => row.realized))],
    ['Per proposal', sum(recap.proposals.map(row => row.realized))],
  ]
  return checks.map(([label, total]) => ({ label, total, difference: total - recap.realized }))
}

export function recapYearOptions(state, currentYear = new Date().getFullYear()) {
  const years = new Set([currentYear])
  for (const proposal of state.proposals) {
    const year = Number(proposal.fiscal_year)
    if (Number.isSafeInteger(year) && year >= 2000 && year <= 2100) years.add(year)
  }
  return [...years].sort((a, b) => b - a)
}

export const recapPercent = (amount, ceiling) => ceiling > 0 ? amount / ceiling : 0
