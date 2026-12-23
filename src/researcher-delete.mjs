// Records that keep a researcher from being deleted (the database restricts these foreign keys).
const sources = [
  ['transactions', 'transaksi'],
  ['rpdRequests', 'ajuan RPD'],
  ['purchaseItems', 'barang di Rekap Pembelian'],
  ['sppdRequests', 'ajuan SPPD'],
]

export function researcherDeleteBlockers(state, researcherId) {
  const id = Number(researcherId)
  const blockers = sources
    .map(([key, label]) => ({ label, count: (state[key] ?? []).filter(row => Number(row.researcher_id) === id).length }))
    .filter(blocker => blocker.count > 0)
  const proposals = (state.proposals ?? []).filter(row => row.researcher_id != null && Number(row.researcher_id) === id).length
  if (proposals) blockers.push({ label: 'proposal yang mencatatnya sebagai periset', count: proposals })
  return blockers
}

const joinList = items => items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' dan ' + items.at(-1)

export function researcherDeleteMessage(name, blockers) {
  const who = name ? 'Periset ' + name : 'Periset ini'
  const reason = blockers.length
    ? ' masih memiliki ' + joinList(blockers.map(({ count, label }) => count + ' ' + label))
    : ' masih dirujuk oleh transaksi, ajuan RPD/SPPD, rekap pembelian, atau proposal'
  return who + ' tidak dapat dihapus karena' + reason + '. Gunakan Edit jika hanya ingin memindahkan proposal atau pusat riset.'
}
