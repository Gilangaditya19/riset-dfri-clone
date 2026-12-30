import { fundingTypesForYear } from './funding-types.mjs'
import { chartsReportPath } from './report-charts.mjs'
import { isDebit, procurementMethods, transactionKinds } from './transaction-ledger.mjs'
import { standardJenis } from './rab-items.mjs'

// Keputusan 28 Des 2026: Administrator, Operator, Ketua Divisi, dan Tim Keuangan memiliki hak akses
// yang sama. Database menyamakannya di dfri_private.has_role (202612280002_full_access_roles_and_accounts.sql).
// Peran di aplikasi memakai 'ketua' untuk ketua_divisi.
export const fullAccessRoles = ['admin', 'operator', 'ketua', 'finance']
export const hasFullAccess = role => fullAccessRoles.includes(role === 'ketua_divisi' ? 'ketua' : role)

// PIC memegang periset di satu pusat riset (state.picCenterId): mengelola data periset, memverifikasi
// transaksi, RPD, dan SPPD, serta mengelola pembelian periset pusatnya. Dashboard dan proposal seluruh
// pusat riset hanya dapat dilihat. 202612290002_pic_role.sql menerapkan batas yang sama di database.
export const isPic = role => role === 'pic'
export const picManagesCenter = (state, centerId) => isPic(state?.role) && state.picCenterId != null && Number(centerId) === state.picCenterId
export const picManagesResearcher = (state, researcherId) =>
  isPic(state?.role) && (state.researchers ?? []).some(row => row.id === Number(researcherId) && picManagesCenter(state, row.pusat_riset_id))
// Kepala Pusat Riset (Kapus) hanya melihat data pusat risetnya (state.picCenterId, dari pusat_riset.head_profile_id)
// dan memverifikasi transaksi, RPD, serta SPPD periset pusat itu; ia tidak mengubah data periset, tidak membuat
// ajuan, dan tidak mengelola pembelian. 202612300005_kapus_role.sql menerapkan batas yang sama di database.
export const isKapus = role => role === 'kapus'
// Peran yang terikat pada satu pusat riset (PIC dan Kapus).
export const isCenterRole = role => isPic(role) || isKapus(role)
export const reviewsResearcher = (state, researcherId) => isCenterRole(state?.role) && state.picCenterId != null
  && (state.researchers ?? []).some(row => row.id === Number(researcherId) && row.pusat_riset_id === state.picCenterId)
// Data periset yang dapat diubah akun ini: semua untuk akses penuh, periset pusat risetnya untuk PIC.
export const managesResearcher = (state, researcher) => hasFullAccess(state.role) || picManagesCenter(state, researcher?.pusat_riset_id)
// Transaksi yang dapat diverifikasi akun ini; pengaju tidak dapat memverifikasi pengajuannya sendiri.
export function canVerifyTransaction(state, trx) {
  if (!trx || trx.created_by === state.auth?.user?.id) return false
  return hasFullAccess(state.role) || reviewsResearcher(state, trx.researcher_id)
}

// Halaman Settings (profil, kata sandi, tampilan) yang dibuka dari menu akun periset, PIC, dan Kapus.
const settingsPaths = ['/settings/profile', '/settings/password', '/settings/appearance']
export function canAccessRoute(role, path) {
  const proposalDetails = /^\/proposals\/[1-9]\d*$/.test(path)
  if (hasFullAccess(role)) return true
  if (role === 'pic') return ['/dashboard', '/proposals', '/periset', '/rpd', '/sppd', '/purchases', '/transactions/approvals', '/user-guide', ...settingsPaths].includes(path)
    || proposalDetails || /^\/verifikasi\/[1-9]\d*$/.test(path)
  if (role === 'kapus') return ['/dashboard', '/proposals', '/periset', '/rpd', '/sppd', '/purchases', '/transactions/approvals', '/transactions/rpd', '/user-guide', ...settingsPaths].includes(path)
    || proposalDetails || /^\/verifikasi\/[1-9]\d*$/.test(path)
  if (role === 'program') return ['/proposals', '/user-guide', chartsReportPath].includes(path) || proposalDetails
  if (role === 'researcher') return ['/dashboard', '/proposals', '/user-guide', '/rpd', '/sppd', '/transactions/rpd', ...settingsPaths].includes(path) || proposalDetails
  return false
}
export const canManageResearchData = hasFullAccess
export const canManageRpd = role => hasFullAccess(role) || isPic(role)
export const canManageResearchers = canManageRpd
// Memverifikasi ajuan RPD (termasuk tanda barang) dan SPPD: pengelola RPD dan Kapus.
export const canReviewRpd = role => canManageRpd(role) || isKapus(role)
export const canReviewSppd = canReviewRpd
export const canManagePurchases = canManageRpd
export const canViewPurchases = canReviewRpd
export const canManageRpdSignatures = hasFullAccess
// Periset mengunggah dokumen RPD bertanda tangan untuk RPD miliknya; centang TTD tetap oleh pengelola.
export const canUploadRpdSignedDocuments = role => hasFullAccess(role) || role === 'researcher'
export const canViewRpdSignatures = role => canUploadRpdSignedDocuments(role) || isKapus(role)
export const canViewSppd = role => role === 'researcher' || isCenterRole(role) || hasFullAccess(role)
export const canViewSppdRekap = hasFullAccess
export const canManageSppdRekap = hasFullAccess
export const canManageTransactions = hasFullAccess
export const canReviewTransactions = canReviewRpd
export const canManageAccounts = hasFullAccess
export const types = { PURWARUPA: 'Purwarupa', MODEL: 'Model', UNCLASSIFIED: 'Belum diklasifikasikan' }
export const organizations = [{ id: 1, name: 'Pusat Riset Nusantara (Demo)' }]
export const proposals = [
  { id: 1, organization_id: 1, title: 'Purwarupa Sensor Kualitas Air', type: 'PURWARUPA', researcher_name: 'Kirana Contoh', total_fund: '150000000', contract_number: 'DEMO/001/2026', fiscal_year: 2026, program_project_id: null },
  { id: 2, organization_id: 1, title: 'Model Pemantauan Energi Laboratorium', type: 'MODEL', researcher_name: 'Damar Contoh', total_fund: '85000000', contract_number: 'DEMO/002/2026', fiscal_year: 2026, program_project_id: null },
]
export const budgetItems = [
  { id: 1, proposal_id: 1, name: 'Bahan Penelitian', amount: '65000000' },
  { id: 2, proposal_id: 1, name: 'Pengujian Laboratorium', amount: '85000000' },
  { id: 3, proposal_id: 2, name: 'Operasional Penelitian', amount: '85000000' },
]
export const approvedTotal = rows => rows.filter(t => t.status === 'APPROVED' && !isDebit(t)).reduce((sum, t) => sum + Number(t.amount), 0)
export function budgetSummary(proposal, transactions, editingId) {
  const rows = transactions.filter(t => t.proposal_id === proposal.id && t.id !== editingId)
  const ceiling = Number(proposal.total_fund)
  const realized = approvedTotal(rows)
  const pending = rows.filter(t => t.status === 'PENDING' && !isDebit(t)).reduce((sum, t) => sum + Number(t.amount), 0)
  return { ceiling, realized, pending, remaining: ceiling - realized }
}
export function proposalBudgetItems(proposal) {
  return proposal.budget_items ?? budgetItems.filter(item => item.proposal_id === proposal.id)
}
export function migrateState(state) {
  return Array.isArray(state.proposals) ? state : { ...state, proposals }
}
export function saveProposal(state, input, editingId, role) {
  if (!canManageResearchData(role)) throw new Error('Peran ini tidak dapat mengubah data proposal.')
  const researcher_name = input.researcher_name.trim()
  const title = input.title.trim()
  const ceiling = Number(input.total_fund)
  if (!researcher_name || !title) throw new Error('Isi nama periset dan judul proposal.')
  if (!Number.isSafeInteger(ceiling) || ceiling <= 0) throw new Error('Pagu anggaran harus berupa rupiah bulat lebih dari nol.')
  const previous = state.proposals.find(p => p.id === editingId)
  if (editingId && !previous) throw new Error('Data periset tidak ditemukan.')
  const fiscal_year = Number(input.fiscal_year ?? previous?.fiscal_year ?? new Date().getFullYear() + 1)
  if (!Number.isSafeInteger(fiscal_year) || fiscal_year < 2000 || fiscal_year > 2100) throw new Error('Tahun anggaran harus antara 2000 dan 2100.')
  const funding_source = input.funding_source ?? previous?.funding_source ?? 'BKU'
  if (!fundingTypesForYear(state, fiscal_year).some(type => type.kode === funding_source)) {
    throw new Error('Pilih jenis anggaran yang tersedia di TA ' + fiscal_year + '. Jenis anggaran tiap tahun diatur di Manajemen Riset → Jenis Anggaran.')
  }
  const program_project_id = input.program_project_id === undefined
    ? previous?.program_project_id ?? null
    : input.program_project_id === null ? null : String(input.program_project_id).trim() || null
  if (program_project_id && program_project_id.length > 120) throw new Error('ID proyek Tim Program maksimal 120 karakter.')
  if (program_project_id && state.proposals.some(proposal =>
    proposal.id !== editingId && proposal.program_project_id === program_project_id && Number(proposal.fiscal_year) === fiscal_year)) {
    throw new Error('ID proyek Tim Program sudah digunakan pada tahun anggaran ini.')
  }
  const id = previous?.id ?? Math.max(state.lastProposalId ?? 0, ...state.proposals.map(p => p.id)) + 1
  const hasItemizedBudget = input.budget_items !== undefined
  const items = hasItemizedBudget
    ? normalizeBudgetItems(input.budget_items, id)
    : previous ? proposalBudgetItems(previous) : [{ id: 1, proposal_id: id, name: 'Anggaran Proposal', amount: String(ceiling) }]
  if (hasItemizedBudget && items.reduce((sum, item) => sum + BigInt(item.amount), 0n) !== BigInt(ceiling)) {
    throw new Error('Total pagu harus sama dengan jumlah seluruh pos RAB.')
  }
  if (hasItemizedBudget && previous) validateBudgetItemChanges(state.transactions, id, items)
  const { realized, pending } = budgetSummary({ id, total_fund: ceiling }, state.transactions)
  if (ceiling < realized + pending) throw new Error('Pagu tidak boleh kurang dari realisasi dan pengajuan yang menunggu verifikasi.')
  const adjusted = previous && ceiling !== Number(previous.total_fund)
    ? resizeBudgetItems(items, state.transactions, ceiling)
    : items
  const row = { organization_id: organizations[0].id, contract_number: 'DEMO/' + String(id).padStart(3, '0'), type: 'UNCLASSIFIED', ...previous, id, title, researcher_name, total_fund: String(ceiling), fiscal_year, funding_source, program_project_id, budget_items: adjusted }
  return { ...state, lastProposalId: Math.max(state.lastProposalId ?? 0, id), proposals: previous ? state.proposals.map(p => p.id === id ? row : p) : [...state.proposals, row] }
}
function normalizeBudgetItems(items, proposalId) {
  if (!Array.isArray(items) || !items.length) throw new Error('Tambahkan minimal satu pos RAB.')
  const ids = new Set()
  return items.map(item => {
    const id = Number(item.id)
    const name = String(item.name ?? '').trim()
    const amountInput = String(item.amount ?? '').trim()
    const amount = Number(amountInput)
    if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id)) throw new Error('Setiap pos RAB harus memiliki ID unik yang valid.')
    if (!name || name.length > 120) throw new Error('Nama pos RAB wajib diisi (maksimal 120 karakter).')
    if (!amountInput || !Number.isSafeInteger(amount) || amount < 0) throw new Error('Pagu setiap pos RAB harus berupa rupiah bulat nol atau lebih.')
    ids.add(id)
    return { id, proposal_id: proposalId, name, amount: String(amount) }
  })
}
function validateBudgetItemChanges(transactions, proposalId, items) {
  const itemIds = new Set(items.map(item => item.id))
  const proposalTransactions = transactions.filter(transaction => transaction.proposal_id === proposalId && transaction.budget_item_id != null)
  if (proposalTransactions.some(transaction => !itemIds.has(transaction.budget_item_id))) {
    throw new Error('Pos RAB yang sudah dipakai transaksi tidak dapat dihapus.')
  }
  for (const item of items) {
    const committed = proposalTransactions
      .filter(transaction => transaction.budget_item_id === item.id && ['APPROVED', 'PENDING'].includes(transaction.status))
      .reduce((sum, transaction) => sum + BigInt(transaction.amount), 0n)
    if (BigInt(item.amount) < committed) throw new Error('Pagu pos RAB tidak boleh kurang dari realisasi dan pengajuan yang menunggu verifikasi.')
  }
}
function resizeBudgetItems(items, transactions, ceiling) {
  const lines = items.map(item => {
    const baseline = budgetItems.find(b => b.proposal_id === item.proposal_id && b.id === item.id) ?? item
    const committed = BigInt(Number(item.amount) - available(item, transactions))
    return { item, committed, weight: BigInt(baseline.amount), allocation: null }
  })
  let remaining = BigInt(ceiling)
  let totalWeight = lines.reduce((sum, line) => sum + line.weight, 0n)
  for (;;) {
    const constrained = lines.filter(line => line.allocation === null && remaining * line.weight < line.committed * totalWeight)
    if (!constrained.length) break
    for (const line of constrained) {
      line.allocation = line.committed
      remaining -= line.committed
      totalWeight -= line.weight
    }
  }
  let weight = 0n
  let distributed = 0n
  return lines.map(({ item, allocation, weight: lineWeight }) => {
    if (allocation !== null) return { ...item, amount: String(allocation) }
    weight += lineWeight
    const target = remaining * weight / totalWeight
    const amount = target - distributed
    distributed = target
    return { ...item, amount: String(amount) }
  })
}
export function deleteProposal(state, id, role) {
  if (!canManageResearchData(role)) throw new Error('Peran ini tidak dapat mengubah data proposal.')
  if (state.transactions.some(t => t.proposal_id === id)) throw new Error('Data periset yang memiliki transaksi tidak dapat dihapus.')
  return { ...state, lastProposalId: Math.max(state.lastProposalId ?? 0, id), proposals: state.proposals.filter(p => p.id !== id) }
}
export function seed() {
  return {
    proposals,
    transactions: [
      { id: 1, proposal_id: 1, budget_item_id: 1, description: 'Pembelian bahan uji kualitas air', amount: '53700000', transaction_date: '2026-01-08', status: 'APPROVED', recipient_name: 'Kirana Contoh', spj_link: '', receipt_number: 'KW/DEMO/001', spby_number: 'SPBY/DEMO/001', audit_status: 'NOTED' },
      { id: 2, proposal_id: 1, budget_item_id: 2, description: 'Kalibrasi peralatan penelitian', amount: '5800000', transaction_date: '2026-01-14', status: 'PENDING', recipient_name: 'Kirana Contoh', spj_link: '', receipt_number: 'KW/DEMO/002', spby_number: 'SPBY/DEMO/002', audit_status: 'NOTED' },
      { id: 3, proposal_id: 1, budget_item_id: 2, description: 'Pengukuran sampel laboratorium', amount: '1200000', transaction_date: '2026-01-19', status: 'PENDING', recipient_name: 'Kirana Contoh', spj_link: '', receipt_number: 'KW/DEMO/003', spby_number: 'SPBY/DEMO/003', audit_status: 'NOTED' },
    ],
  }
}
export const rupiah = value => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(value)
export const dateLabel = value => new Date(value + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
export function available(item, transactions, editingId) {
  return Number(item.amount) - transactions.filter(t => !isDebit(t) && t.proposal_id === item.proposal_id && t.budget_item_id === item.id && t.id !== editingId && ['APPROVED', 'PENDING'].includes(t.status)).reduce((sum, t) => sum + Number(t.amount), 0)
}
export function saveTransaction(state, proposal, input, editingId, status, role = 'operator') {
  if (!canManageTransactions(role) || !['DRAFT', 'PENDING'].includes(status)) throw new Error('Peran ini hanya dapat menyimpan draf atau mengajukan transaksi.')
  proposal = state.proposals.find(p => p.id === proposal?.id)
  const previous = state.transactions.find(t => t.id === editingId)
  if (editingId && !['DRAFT', 'PENDING', 'REJECTED'].includes(previous?.status)) throw new Error('Transaksi tidak dapat diedit.')
  if (previous?.status === 'REJECTED' && status !== 'PENDING') throw new Error('Transaksi ditolak harus diajukan ulang.')
  const transaction_kind = input.transaction_kind ?? 'KREDIT'
  if (!Object.hasOwn(transactionKinds, transaction_kind)) throw new Error('Pilih jenis transaksi.')
  const debit = isDebit({ transaction_kind })
  if (!debit && (!proposal || previous?.proposal_id != null && previous.proposal_id !== proposal.id)) throw new Error('Pilih periset untuk transaksi.')
  const transaction_number = input.transaction_number?.trim()
  const proposed_by = input.proposed_by?.trim()
  const procurement_method = debit ? null : input.procurement_method
  if (!transaction_number || !proposed_by) throw new Error('Isi No Transaksi dan Pengusul.')
  if (!debit && !procurementMethods.includes(procurement_method)) throw new Error('Pilih metode pengadaan.')
  const item = debit ? null : proposalBudgetItems(proposal).find(b => b.id === Number(input.budget_item_id))
  if (!debit && !item) throw new Error('Pilih pos anggaran.')
  if (!debit && input.jenis_belanja && !standardJenis(input.jenis_belanja)) throw new Error('Pilih jenis belanja.')
  const jenis_belanja = debit ? null : standardJenis(input.jenis_belanja) ?? standardJenis(item.name)
  if (!input.description.trim() || !input.transaction_date) throw new Error('Isi tanggal dan uraian transaksi.')
  const amount = Number(input.amount)
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Masukkan nominal yang valid.')
  if (!debit) {
    const { remaining, pending } = budgetSummary(proposal, state.transactions, editingId)
    if (amount > Math.min(remaining - pending, available(item, state.transactions, editingId))) throw new Error('Nominal melebihi sisa anggaran yang tersedia.')
  }
  const t = { ...previous, id: previous?.id ?? Math.max(0, ...state.transactions.map(row => row.id)) + 1, proposal_id: debit ? null : proposal.id, budget_item_id: item?.id ?? null, jenis_belanja, transaction_number, transaction_kind, procurement_method, proposed_by, description: input.description.trim(), amount: String(amount), transaction_date: input.transaction_date, recipient_name: input.recipient_name.trim() || (debit ? proposed_by : proposal.researcher_name), spj_link: input.spj_link.trim(), status }
  delete t.review
  return { ...state, transactions: [t, ...state.transactions.filter(row => row.id !== t.id)] }
}
export function canReviewTransaction(previousStatus, status) {
  return (previousStatus === 'PENDING' && ['APPROVED', 'REJECTED'].includes(status))
    || (previousStatus === 'APPROVED' && status === 'REJECTED')
}
export function reviewTransaction(state, id, status, note, role, now = new Date()) {
  if (!canReviewTransactions(role)) throw new Error('Peran ini tidak dapat memverifikasi transaksi.')
  const trx = state.transactions.find(row => row.id === id)
  if (!['APPROVED', 'REJECTED'].includes(status)) throw new Error('Keputusan verifikasi tidak valid.')
  if (!canReviewTransaction(trx?.status, status)) throw new Error('Hanya transaksi yang menunggu verifikasi yang dapat disetujui atau ditolak. Transaksi yang sudah disetujui hanya dapat ditolak.')
  const trimmedNote = note.trim()
  if (status === 'REJECTED' && !trimmedNote) throw new Error('Catatan penolakan wajib diisi.')
  const reviewer = { operator: 'Operator Demo', ketua: 'Ketua Divisi Demo', finance: 'Tim Keuangan Demo', admin: 'Administrator Demo', pic: 'PIC Demo', kapus: 'Kepala Pusat Riset Demo' }[role]
  const review = { reviewer, timestamp: now.toISOString(), note: trimmedNote }
  return { ...state, transactions: state.transactions.map(row => row.id === id ? { ...row, status, review } : row) }
}
