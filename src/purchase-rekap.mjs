import { isRpdItemPurchasable } from './rpd.mjs'

export const PURCHASE_STATUSES = {
  BELUM_DIBELI: 'Akan Dibeli',
  SUDAH_DIBELI: 'Sudah Dibeli',
  DIBATALKAN: 'Tidak Jadi Dibeli',
}

// Tab Rekap Pembelian. Dibatalkan Penjual berisi riwayat pembatalan, bukan status barang:
// barangnya sendiri kembali ke Akan Dibeli dengan tanda pernah dibatalkan.
export const PURCHASE_TABS = [
  { key: 'BELUM_DIBELI', label: 'Akan Dibeli' },
  { key: 'SUDAH_DIBELI', label: 'Sudah Dibeli' },
  { key: 'DIBATALKAN_PENJUAL', label: 'Dibatalkan Penjual' },
  { key: 'DIBATALKAN', label: 'Tidak Jadi Dibeli' },
]

// DIBATALKAN_PENJUAL masih dikenali untuk data lama sebelum migrasi 202612300006.
export const isCancelledPurchase = status => ['DIBATALKAN', 'DIBATALKAN_PENJUAL'].includes(status)

export const maxCancellationNoteLength = 500
export function cleanCancellationNote(note) {
  const clean = String(note ?? '').trim()
  if (clean.length > maxCancellationNoteLength) throw new Error('Catatan pembatalan maksimal ' + maxCancellationNoteLength + ' karakter.')
  return clean || null
}

// Riwayat pembatalan penjual untuk barang yang ditampilkan, terbaru lebih dulu.
export function purchaseCancellationRows(cancellations, rows) {
  const rowById = new Map(rows.map(row => [row.id, row]))
  return cancellations
    .filter(cancellation => rowById.has(cancellation.purchase_item_id))
    .map(cancellation => ({ ...cancellation, row: rowById.get(cancellation.purchase_item_id) }))
    .sort((a, b) => String(b.cancelled_at).localeCompare(String(a.cancelled_at)) || b.id - a.id)
}

export function cancellationsByItem(cancellationRows) {
  const byItem = new Map()
  for (const cancellation of cancellationRows) {
    byItem.set(cancellation.purchase_item_id, [...(byItem.get(cancellation.purchase_item_id) ?? []), cancellation])
  }
  return byItem
}

export function purchaseTabCounts(rows, cancellationRows) {
  return {
    BELUM_DIBELI: rows.filter(row => row.status === 'BELUM_DIBELI').length,
    SUDAH_DIBELI: rows.filter(row => row.status === 'SUDAH_DIBELI').length,
    DIBATALKAN_PENJUAL: cancellationRows.length,
    DIBATALKAN: rows.filter(row => isCancelledPurchase(row.status)).length,
  }
}

export const PURCHASE_DOCUMENT_TYPES = {
  INVOICE: 'Invoice',
  TANDA_TERIMA: 'Tanda Terima Barang',
}

export const purchaseDocumentAccept = 'application/pdf,image/jpeg,image/png,image/webp'
export const purchaseDocumentExtensions = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}
export const maxPurchaseDocumentSize = 10 * 1024 * 1024

export function approvedRpdItems(rpdRequests) {
  return rpdRequests
    .filter(request => request.status === 'APPROVED')
    .flatMap(request => request.items.filter(isRpdItemPurchasable).map(item => ({ request, item })))
}

export function purchaseRows(purchases, rpdRequests, researchers, proposals) {
  const requestsById = new Map(rpdRequests.map(request => [request.id, request]))
  const researcherById = new Map(researchers.map(researcher => [researcher.id, researcher]))
  const proposalById = new Map(proposals.map(proposal => [proposal.id, proposal]))
  return purchases.map(purchase => {
    const request = requestsById.get(purchase.rpd_request_id)
    const liveItem = request?.items.find(item => item.item_id === purchase.rpd_item_id)
    const researcher = researcherById.get(purchase.researcher_id)
    const proposal = proposalById.get(purchase.proposal_id)
    return {
      ...purchase,
      request,
      researcher,
      proposal,
      liveItem,
      requestChanged: request?.status !== 'APPROVED' || !liveItem || JSON.stringify({ ...liveItem, image_path: liveItem.image_path ?? null }) !== JSON.stringify({ ...purchase.item_snapshot, image_path: purchase.item_snapshot.image_path ?? null }),
    }
  })
}

export function purchaseSummary(rows) {
  const active = rows.filter(row => !isCancelledPurchase(row.status))
  const purchased = active.filter(row => row.status === 'SUDAH_DIBELI')
  const total = active.reduce((sum, row) => sum + Number(row.item_snapshot.estimated_total ?? 0), 0)
  const purchasedTotal = purchased.reduce((sum, row) => sum + Number(row.item_snapshot.estimated_total ?? 0), 0)
  return {
    count: active.length,
    purchasedCount: purchased.length,
    pendingCount: active.length - purchased.length,
    total,
    purchasedTotal,
    pendingTotal: total - purchasedTotal,
  }
}

export function purchaseItemsForRequest(request, existingPurchases = []) {
  if (request?.status !== 'APPROVED') throw new Error('Hanya ajuan RPD yang disetujui yang dapat masuk rekap pembelian.')
  if (!Array.isArray(request.items) || !request.items.length) throw new Error('Ajuan RPD ini tidak memiliki barang.')
  const existing = new Set(existingPurchases.map(purchase => purchase.rpd_item_id))
  return request.items.filter(item => isRpdItemPurchasable(item) && !existing.has(item.item_id)).map(item => ({
    rpd_request_id: request.id,
    researcher_id: request.researcher_id,
    proposal_id: request.proposal_id,
    rpd_item_id: item.item_id,
    item_snapshot: item,
    status: 'BELUM_DIBELI',
  }))
}

export function missingApprovedPurchaseCount(request, purchases) {
  if (request?.status !== 'APPROVED') return 0
  const existing = new Set(purchases.filter(purchase => purchase.rpd_request_id === request.id).map(purchase => purchase.rpd_item_id))
  return request.items.filter(item => isRpdItemPurchasable(item) && !existing.has(item.item_id)).length
}

export function purchaseReferenceUrl(value) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value.trim())
    return ['http:', 'https:'].includes(url.protocol) && url.hostname ? url.href : null
  } catch {
    return null
  }
}

export function purchaseDocumentName(type, path) {
  const fileName = String(path ?? '').split('/').at(-1) || ''
  return (type === 'INVOICE' ? 'Invoice ' : 'Tanda Terima ') + fileName
}

export function validatePurchaseDocument(file) {
  if (!file) throw new Error('Pilih dokumen terlebih dahulu.')
  if (!Object.hasOwn(purchaseDocumentExtensions, file.type) || file.size > maxPurchaseDocumentSize) {
    throw new Error('Dokumen harus PDF, JPG, PNG, atau WebP dan maksimal 10 MB.')
  }
  return purchaseDocumentExtensions[file.type]
}

// One shopping group per RPD request: approved requests of the researcher, plus any request that already has purchase items.
export function rpdPurchaseGroups(rpdRequests, purchases, researcherId) {
  const id = Number(researcherId)
  return rpdRequests
    .filter(request => request.researcher_id === id
      && (request.status === 'APPROVED' || purchases.some(purchase => purchase.rpd_request_id === request.id)))
    .sort((a, b) => b.id - a.id)
    .map(request => {
      const active = purchases.filter(purchase => purchase.rpd_request_id === request.id && !isCancelledPurchase(purchase.status))
      // Barang yang ditandai tidak dapat dibeli saat verifikasi tidak ikut dibelanjakan.
      const items = Array.isArray(request.items) ? request.items.filter(isRpdItemPurchasable) : []
      return {
        request,
        itemCount: items.length,
        estimatedTotal: items.reduce((sum, item) => sum + Math.round(Number(item.quantity) * Number(item.estimated_unit_price) || 0), 0),
        purchaseCount: active.length,
        purchasedCount: active.filter(purchase => purchase.status === 'SUDAH_DIBELI').length,
        missing: missingApprovedPurchaseCount(request, purchases),
        preview: items.slice(0, 3).map(item => item.item_name).join(', ') + (items.length > 3 ? ', …' : ''),
      }
    })
}
