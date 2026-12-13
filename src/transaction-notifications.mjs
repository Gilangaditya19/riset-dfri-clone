const decisionLabels = { APPROVED: 'Pengajuan disetujui', REJECTED: 'Pengajuan ditolak' }

export function selectNotificationSnapshot(current, generation, transactions) {
  return generation > current.generation ? { generation, transactions } : current
}

export function transactionNotifications(transactions, role, userId) {
  if (role === 'ketua') {
    return transactions.filter(row => row.status === 'PENDING').map(row => ({
      id: `${row.id}:PENDING:${row.version}`,
      title: 'Pengajuan menunggu verifikasi',
      description: row.description,
      to: '/verifikasi/' + row.id,
      order: row.id,
    })).sort((a, b) => b.order - a.order)
  }
  if (role !== 'operator') return []
  return transactions.filter(row => row.created_by === userId && Object.hasOwn(decisionLabels, row.status)).map(row => ({
    id: `${row.id}:${row.status}:${row.review?.timestamp ?? row.version}`,
    title: decisionLabels[row.status],
    description: row.description,
    to: (row.proposal_id == null ? '' : '/proposals/' + row.proposal_id) + '/transactions/' + row.id,
    order: Date.parse(row.review?.timestamp ?? row.transaction_date) || 0,
    transactionId: row.id,
  })).sort((a, b) => b.order - a.order || b.transactionId - a.transactionId)
}

export function readNotificationIds(storage, key) {
  try {
    const ids = JSON.parse(storage.getItem(key))
    return new Set(Array.isArray(ids) ? ids : [])
  } catch {
    return new Set()
  }
}

export function markNotificationsRead(read, notices, storage, key) {
  const next = new Set([...read, ...readNotificationIds(storage, key), ...notices.map(notice => notice.id)])
  try { storage.setItem(key, JSON.stringify([...next])) } catch { return next }
  return next
}
