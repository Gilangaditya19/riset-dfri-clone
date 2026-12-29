import { isAllJenis } from './rab-items.mjs'
import { sppdCosts } from './sppd.mjs'

// Supporting documents of an SPPD realization. Only the kwitansi is required before submitting.
export const SPPD_DOCUMENT_TYPES = {
  SURAT_TUGAS: { label: 'Surat Tugas / SPPD bertanda tangan', required: false },
  TIKET: { label: 'Tiket / Boarding Pass', required: false },
  INVOICE: { label: 'Invoice / Bill Penginapan', required: false },
  KWITANSI: { label: 'Kwitansi', required: true },
  LAPORAN: { label: 'Laporan Perjalanan', required: false },
  LAINNYA: { label: 'Dokumen Lainnya', required: false },
}

export const SPPD_REALIZATION_STATUSES = {
  NONE: 'Belum diisi',
  DRAFT: 'Draf realisasi',
  PENDING: 'Menunggu verifikasi',
  APPROVED: 'Disetujui · tercatat realisasi',
  REJECTED: 'Ditolak · perlu perbaikan',
}

export const SPPD_REALIZATION_FILTERS = {
  '': 'Semua status',
  NONE: 'Belum diisi',
  DRAFT: 'Draf realisasi',
  PENDING: 'Menunggu verifikasi',
  APPROVED: 'Disetujui',
  REJECTED: 'Ditolak',
}

export const SPPD_COST_FIELDS = [
  ['daily_allowance', 'Uang harian'],
  ['transport_cost', 'Transport'],
  ['lodging_cost', 'Penginapan'],
  ['other_cost', 'Biaya lainnya'],
]

const MAX_AMOUNT = 999999999999999
const text = value => String(value ?? '').trim()
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z'))

// Today's date in Jakarta as YYYY-MM-DD, the same day the database uses to check submissions.
export function jakartaToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export const tripStarted = (request, today) => Boolean(request?.departure_date) && request.departure_date <= today

export const realizationStatus = realization => realization?.status ?? 'NONE'

// A realization that is waiting for verification or approved can no longer be changed.
export const isRealizationLocked = realization => ['PENDING', 'APPROVED'].includes(realization?.status)

function amountDigits(value, label) {
  const raw = String(value ?? '').replace(/[.\s]/g, '')
  if (raw === '') return '0'
  if (!/^\d{1,15}$/.test(raw) || Number(raw) > MAX_AMOUNT) throw new Error(label + ' harus berupa rupiah bulat 0 atau lebih.')
  return String(Number(raw))
}

const safeAmount = value => {
  const number = Number(String(value ?? '').replace(/[.\s]/g, ''))
  return Number.isSafeInteger(number) && number >= 0 ? number : 0
}

export const realizationTotal = values => SPPD_COST_FIELDS.reduce((sum, [key]) => sum + safeAmount(values?.[key]), 0)

// RAB line most likely meant for travel, so the form starts with a sensible choice.
export function suggestedBudgetItem(proposal) {
  const items = proposal?.budget_items ?? []
  return items.find(item => /perjalanan|sppd|dinas|travel/i.test(item.name)) ?? items.find(item => isAllJenis(item.name)) ?? (items.length === 1 ? items[0] : null)
}

export function realizationForm(realization, request, proposal, today) {
  if (realization) {
    return {
      daily_allowance: String(realization.daily_allowance ?? ''), transport_cost: String(realization.transport_cost ?? ''),
      lodging_cost: String(realization.lodging_cost ?? ''), other_cost: realization.other_cost ? String(realization.other_cost) : '',
      other_description: realization.other_description ?? '', budget_item_id: realization.budget_item_id == null ? '' : String(realization.budget_item_id),
      realization_date: realization.realization_date ?? '', note: realization.note ?? '',
    }
  }
  const suggested = suggestedBudgetItem(proposal)
  const returnDate = request?.return_date ?? ''
  return {
    daily_allowance: '', transport_cost: '', lodging_cost: '', other_cost: '', other_description: '',
    budget_item_id: suggested ? String(suggested.id) : '',
    realization_date: returnDate && today && returnDate > today ? today : returnDate,
    note: '',
  }
}

// Fills the cost fields with the approved estimate, for trips that cost exactly what was planned.
export function estimateAsRealization(request, form) {
  const costs = sppdCosts(request)
  return { ...form, daily_allowance: String(costs.daily), transport_cost: String(costs.transport), lodging_cost: String(costs.lodging) }
}

// Validates the form and returns the payload for save_sppd_realization.
export function normalizeRealizationInput(values) {
  const payload = {}
  for (const [key, label] of SPPD_COST_FIELDS) payload[key] = amountDigits(values?.[key], label)
  const other_description = text(values?.other_description)
  if (Number(payload.other_cost) > 0 && !other_description) throw new Error('Isi keterangan untuk biaya lainnya.')
  if (other_description.length > 300) throw new Error('Keterangan biaya lainnya maksimal 300 karakter.')
  const note = text(values?.note)
  if (note.length > 2000) throw new Error('Catatan realisasi maksimal 2000 karakter.')
  const budget_item_id = text(values?.budget_item_id)
  if (budget_item_id && !/^\d{1,18}$/.test(budget_item_id)) throw new Error('Pilih pos anggaran yang valid.')
  const realization_date = text(values?.realization_date)
  if (realization_date && !isDate(realization_date)) throw new Error('Tanggal realisasi tidak valid.')
  return { ...payload, other_description, note, budget_item_id, realization_date }
}

// What still blocks submitting the realization. Mirrors the checks in save_sppd_realization.
export function submitBlockers({ request, values, documents, today }) {
  const blockers = []
  if (request?.status !== 'APPROVED') blockers.push('SPPD belum disetujui.')
  if (!tripStarted(request, today)) blockers.push('Perjalanan belum dimulai.')
  if (realizationTotal(values) <= 0) blockers.push('Isi nominal realisasi.')
  if (!text(values?.budget_item_id)) blockers.push('Pilih pos anggaran (RAB).')
  const date = text(values?.realization_date)
  if (!date) blockers.push('Isi tanggal realisasi.')
  else if (today && date > today) blockers.push('Tanggal realisasi tidak boleh melewati hari ini.')
  for (const [type, { label, required }] of Object.entries(SPPD_DOCUMENT_TYPES)) {
    if (required && !documents.some(document => document.document_type === type)) blockers.push('Unggah ' + label.toLowerCase() + '.')
  }
  return blockers
}

export function documentChecklist(documents) {
  return Object.entries(SPPD_DOCUMENT_TYPES).map(([type, { label, required }]) => ({
    type, label, required, count: documents.filter(document => document.document_type === type).length,
  }))
}

// One row per approved SPPD (plus any SPPD that already has a realization), newest first; all researchers when researcherId is empty.
export function sppdRekapGroups(sppdRequests, realizations, documents, researcherId) {
  const id = researcherId === '' || researcherId == null ? null : Number(researcherId)
  const realizationByRequest = new Map(realizations.map(row => [row.sppd_request_id, row]))
  return sppdRequests
    .filter(request => (id === null || request.researcher_id === id) && (request.status === 'APPROVED' || realizationByRequest.has(request.id)))
    .sort((a, b) => b.id - a.id)
    .map(request => {
      const realization = realizationByRequest.get(request.id) ?? null
      return {
        request,
        realization,
        status: realizationStatus(realization),
        estimate: sppdCosts(request).total,
        documentCount: documents.filter(document => document.sppd_request_id === request.id).length,
      }
    })
}

export function sppdRekapSummary(groups) {
  const count = status => groups.filter(group => group.status === status).length
  const sum = status => groups.filter(group => group.status === status).reduce((total, group) => total + Number(group.realization.total ?? 0), 0)
  return {
    count: groups.length,
    none: count('NONE') + count('DRAFT'),
    pending: count('PENDING'),
    pendingTotal: sum('PENDING'),
    approved: count('APPROVED'),
    approvedTotal: sum('APPROVED'),
    rejected: count('REJECTED'),
  }
}

export function filterSppdRekapGroups(groups, { status = '', query = '' } = {}) {
  const needle = text(query).toLocaleLowerCase('id-ID')
  return groups.filter(group => {
    if (status && group.status !== status) return false
    if (!needle) return true
    const searchable = ['SPPD #' + group.request.id, group.request.destination, group.request.purpose,
      ...group.request.travelers.map(row => row.name)].filter(Boolean).join(' ')
    return searchable.toLocaleLowerCase('id-ID').includes(needle)
  })
}

// Signed difference: positive means the trip cost more than estimated.
export function realizationDifference(request, realization) {
  return Number(realization?.total ?? 0) - sppdCosts(request).total
}
