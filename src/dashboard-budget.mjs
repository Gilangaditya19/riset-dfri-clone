import { budgetSummary } from './demo.mjs'
import { isDebit } from './transaction-ledger.mjs'

export function dashboardBudget({ proposals, transactions }) {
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
  return { rows, totals, pendingSubmissions }
}

export function filterBudgetRows(rows, search, proposalId) {
  const query = search.trim().toLocaleLowerCase('id-ID')
  return rows.filter(({ proposal }) =>
    (!proposalId || String(proposal.id) === proposalId) &&
    [proposal.researcher_name, proposal.title].some(text => text.toLocaleLowerCase('id-ID').includes(query))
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
