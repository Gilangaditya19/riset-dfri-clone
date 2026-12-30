import { hasFullAccess, isCenterRole, reviewsResearcher } from './demo.mjs'

const decisionLabels = { APPROVED: 'Pengajuan disetujui', REJECTED: 'Pengajuan ditolak' }

const rpdDecisionLabels = { APPROVED: 'Ajuan RPD disetujui', REJECTED: 'Ajuan RPD ditolak' }

export function selectNotificationSnapshot(current, generation, transactions, rpdRequests = current.rpdRequests ?? []) {
  return generation > current.generation ? { generation, transactions, rpdRequests } : current
}

// picState ({ role, picCenterId, researchers }) membatasi antrean PIC dan Kapus pada periset pusat risetnya.
export function transactionNotifications(transactions, role, userId, picState = null) {
  const pic = isCenterRole(role) && picState
  if (!hasFullAccess(role) && !pic) return []
  const notices = transactions.filter(row => row.status === 'PENDING' && row.created_by !== userId
    && (!pic || reviewsResearcher(picState, row.researcher_id))).map(row => ({
    id: `${row.id}:PENDING:${row.version}`,
    title: 'Pengajuan menunggu verifikasi',
    description: row.description,
    to: '/verifikasi/' + row.id,
    order: row.id,
    transactionId: row.id,
  }))
  notices.push(...transactions.filter(row => row.created_by === userId && Object.hasOwn(decisionLabels, row.status)).map(row => ({
    id: `${row.id}:${row.status}:${row.review?.timestamp ?? row.version}`,
    title: decisionLabels[row.status],
    description: row.description,
    to: (row.proposal_id == null ? '' : '/proposals/' + row.proposal_id) + '/transactions/' + row.id,
    order: Date.parse(row.review?.timestamp ?? row.transaction_date) || 0,
    transactionId: row.id,
  })))
  return notices.sort((a, b) => b.order - a.order || b.transactionId - a.transactionId)
}

export function rpdNotifications(requests, role, userId, researcherId) {
  const notices = []
  if (hasFullAccess(role) || isCenterRole(role)) {
    notices.push(...requests.filter(row => row.status === 'PENDING' && row.created_by !== userId).map(row => ({
      id: `rpd:${row.id}:PENDING:${row.version}`,
      title: 'Ajuan RPD menunggu verifikasi',
      description: 'Ajuan RPD untuk proposal #' + row.proposal_id,
      to: '/rpd',
      order: Date.parse(row.updated_at) || row.id,
      transactionId: row.id,
    })))
  }
  if (role === 'researcher') {
    notices.push(...requests.filter(row => row.researcher_id === researcherId && Object.hasOwn(rpdDecisionLabels, row.status)).map(row => ({
      id: `rpd:${row.id}:${row.status}:${row.version}`,
      title: rpdDecisionLabels[row.status],
      description: row.reviewer_note || 'Ajuan RPD untuk proposal #' + row.proposal_id,
      to: '/rpd',
      order: Date.parse(row.updated_at) || row.id,
      transactionId: row.id,
    })))
  }
  return notices.sort((a, b) => b.order - a.order || b.transactionId - a.transactionId)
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
