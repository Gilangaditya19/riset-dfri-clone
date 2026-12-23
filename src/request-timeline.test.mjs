import assert from 'node:assert/strict'
import test from 'node:test'
import { formatTimelineTime, requestTimeline } from './request-timeline.mjs'

test('requestTimeline shows submission and review instead of the last update', () => {
  assert.deepEqual(requestTimeline({ status: 'DRAFT', updated_at: '2026-12-23T01:00:00Z' }),
    [{ key: 'draft', label: 'Draf disimpan', at: '2026-12-23T01:00:00Z' }])
  assert.deepEqual(requestTimeline({ status: 'PENDING', submitted_at: '2026-12-23T02:00:00Z', updated_at: '2026-12-23T09:00:00Z' }),
    [{ key: 'submitted', label: 'Diajukan', at: '2026-12-23T02:00:00Z' }])
  assert.deepEqual(requestTimeline({ status: 'APPROVED', submitted_at: '2026-12-23T02:00:00Z', reviewed_at: '2026-12-23T05:30:00Z', reviewer_name: 'Operator Satu' }), [
    { key: 'submitted', label: 'Diajukan', at: '2026-12-23T02:00:00Z' },
    { key: 'approved', label: 'Disetujui', at: '2026-12-23T05:30:00Z', by: 'Operator Satu' },
  ])
  assert.deepEqual(requestTimeline({ status: 'REJECTED', submitted_at: null, reviewed_at: '2026-12-23T05:30:00Z', reviewer_name: '' }), [
    { key: 'submitted', label: 'Diajukan', at: null },
    { key: 'rejected', label: 'Dikembalikan', at: '2026-12-23T05:30:00Z', by: null },
  ])
  assert.deepEqual(requestTimeline(null), [])
})

test('formatTimelineTime shows the date and time in WIB', () => {
  assert.equal(formatTimelineTime('2026-12-23T07:05:00Z'), new Intl.DateTimeFormat('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta',
  }).format(new Date('2026-12-23T07:05:00Z')) + ' WIB')
  assert.match(formatTimelineTime('2026-12-23T07:05:00Z'), /23 Des 2026.*14[.:]05 WIB$/)
  assert.equal(formatTimelineTime(null), null)
  assert.equal(formatTimelineTime('bukan tanggal'), null)
})
