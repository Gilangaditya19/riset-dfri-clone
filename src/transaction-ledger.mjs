export const transactionKinds = { KREDIT: 'Kredit', DEBET: 'Debet' }
export const procurementMethods = ['E-COM', 'PENYEDIA', 'SWAKELOLA']

export const isDebit = transaction => transaction.transaction_kind === 'DEBET'

export function cashBalance(transactions) {
  return transactions.reduce((balance, transaction) => transaction.status === 'APPROVED'
    ? balance + Number(transaction.amount) * (isDebit(transaction) ? 1 : -1)
    : balance, 0)
}

// Saldo Kas sampai akhir tahun anggaran: semua transaksi disetujui (Kas Umum dan semua sumber dana) yang
// bertanggal pada atau sebelum tahun itu. Sama dengan Saldo Kas Akhir di Rekap Realisasi.
export function cashBalanceThrough(transactions, fiscalYear) {
  const year = Number(fiscalYear)
  return cashBalance(transactions.filter(transaction => Number(String(transaction.transaction_date ?? '').slice(0, 4)) <= year))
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
