import { budgetSummary } from './demo.mjs'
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
