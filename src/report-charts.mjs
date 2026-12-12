import { isDebit } from './transaction-ledger.mjs'

export const chartsReportPath = '/reports/charts'
export const reportYear = 2026
export const statusLabels = {
  APPROVED: 'Disetujui',
  PENDING: 'Menunggu Verifikasi',
  REJECTED: 'Ditolak',
}

const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

export function matchesReportCenter(proposal, centerId) {
  return !centerId || (proposal.centerIds ?? [proposal.pusat_riset_id]).includes(Number(centerId))
}

export function aggregateReport({ proposals, transactions }, { centerId = '', proposalId = '' } = {}) {
  const budgets = proposals
    .filter(p => matchesReportCenter(p, centerId) && (!proposalId || String(p.id) === proposalId))
    .map(p => ({ id: p.id, name: p.researcher_name, title: p.title, ceiling: Number(p.total_fund), realized: 0, pending: 0 }))
  const byProposal = new Map(budgets.map(budget => [budget.id, budget]))
  const statuses = Object.entries(statusLabels).map(([status, label]) => ({ status, label, amount: 0, count: 0 }))
  const byStatus = new Map(statuses.map(entry => [entry.status, entry]))
  const months = monthLabels.map(month => ({ month, realized: 0 }))
  let annualCount = 0

  for (const transaction of transactions) {
    const budget = byProposal.get(transaction.proposal_id)
    const status = byStatus.get(transaction.status)
    if (!status || (!budget && !(transaction.proposal_id === null && isDebit(transaction) && !centerId && !proposalId))) continue

    const amount = Number(transaction.amount)
    status.amount += amount
    status.count++
    if (isDebit(transaction)) continue
    if (transaction.status === 'PENDING') budget.pending += amount
    if (transaction.status === 'APPROVED') {
      budget.realized += amount
      const [year, month] = transaction.transaction_date.split('-').map(Number)
      if (year === reportYear && months[month - 1]) {
        months[month - 1].realized += amount
        annualCount++
      }
    }
  }

  const totals = budgets.reduce((sum, b) => ({
    ceiling: sum.ceiling + b.ceiling,
    realized: sum.realized + b.realized,
    pending: sum.pending + b.pending,
    remaining: sum.remaining + b.ceiling - b.realized,
  }), { ceiling: 0, realized: 0, pending: 0, remaining: 0 })

  return { budgets, totals, statuses, months, annualCount }
}
