import { rpdItemsTotal } from './rpd.mjs'

export const SIGNATURE_FILTERS = { '': 'Semua', signed: 'Sudah TTD', unsigned: 'Belum TTD' }
export const DOCUMENT_FILTERS = { '': 'Semua', uploaded: 'Sudah diunggah', missing: 'Belum diunggah' }

const emptyStatus = { head_signed: false, head_signed_at: null, leader_signed: false, leader_signed_at: null, version: null }

// Approved RPD requests, each with its signature status (Kepala Pusat Riset and Ketua Tim Periset).
export function rpdSignatureRows({ rpdRequests, signatureStatuses = [], signedDocuments = [], researchers, proposals, centers }) {
  const statuses = new Map(signatureStatuses.map(row => [Number(row.rpd_request_id), row]))
  const documents = new Map()
  for (const document of [...signedDocuments].sort((a, b) => Number(b.id) - Number(a.id))) {
    const id = Number(document.rpd_request_id)
    if (!documents.has(id)) documents.set(id, [])
    documents.get(id).push(document)
  }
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
      const requestDocuments = (documents.get(request.id) ?? []).map(document => ({
        ...document, outdated: isOutdatedDocument(document, request),
      }))
      return {
        request, researcher, proposal, center,
        itemCount: items.length,
        estimatedTotal: rpdItemsTotal(items),
        headSigned, headSignedAt: status.head_signed_at ?? null,
        leaderSigned, leaderSignedAt: status.leader_signed_at ?? null,
        version: status.version ?? null,
        documents: requestDocuments,
        hasCurrentDocument: requestDocuments.some(document => !document.outdated),
        complete: headSigned && leaderSigned,
        progress: rpdSignatureProgress(headSigned, leaderSigned),
      }
    })
}

// A document uploaded before the request's latest approval belongs to an earlier version of the RPD.
export function isOutdatedDocument(document, request) {
  const uploaded = Date.parse(document.created_at)
  const approved = Date.parse(request.reviewed_at)
  return Number.isFinite(uploaded) && Number.isFinite(approved) && uploaded < approved
}

export function rpdSignatureProgress(headSigned, leaderSigned) {
  if (headSigned && leaderSigned) return 'Lengkap'
  if (headSigned) return 'Menunggu TTD Ketua Tim'
  if (leaderSigned) return 'Menunggu TTD Kepala Pusat'
  return 'Belum ditandatangani'
}

const matchesSignature = (filter, signed) => !filter || (filter === 'signed' ? signed : !signed)

export function filterRpdSignatureRows(rows, { head = '', leader = '', document = '', centerId = '', query = '' } = {}) {
  const needle = query.trim().toLocaleLowerCase('id-ID')
  return rows.filter(row => {
    if (!matchesSignature(head, row.headSigned) || !matchesSignature(leader, row.leaderSigned)) return false
    if (document && (document === 'uploaded') !== Boolean(row.hasCurrentDocument)) return false
    if (centerId && String(row.center?.id ?? 'unknown') !== String(centerId)) return false
    if (!needle) return true
    const searchable = ['RPD #' + row.request.id, row.researcher?.name, row.proposal?.title, row.proposal?.contract_number,
      row.center?.name, row.center?.head_name, ...(row.request.items ?? []).map(item => item.item_name),
      ...(row.documents ?? []).map(document => document.original_name)].filter(Boolean).join(' ')
    return searchable.toLocaleLowerCase('id-ID').includes(needle)
  })
}

export function rpdSignatureSummary(rows) {
  return {
    total: rows.length,
    headSigned: rows.filter(row => row.headSigned).length,
    leaderSigned: rows.filter(row => row.leaderSigned).length,
    complete: rows.filter(row => row.complete).length,
    withDocument: rows.filter(row => row.hasCurrentDocument).length,
  }
}
