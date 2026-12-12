import { chartsReportPath } from './report-charts.mjs'
import { isDebit, procurementMethods, transactionKinds } from './transaction-ledger.mjs'

export const credentials = { email: 'operator@example.test', password: 'demo-operator' }
export const divisionHead = { name: 'Ketua Divisi Demo', email: 'ketua@example.test', password: 'demo-ketua' }
export function authenticate(state, email, password) {
  if (email === divisionHead.email && password === divisionHead.password) return 'ketua'
  if (email === state.auth.user.email && password === state.password) return 'operator'
  return null
}
export function canAccessRoute(role, path) {
  if (role === 'operator') return !path.startsWith('/verifikasi')
  return role === 'ketua' && (['/dashboard', '/user-guide', '/proposals', chartsReportPath].includes(path) || /^\/(verifikasi|proposals)\/[1-9]\d*$/.test(path))
}
export const permissions = ['view_dashboard', 'create_transactions', 'view_reports', 'view_budget_card', 'view_proposals']
export const types = { PURWARUPA: 'Purwarupa', MODEL: 'Model', UNCLASSIFIED: 'Belum diklasifikasikan' }
export const organizations = [{ id: 1, name: 'Pusat Riset Nusantara (Demo)' }]
export const proposals = [
  { id: 1, organization_id: 1, title: 'Purwarupa Sensor Kualitas Air', type: 'PURWARUPA', researcher_name: 'Kirana Contoh', total_fund: '150000000', contract_number: 'DEMO/001/2026' },
  { id: 2, organization_id: 1, title: 'Model Pemantauan Energi Laboratorium', type: 'MODEL', researcher_name: 'Damar Contoh', total_fund: '85000000', contract_number: 'DEMO/002/2026' },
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
  if (role !== 'operator') throw new Error('Hanya operator yang dapat mengubah data periset.')
  const researcher_name = input.researcher_name.trim()
  const title = input.title.trim()
  const ceiling = Number(input.total_fund)
  if (!researcher_name || !title) throw new Error('Isi nama periset dan judul proposal.')
  if (!Number.isSafeInteger(ceiling) || ceiling <= 0) throw new Error('Pagu anggaran harus berupa rupiah bulat lebih dari nol.')
  const previous = state.proposals.find(p => p.id === editingId)
  if (editingId && !previous) throw new Error('Data periset tidak ditemukan.')
  const id = previous?.id ?? Math.max(state.lastProposalId ?? 0, ...state.proposals.map(p => p.id)) + 1
  const items = previous ? proposalBudgetItems(previous) : [{ id: 1, proposal_id: id, name: 'Anggaran Proposal', amount: String(ceiling) }]
  const { realized, pending } = budgetSummary({ id, total_fund: ceiling }, state.transactions)
  if (ceiling < realized + pending) throw new Error('Pagu tidak boleh kurang dari realisasi dan pengajuan yang menunggu verifikasi.')
  const adjusted = previous && ceiling !== Number(previous.total_fund)
    ? resizeBudgetItems(items, state.transactions, ceiling)
    : items
  const row = { organization_id: organizations[0].id, contract_number: 'DEMO/' + String(id).padStart(3, '0'), type: 'UNCLASSIFIED', ...previous, id, title, researcher_name, total_fund: String(ceiling), budget_items: adjusted }
  return { ...state, lastProposalId: Math.max(state.lastProposalId ?? 0, id), proposals: previous ? state.proposals.map(p => p.id === id ? row : p) : [...state.proposals, row] }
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
  if (role !== 'operator') throw new Error('Hanya operator yang dapat mengubah data periset.')
  if (state.transactions.some(t => t.proposal_id === id)) throw new Error('Data periset yang memiliki transaksi tidak dapat dihapus.')
  return { ...state, lastProposalId: Math.max(state.lastProposalId ?? 0, id), proposals: state.proposals.filter(p => p.id !== id) }
}
export const demoNotices = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, text: i < 3 ? 'Catatan audit demo: periksa kelengkapan dokumen.' : 'Pembaruan status transaksi demo.' }))
export function seed() {
  return {
    auth: { user: { id: 1, name: 'Operator Demo', email: credentials.email, organization_id: 1, organization: organizations[0], roles: ['operator'], permissions, notifications: [], unread_notifications_count: 0 } },
    password: credentials.password,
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
  if (role !== 'operator' || !['DRAFT', 'PENDING'].includes(status)) throw new Error('Operator hanya dapat menyimpan draf atau mengajukan transaksi.')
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
  if (!input.description.trim() || !input.transaction_date) throw new Error('Isi tanggal dan uraian transaksi.')
  const amount = Number(input.amount)
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Masukkan nominal yang valid.')
  if (!debit) {
    const { remaining, pending } = budgetSummary(proposal, state.transactions, editingId)
    if (amount > Math.min(remaining - pending, available(item, state.transactions, editingId))) throw new Error('Nominal melebihi sisa anggaran yang tersedia.')
  }
  const t = { ...previous, id: previous?.id ?? Math.max(0, ...state.transactions.map(row => row.id)) + 1, proposal_id: debit ? null : proposal.id, budget_item_id: item?.id ?? null, transaction_number, transaction_kind, procurement_method, proposed_by, description: input.description.trim(), amount: String(amount), transaction_date: input.transaction_date, recipient_name: input.recipient_name.trim() || (debit ? proposed_by : proposal.researcher_name), spj_link: input.spj_link.trim(), status }
  delete t.review
  return { ...state, transactions: [t, ...state.transactions.filter(row => row.id !== t.id)] }
}
export function reviewTransaction(state, id, status, note, role, now = new Date()) {
  if (role !== 'ketua') throw new Error('Hanya Ketua Divisi yang dapat memverifikasi transaksi.')
  const trx = state.transactions.find(row => row.id === id)
  if (trx?.status !== 'PENDING') throw new Error('Hanya transaksi yang menunggu verifikasi yang dapat diproses.')
  if (!['APPROVED', 'REJECTED'].includes(status)) throw new Error('Keputusan verifikasi tidak valid.')
  const trimmedNote = note.trim()
  if (status === 'REJECTED' && !trimmedNote) throw new Error('Catatan penolakan wajib diisi.')
  const review = { reviewer: divisionHead.name, timestamp: now.toISOString(), note: trimmedNote }
  return { ...state, transactions: state.transactions.map(row => row.id === id ? { ...row, status, review } : row) }
}
export const guide = [
  ['Pengenalan Sistem', 'SBKU membantu pengelolaan pengeluaran riset, verifikasi kuitansi, dan pemantauan realisasi anggaran.'],
  ['Peran & Hak Akses', 'Operator mencatat transaksi; Ketua Divisi melakukan verifikasi; eksekutif memantau anggaran.'],
  ['Aturan 70/30 (Termin)', 'Termin pertama menyediakan 70% anggaran. Sisa dana dibuka pada termin kedua.'],
  ['Batasan RAB', 'Nominal transaksi tidak boleh melebihi saldo mata anggaran yang dipilih.'],
  ['Revisi RAB', 'Perubahan pagu yang diusulkan ditinjau sebelum diterapkan.'],
  ['Alur Operator', 'Pilih proposal dan pos anggaran, isi data pengeluaran, lalu simpan draf atau ajukan transaksi.'],
  ['Alur Ketua Divisi', 'Periksa uraian, nominal, dan bukti sebelum memverifikasi transaksi.'],
  ['Monitoring & Budget Card', 'Kartu kendali menampilkan pagu, realisasi dan sisa per pos anggaran.'],
  ['SPJ Link (Cloud)', 'Tambahkan tautan bukti pengeluaran pada transaksi bila tersedia.'],
  ['Bantuan', 'DFRI menyimpan data demo bersama di Supabase. Demo ini tidak terhubung dengan BRIN.'],
]
