// Timeline shown on RPD and SPPD cards: when the request was submitted and when / by whom it was reviewed,
// instead of the "last updated" time.
export function requestTimeline(request) {
  if (!request) return []
  if (request.status === 'DRAFT') return [{ key: 'draft', label: 'Draf disimpan', at: request.updated_at ?? null }]
  const entries = [{ key: 'submitted', label: 'Diajukan', at: request.submitted_at ?? null }]
  if (request.status === 'APPROVED') entries.push({ key: 'approved', label: 'Disetujui', at: request.reviewed_at ?? null, by: request.reviewer_name || null })
  if (request.status === 'REJECTED') entries.push({ key: 'rejected', label: 'Dikembalikan', at: request.reviewed_at ?? null, by: request.reviewer_name || null })
  return entries
}

const formatter = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta',
})

// "23 Des 2026, 14.05 WIB"; null when the time was not recorded.
export function formatTimelineTime(value) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : formatter.format(date) + ' WIB'
}
