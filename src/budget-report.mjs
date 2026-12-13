import { createElement } from 'react'

export function BudgetReportResults({ proposals, proposalId, renderProposal }) {
  const matches = proposals.filter(p => !proposalId || String(p.id) === proposalId)
  if (matches.length) return matches.map(renderProposal)
  return createElement('p', { className: 'card report-empty', role: 'status' }, 'Tidak ada proposal untuk ditampilkan.')
}
