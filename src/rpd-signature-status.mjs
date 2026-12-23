import { rpdItemsTotal } from './rpd.mjs'

export const SIGNATURE_FILTERS = { '': 'Semua', signed: 'Sudah TTD', unsigned: 'Belum TTD' }

const emptyStatus = { head_signed: false, head_signed_at: null, leader_signed: false, leader_signed_at: null, version: null }

// Approved RPD requests, each with its signature status (Kepala Pusat Riset and Ketua Tim Periset).
export function rpdSignatureRows({ rpdRequests, signatureStatuses = [], researchers, proposals, centers }) {
  const statuses = new Map(signatureStatuses.map(row => [Number(row.rpd_request_id), row]))
  return rpdRequests
    .filter(request => request.status === 'APPROVED')
    .sort((a, b) => b.id - a.id)
    .map(request => {
      const researcher = researchers.find(row => row.id === request.researcher_id)
      const proposal = proposals.find(row => row.id === request.proposal_id)
      const center = centers.find(row => row.id === researcher?.pusat_riset_id)
      const items = Array.isArray(request.items) ? request.items : []
      const status = statuses.get(request.id) ?? emptyStatus
      const headSigned = Boolean(status.head_signed)
      const leaderSigned = Boolean(status.leader_signed)
      return {
        request, researcher, proposal, center,
        itemCount: items.length,
        estimatedTotal: rpdItemsTotal(items),
        headSigned, headSignedAt: status.head_signed_at ?? null,
        leaderSigned, leaderSignedAt: status.leader_signed_at ?? null,
        version: status.version ?? null,
        complete: headSigned && leaderSigned,
        progress: rpdSignatureProgress(headSigned, leaderSigned),
      }
    })
}

export function rpdSignatureProgress(headSigned, leaderSigned) {
  if (headSigned && leaderSigned) return 'Lengkap'
  if (headSigned) return 'Menunggu TTD Ketua Tim'
  if (leaderSigned) return 'Menunggu TTD Kepala Pusat'
  return 'Belum ditandatangani'
}

const matchesSignature = (filter, signed) => !filter || (filter === 'signed' ? signed : !signed)

export function filterRpdSignatureRows(rows, { head = '', leader = '', centerId = '', query = '' } = {}) {
  const needle = query.trim().toLocaleLowerCase('id-ID')
  return rows.filter(row => {
    if (!matchesSignature(head, row.headSigned) || !matchesSignature(leader, row.leaderSigned)) return false
    if (centerId && String(row.center?.id ?? 'unknown') !== String(centerId)) return false
    if (!needle) return true
    const searchable = ['RPD #' + row.request.id, row.researcher?.name, row.proposal?.title, row.proposal?.contract_number,
      row.center?.name, row.center?.head_name, ...(row.request.items ?? []).map(item => item.item_name)].filter(Boolean).join(' ')
    return searchable.toLocaleLowerCase('id-ID').includes(needle)
  })
}

export function rpdSignatureSummary(rows) {
  return {
    total: rows.length,
    headSigned: rows.filter(row => row.headSigned).length,
    leaderSigned: rows.filter(row => row.leaderSigned).length,
    complete: rows.filter(row => row.complete).length,
  }
}
