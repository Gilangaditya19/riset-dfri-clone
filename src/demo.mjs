export const credentials = { email: 'operator@example.test', password: 'demo-operator' }
export const divisionHead = { name: 'Ketua Divisi Demo', email: 'ketua@example.test', password: 'demo-ketua' }
export function authenticate(state, email, password) {
  if (email === divisionHead.email && password === divisionHead.password) return 'ketua'
  if (email === state.auth.user.email && password === state.password) return 'operator'
  return null
}
export function canAccessRoute(role, path) {
  if (role === 'operator') return !path.startsWith('/verifikasi')
  return role === 'ketua' && (['/dashboard', '/user-guide'].includes(path) || /^\/verifikasi\/[1-9]\d*$/.test(path))
}
export const permissions = ['view_dashboard', 'create_transactions', 'view_reports', 'view_budget_card', 'view_proposals']
export const types = { PURWARUPA: 'Purwarupa', MODEL: 'Model' }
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
export const approvedTotal = rows => rows.filter(t => t.status === 'APPROVED').reduce((sum, t) => sum + Number(t.amount), 0)
export const demoNotices = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, text: i < 3 ? 'Catatan audit demo: periksa kelengkapan dokumen.' : 'Pembaruan status transaksi demo.' }))
export function seed() {
  return {
    auth: { user: { id: 1, name: 'Operator Demo', email: credentials.email, organization_id: 1, organization: organizations[0], roles: ['operator'], permissions, notifications: [], unread_notifications_count: 0 } },
    password: credentials.password,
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
  return Number(item.amount) - transactions.filter(t => t.budget_item_id === item.id && t.id !== editingId && t.status !== 'REJECTED').reduce((sum, t) => sum + Number(t.amount), 0)
}
export function saveTransaction(state, proposal, input, editingId, status, role = 'operator') {
  if (role !== 'operator' || !['DRAFT', 'PENDING'].includes(status)) throw new Error('Operator hanya dapat menyimpan draf atau mengajukan transaksi.')
  const previous = state.transactions.find(t => t.id === editingId && t.proposal_id === proposal.id)
  if (editingId && !['DRAFT', 'PENDING', 'REJECTED'].includes(previous?.status)) throw new Error('Transaksi tidak dapat diedit.')
  if (previous?.status === 'REJECTED' && status !== 'PENDING') throw new Error('Transaksi ditolak harus diajukan ulang.')
  const item = budgetItems.find(b => b.proposal_id === proposal.id && b.id === Number(input.budget_item_id))
  if (!item) throw new Error('Pilih pos anggaran.')
  if (!input.description.trim() || !input.transaction_date) throw new Error('Isi tanggal dan uraian transaksi.')
  const amount = Number(input.amount)
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Masukkan nominal yang valid.')
  if (amount > available(item, state.transactions, editingId)) throw new Error('Nominal melebihi sisa anggaran.')
  const t = { ...previous, id: previous?.id ?? Math.max(0, ...state.transactions.map(row => row.id)) + 1, proposal_id: proposal.id, budget_item_id: item.id, description: input.description.trim(), amount: String(amount), transaction_date: input.transaction_date, recipient_name: input.recipient_name.trim() || proposal.researcher_name, spj_link: input.spj_link.trim(), status }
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
  ['Bantuan', 'Demo ini menyimpan perubahan di browser Anda dan tidak terhubung dengan BRIN.'],
]
