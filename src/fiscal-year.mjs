export function fiscalYearOptions(existingYears = [], currentYear = new Date().getFullYear(), span = 5) {
  const years = new Set(Array.from({ length: span }, (_, index) => currentYear + index))
  for (const value of existingYears) {
    const year = Number(value)
    if (Number.isSafeInteger(year) && year >= 2000 && year <= 2100) years.add(year)
  }
  return [...years].sort((a, b) => a - b)
}

export function stateForFiscalYear(state, fiscalYear) {
  const year = Number(fiscalYear)
  const proposals = state.proposals.filter(proposal => Number(proposal.fiscal_year) === year)
  const proposalIds = new Set(proposals.map(proposal => proposal.id))
  return {
    ...state,
    proposals,
    researchers: state.researchers.filter(researcher => proposalIds.has(researcher.proposal_id)),
    transactions: state.transactions.filter(transaction => transaction.proposal_id == null
      ? Number(String(transaction.transaction_date).slice(0, 4)) === year
      : proposalIds.has(transaction.proposal_id)),
  }
}
