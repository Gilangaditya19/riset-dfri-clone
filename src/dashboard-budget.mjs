import { budgetSummary, proposalBudgetItems } from './demo.mjs'
import { researcherBudget, researcherNamesById } from './dfri-data.mjs'
import { isDebit } from './transaction-ledger.mjs'

export function dashboardBudget({ proposals, researchers, transactions }) {
  const totals = { ceiling: 0, realized: 0, remaining: 0, pending: 0 }
  const rows = proposals.map(proposal => {
    const budget = budgetSummary(proposal, transactions)
    for (const key of Object.keys(totals)) totals[key] += budget[key]
    return { proposal, ...budget }
  })
  const pendingSubmissions = { count: 0, credit: 0, debit: 0 }
  for (const transaction of transactions) {
    if (transaction.status !== 'PENDING') continue
    pendingSubmissions.count++
    pendingSubmissions[isDebit(transaction) ? 'debit' : 'credit'] += Number(transaction.amount)
  }
  return { rows, totals, pendingSubmissions, researcherCount: researchers.length }
}

export function stateForOrganization(state, organizationId) {
  if (!organizationId) return state
  const proposals = state.proposals.filter(proposal => String(proposal.organization_id) === String(organizationId))
  const proposalIds = new Set(proposals.map(proposal => proposal.id))
  return {
    ...state,
    proposals,
    researchers: state.researchers.filter(researcher => proposalIds.has(researcher.proposal_id)),
    transactions: state.transactions.filter(transaction => transaction.proposal_id == null || proposalIds.has(transaction.proposal_id)),
  }
}

// General cash has no funding classification and must not be attributed to either source.
export function stateForResearchBudget(state, source) {
  const proposals = state.proposals.filter(proposal => (proposal.funding_source ?? 'BKU') === source)
  const proposalIds = new Set(proposals.map(proposal => proposal.id))
  return {
    ...state,
    proposals,
    researchers: state.researchers.filter(researcher => proposalIds.has(researcher.proposal_id)),
    transactions: state.transactions.filter(transaction => proposalIds.has(transaction.proposal_id)),
  }
}

const trendMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

export function budgetTrendData({ proposals, transactions }, fiscalYear, period = 'monthly') {
  const proposalIds = new Set(proposals.map(proposal => proposal.id))
  const ceiling = proposals.reduce((total, proposal) => total + Number(proposal.total_fund), 0)
  const realizedByMonth = Array(12).fill(0)

  for (const transaction of transactions) {
    if (transaction.status !== 'APPROVED' || isDebit(transaction) || !proposalIds.has(transaction.proposal_id)) continue
    const [year, month] = String(transaction.transaction_date).slice(0, 7).split('-').map(Number)
    if (year === Number(fiscalYear) && month >= 1 && month <= 12) realizedByMonth[month - 1] += Number(transaction.amount)
  }

  const periods = period === 'quarterly'
    ? Array.from({ length: 4 }, (_, index) => ({ label: 'Triwulan ' + (index + 1), from: index * 3, to: index * 3 + 3 }))
    : period === 'semester'
      ? [{ label: 'Semester 1', from: 0, to: 6 }, { label: 'Semester 2', from: 6, to: 12 }]
      : period === 'annual'
        ? [{ label: 'TA ' + fiscalYear, from: 0, to: 12 }]
        : trendMonths.map((label, index) => ({ label, from: index, to: index + 1 }))

  let cumulativeRealized = 0
  const points = periods.map(({ label, from, to }) => {
    for (let month = from; month < to; month++) cumulativeRealized += realizedByMonth[month]
    return { label, realized: cumulativeRealized, remaining: ceiling - cumulativeRealized }
  })

  return { ceiling, points }
}

export function researcherBudgetRows({ proposals, researchers, transactions }) {
  const proposalsById = new Map(proposals.map(proposal => [proposal.id, proposal]))
  const researcherNames = researcherNamesById(researchers)
  return researchers.flatMap(researcher => {
    const proposal = proposalsById.get(researcher.proposal_id)
    if (!proposal) return []
    const ceiling = Number(researcher.pagu)
    const { pending, remaining } = researcherBudget(researcher, transactions)
    return [{ researcher, researcherLabel: researcherNames.get(researcher.id), proposal, ceiling, realized: ceiling - remaining, pending, remaining }]
  })
}

function researcherCenterKey(researcher, centers) {
  const id = researcher.pusat_riset_id
  return id == null || !centers.has(String(id)) ? 'unknown' : String(id)
}

// A center or researcher scope measures ceilings by researcher allocations, not by each proposal's full pagu,
// and keeps only transactions charged to the researchers in scope.
export function stateForResearchScope(state, centerKey, researcherId) {
  if (!centerKey) return state
  const centers = new Map(state.centers.map(center => [String(center.id), center.name]))
  const proposalIds = new Set(state.proposals.map(proposal => proposal.id))
  const researchers = state.researchers.filter(researcher => proposalIds.has(researcher.proposal_id)
    && researcherCenterKey(researcher, centers) === centerKey
    && (!researcherId || String(researcher.id) === String(researcherId)))
  const researcherIds = new Set(researchers.map(researcher => researcher.id))
  const allocated = new Map()
  for (const researcher of researchers) allocated.set(researcher.proposal_id, (allocated.get(researcher.proposal_id) ?? 0) + Number(researcher.pagu))
  const scopedProposals = state.proposals.filter(proposal => allocated.has(proposal.id))
  // Full-proposal figures: every verified transaction of these proposals, not only the scoped researchers'.
  const proposalBudget = { ceiling: 0, realized: 0, pending: 0, remaining: 0 }
  for (const proposal of scopedProposals) {
    const budget = budgetSummary(proposal, state.transactions)
    for (const key of Object.keys(proposalBudget)) proposalBudget[key] += budget[key]
  }
  return {
    ...state,
    proposalBudget,
    proposals: scopedProposals
      .map(proposal => ({ ...proposal, total_fund: String(allocated.get(proposal.id)), proposal_total_fund: proposal.total_fund })),
    researchers,
    transactions: state.transactions.filter(transaction => researcherIds.has(transaction.researcher_id)),
  }
}

// Dashboard akun periset: hanya data periset yang ditautkan ke akun ini. Pagu proposal diganti pagu periset,
// dan hanya transaksi atas nama periset ini yang dihitung (bukan transaksi proposal tanpa periset atau draf).
export function stateForOwnResearch(state, userId) {
  const researchers = userId ? state.researchers.filter(researcher => researcher.profile_id === userId) : []
  const researcherIds = new Set(researchers.map(researcher => researcher.id))
  const allocated = new Map()
  for (const researcher of researchers) allocated.set(researcher.proposal_id, (allocated.get(researcher.proposal_id) ?? 0) + Number(researcher.pagu || 0))
  return {
    ...state,
    proposals: state.proposals.filter(proposal => allocated.has(proposal.id))
      .map(proposal => ({ ...proposal, total_fund: String(allocated.get(proposal.id)) })),
    researchers,
    transactions: state.transactions.filter(transaction => researcherIds.has(transaction.researcher_id) && transaction.status !== 'DRAFT'),
  }
}

// RAB items stay at proposal level; usage counts only the transactions in the given state (e.g. a center scope).
export function proposalBudgetBreakdown({ proposals, transactions }) {
  return proposals.map(proposal => {
    const rows = transactions.filter(transaction => transaction.proposal_id === proposal.id && !isDebit(transaction))
    const usage = itemId => {
      const itemRows = rows.filter(transaction => (transaction.budget_item_id ?? null) === itemId)
      const sum = status => itemRows.filter(transaction => transaction.status === status).reduce((total, transaction) => total + Number(transaction.amount), 0)
      return { realized: sum('APPROVED'), pending: sum('PENDING') }
    }
    const items = proposalBudgetItems(proposal).map(item => ({ id: item.id, name: item.name, amount: Number(item.amount), ...usage(item.id) }))
    const unassigned = usage(null)
    return {
      proposal,
      proposalCeiling: Number(proposal.proposal_total_fund ?? proposal.total_fund),
      researcherFunds: Number(proposal.total_fund),
      items,
      unassigned: unassigned.realized || unassigned.pending ? unassigned : null,
    }
  })
}

// Centers with at least one linked proposal; a proposal shared by several centers counts toward each of them.
export function fundedCenters(proposals, centers) {
  return centers.flatMap(center => {
    const funded = proposals.filter(proposal => (proposal.centerIds ?? []).includes(center.id))
    return funded.length ? [{ id: center.id, name: center.name, proposalCount: funded.length, totalFund: funded.reduce((sum, proposal) => sum + Number(proposal.total_fund), 0) }] : []
  })
}

export function researchCenterBudgets(state) {
  const centers = new Map(state.centers.map(center => [String(center.id), center.name]))
  const groups = new Map()
  for (const row of researcherBudgetRows(state)) {
    const key = researcherCenterKey(row.researcher, centers)
    if (!groups.has(key)) groups.set(key, { key, name: key === 'unknown' ? 'Pusat riset tidak diketahui' : centers.get(key), rows: [], ceiling: 0, realized: 0, pending: 0, remaining: 0 })
    const group = groups.get(key)
    group.rows.push(row)
    for (const field of ['ceiling', 'realized', 'pending', 'remaining']) group[field] += row[field]
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'id'))
}

export function filterBudgetRows(rows, search, proposalId) {
  const query = search.trim().toLocaleLowerCase('id-ID')
  return rows.filter(({ researcherLabel, proposal }) =>
    (!proposalId || String(proposal.id) === proposalId) &&
    [researcherLabel, proposal.title].some(text => text.toLocaleLowerCase('id-ID').includes(query))
  )
}

export function budgetProposalOptions(rows) {
  const counts = new Map()
  const options = rows.map(({ proposal: { id, title, researcher_name, contract_number } }) => {
    const label = [title, researcher_name, contract_number].filter(Boolean).join(' · ')
    counts.set(label, (counts.get(label) ?? 0) + 1)
    return { id, label }
  })
  return options.map(({ id, label }) => ({ id, label: counts.get(label) > 1 ? label + ' (#' + id + ')' : label }))
}

const percentFormat = new Intl.NumberFormat('id-ID', { style: 'percent', maximumFractionDigits: 1 })

export function budgetPercent(amount, ceiling) {
  return percentFormat.format(ceiling > 0 ? amount / ceiling : 0)
}
