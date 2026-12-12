export const transactionKinds = { KREDIT: 'Kredit', DEBET: 'Debet' }
export const procurementMethods = ['E-COM', 'PENYEDIA', 'SWAKELOLA']

export const isDebit = transaction => transaction.transaction_kind === 'DEBET'

export function cashBalance(transactions) {
  return transactions.reduce((balance, transaction) => transaction.status === 'APPROVED'
    ? balance + Number(transaction.amount) * (isDebit(transaction) ? 1 : -1)
    : balance, 0)
}
