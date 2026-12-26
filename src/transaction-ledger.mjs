export const transactionKinds = { KREDIT: 'Kredit', DEBET: 'Debet' }
export const procurementMethods = ['E-COM', 'PENYEDIA', 'SWAKELOLA']

export const isDebit = transaction => transaction.transaction_kind === 'DEBET'

export function cashBalance(transactions) {
  return transactions.reduce((balance, transaction) => transaction.status === 'APPROVED'
    ? balance + Number(transaction.amount) * (isDebit(transaction) ? 1 : -1)
    : balance, 0)
}

// A Debet is not limited by any pagu, so a typo such as extra zeros silently inflates Saldo Kas. The form
// and the approval dialog ask for confirmation when a Debet reaches LARGE_DEBIT or exceeds the total pagu.
export const LARGE_DEBIT = 1_000_000_000

export function largeDebit(transaction, proposals = []) {
  if (!isDebit(transaction)) return null
  const amount = Number(transaction.amount) || 0
  const totalPagu = proposals.reduce((total, proposal) => total + (Number(proposal.total_fund) || 0), 0)
  const overPagu = totalPagu > 0 && amount > totalPagu
  return amount >= LARGE_DEBIT || overPagu ? { amount, totalPagu, overPagu } : null
}
