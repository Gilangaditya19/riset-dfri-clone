import { budgetSummary } from './demo.mjs'

export function dashboardBudget({ proposals, transactions }) {
  const totals = { ceiling: 0, realized: 0, remaining: 0, pending: 0 }
  const rows = proposals.map(proposal => {
    const budget = budgetSummary(proposal, transactions)
    for (const key of Object.keys(totals)) totals[key] += budget[key]
    return { proposal, ...budget }
  })
  return { rows, totals, pendingCount: transactions.filter(({ status }) => status === 'PENDING').length }
}

export function filterBudgetRows(rows, search, proposalId) {
  const query = search.trim().toLocaleLowerCase('id-ID')
  return rows.filter(({ proposal }) =>
    (!proposalId || String(proposal.id) === proposalId) &&
    [proposal.researcher_name, proposal.title].some(text => text.toLocaleLowerCase('id-ID').includes(query))
  )
}

const percentFormat = new Intl.NumberFormat('id-ID', { style: 'percent', maximumFractionDigits: 1 })

export function budgetPercent(amount, ceiling) {
  return percentFormat.format(ceiling > 0 ? amount / ceiling : 0)
}
