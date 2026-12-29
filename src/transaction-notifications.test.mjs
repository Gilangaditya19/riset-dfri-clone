import assert from 'node:assert/strict'
import test from 'node:test'
import { canAccessRoute } from './demo.mjs'
import { markNotificationsRead, readNotificationIds, rpdNotifications, selectNotificationSnapshot, transactionNotifications } from './transaction-notifications.mjs'

const pending = { id: 3, version: 1, status: 'PENDING', proposal_id: 1, created_by: 'operator', description: 'Pengajuan' }
const approved = { ...pending, id: 1, status: 'APPROVED', review: { timestamp: '2026-12-12T01:00:00Z' } }
const rejected = { ...pending, id: 2, status: 'REJECTED', proposal_id: null, review: { timestamp: '2026-12-12T02:00:00Z' } }

test('Ketua Divisi receives pending submissions with links to their verification screens', () => {
  const [notice] = transactionNotifications([approved, rejected, pending], 'ketua', 'ketua')
  assert.equal(notice.title, 'Pengajuan menunggu verifikasi')
  assert.equal(notice.to, '/verifikasi/3')
  assert.equal(canAccessRoute('ketua', notice.to), true)
  assert.deepEqual(transactionNotifications([approved, rejected], 'ketua', 'ketua'), [])
})

test('Tim Keuangan and administrators receive pending submissions they can review', () => {
  for (const role of ['finance', 'admin']) {
    const [notice] = transactionNotifications([pending], role, role)
    assert.equal(notice.to, '/verifikasi/3')
    assert.equal(canAccessRoute(role, notice.to), true)
  }
})

test('PIC receives pending submissions of the researchers in its center only', () => {
  const picState = { role: 'pic', picCenterId: 7, researchers: [{ id: 1, pusat_riset_id: 7 }, { id: 2, pusat_riset_id: 8 }] }
  const own = { ...pending, researcher_id: 1 }
  const other = { ...pending, id: 4, researcher_id: 2 }
  assert.deepEqual(transactionNotifications([own, other], 'pic', 'pic', picState).map(notice => notice.to), ['/verifikasi/3'])
  assert.equal(canAccessRoute('pic', '/verifikasi/3'), true)
  assert.deepEqual(transactionNotifications([own], 'pic', 'pic'), [])
})

test('reviewers do not get a review notice for their own submissions but still see their decisions', () => {
  const ownPending = { ...pending, created_by: 'finance' }
  const ownDecision = { ...approved, created_by: 'finance' }
  const notices = transactionNotifications([ownPending, ownDecision], 'finance', 'finance')
  assert.deepEqual(notices.map(({ title, to }) => [title, to]), [
    ['Pengajuan disetujui', '/proposals/1/transactions/1'],
  ])
})

test('a delayed dashboard snapshot does not remove a newer unread Realtime submission', async () => {
  let snapshot = { generation: 0, transactions: [] }
  let releaseDashboard
  const dashboard = new Promise(resolve => { releaseDashboard = resolve }).then(rows => {
    snapshot = selectNotificationSnapshot(snapshot, 1, rows)
  })
  const unreadIds = () => transactionNotifications(snapshot.transactions, 'ketua', 'ketua')
    .filter(notice => notice.id !== '3:PENDING:1').map(notice => notice.id)

  const newSubmission = { ...pending, id: 4 }
  snapshot = selectNotificationSnapshot(snapshot, 2, [pending, newSubmission])
  assert.deepEqual(unreadIds(), ['4:PENDING:1'])

  releaseDashboard([pending])
  await dashboard
  assert.deepEqual(unreadIds(), ['4:PENDING:1'])

  snapshot = selectNotificationSnapshot(snapshot, 3, [pending])
  assert.deepEqual(unreadIds(), [])
})

test('Operator receives only their decisions, newest first, with proposal and cash detail links', () => {
  const anotherOperatorsDecision = { ...approved, id: 4, created_by: 'other' }
  const draft = { ...pending, id: 5, status: 'DRAFT' }
  const notices = transactionNotifications([approved, pending, rejected, anotherOperatorsDecision, draft], 'operator', 'operator')
  assert.deepEqual(notices.map(({ title, to }) => [title, to]), [
    ['Pengajuan ditolak', '/transactions/2'],
    ['Pengajuan disetujui', '/proposals/1/transactions/1'],
  ])
  assert.ok(notices.every(notice => canAccessRoute('operator', notice.to)))
  assert.deepEqual(transactionNotifications([pending, draft], 'operator', 'operator'), [])
})

test('read state persists by account and a resubmission can be unread again', () => {
  const notices = transactionNotifications([pending], 'ketua', 'ketua')
  const data = new Map()
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
  const initial = readNotificationIds(storage, 'ketua')
  const read = markNotificationsRead(initial, notices, storage, 'ketua')
  assert.equal(initial.size, 0)
  assert.equal(readNotificationIds(storage, 'ketua').has(notices[0].id), true)
  assert.equal(readNotificationIds(storage, 'other').size, 0)
  const [resubmitted] = transactionNotifications([{ ...pending, version: 3 }], 'ketua', 'ketua')
  assert.equal(read.has(resubmitted.id), false)
  data.set('ketua', '{')
  assert.equal(readNotificationIds(storage, 'ketua').size, 0)
})

test('marking a notice read from a stale tab preserves IDs saved by another tab', () => {
  const data = new Map()
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
  const firstTab = readNotificationIds(storage, 'ketua')
  const secondTab = readNotificationIds(storage, 'ketua')
  markNotificationsRead(firstTab, [{ id: 'first' }], storage, 'ketua')
  const result = markNotificationsRead(secondTab, [{ id: 'second' }], storage, 'ketua')
  assert.deepEqual(result, new Set(['first', 'second']))
  assert.deepEqual(readNotificationIds(storage, 'ketua'), result)
})

test('operators and administrators receive pending RPD requests; researchers receive decisions', () => {
  const pendingRpd = { id: 8, researcher_id: 2, proposal_id: 3, status: 'PENDING', created_by: 'researcher', version: 2, updated_at: '2026-12-17T10:00:00Z' }
  const approvedRpd = { ...pendingRpd, status: 'APPROVED', reviewer_note: null, version: 3 }
  const rejectedRpd = { ...pendingRpd, id: 9, status: 'REJECTED', reviewer_note: 'Lengkapi spesifikasi', version: 4 }
  for (const role of ['operator', 'admin', 'pic']) {
    const [notice] = rpdNotifications([pendingRpd], role, role)
    assert.equal(notice.title, 'Ajuan RPD menunggu verifikasi')
    assert.equal(notice.to, '/rpd')
  }
  assert.deepEqual(rpdNotifications([pendingRpd], 'operator', 'researcher'), [])
  const staffAuthoredApproved = { ...approvedRpd, created_by: 'operator' }
  assert.deepEqual(rpdNotifications([pendingRpd, staffAuthoredApproved, rejectedRpd], 'researcher', 'researcher', 2).map(({ title, description }) =>
    [title, description]), [
    ['Ajuan RPD ditolak', 'Lengkapi spesifikasi'],
    ['Ajuan RPD disetujui', 'Ajuan RPD untuk proposal #3'],
  ])
  assert.deepEqual(rpdNotifications([staffAuthoredApproved], 'researcher', 'researcher', 99), [])
})
