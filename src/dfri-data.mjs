import { approvedTotal, canManageAccounts, hasFullAccess, canManagePurchases, canManageResearchData, canManageResearchers, canManageRpd, canManageRpdSignatures, canReviewRpd, canReviewSppd, canUploadRpdSignedDocuments, canVerifyTransaction, canViewRpdSignatures, reviewsResearcher, managesResearcher, canManageSppdRekap, canViewPurchases, canViewSppd, canViewSppdRekap, isPic, organizations, reviewTransaction, rupiah, saveProposal, saveTransaction, types } from './demo.mjs'
import { isDebit } from './transaction-ledger.mjs'
import { applyRpdItemMarks, createRpdId, isRpdItemPurchasable, normalizeNip, normalizeRpdItems, parseRpdAdminFee } from './rpd.mjs'
import { cleanCancellationNote, validatePurchaseDocument } from './purchase-rekap.mjs'
import { normalizePaymentInput } from './purchase-payments.mjs'
import { cleanKwitansiSettings } from './kwitansi-export.mjs'
import { normalizeSppdInput } from './sppd.mjs'
import { SPPD_DOCUMENT_TYPES, normalizeRealizationInput } from './sppd-rekap.mjs'
import { researcherDeleteBlockers, researcherDeleteMessage } from './researcher-delete.mjs'
import { compressImage } from './image-compress.mjs'
import { mapAccount, normalizeAccountInput, normalizeNewAccountInput } from './accounts.mjs'
import { fundingTypeUsage, missingFundingTypes, normalizeFundingTypeInput } from './funding-types.mjs'
import { normalizeKode, researcherWithKode } from './researcher-filter.mjs'
import { normalizeContact, normalizeKapusFields, ownKapusCenter } from './kapus.mjs'

export const proposalStatuses = { DRAFT: 'Draf', ACTIVE: 'Aktif', COMPLETED: 'Selesai' }
export const minPasswordLength = 6

export function researcherNamesById(researchers) {
  const counts = new Map()
  const keys = researchers.map(({ proposal_id, name }) => {
    const key = JSON.stringify([proposal_id, name])
    counts.set(key, (counts.get(key) ?? 0) + 1)
    return key
  })
  return new Map(researchers.map((researcher, i) => [researcher.id, researcherWithKode(researcher) + (counts.get(keys[i]) > 1 && !researcher.kode ? ' (#' + researcher.id + ')' : '')]))
}

export function researcherAllowance(proposal, researchers, editingId) {
  return researchers.reduce((remaining, researcher) => researcher.proposal_id === proposal.id && researcher.id !== editingId
    ? remaining - Number(researcher.pagu) : remaining, Number(proposal.total_fund))
}

export function researcherBudget(researcher, transactions) {
  const rows = transactions.filter(row => row.researcher_id === researcher.id)
  return {
    remaining: Number(researcher.pagu) - approvedTotal(rows),
    pending: rows.filter(row => row.status === 'PENDING' && !isDebit(row)).reduce((sum, row) => sum + Number(row.amount), 0),
  }
}

function mapProposal(row, linkedCenters) {
  const pusat_riset_id = row.pusat_riset_id == null ? null : Number(row.pusat_riset_id)
  const pusat_riset_ids = Array.isArray(row.pusat_riset_ids) && row.pusat_riset_ids.length
    ? [...new Set(row.pusat_riset_ids.map(Number))]
    : pusat_riset_id === null ? [] : [pusat_riset_id]
  // The centers chosen on the proposal are authoritative; researcher centers only fill in for proposals that have none.
  const centerIds = pusat_riset_ids.length ? pusat_riset_ids : [...(linkedCenters ?? [])]
  return { ...row, id: Number(row.id), organization_id: organizations[0].id,
    fiscal_year: Number(row.fiscal_year), pusat_riset_id, pusat_riset_ids, centerIds: [...centerIds], total_fund: String(row.total_fund),
    budget_items: row.budget_items.map(item => ({ id: Number(item.id), proposal_id: Number(row.id), name: item.name, amount: String(item.amount) })) }
}

export function mapTransaction(row, profiles) {
  const { periset_id, reviewer_note, verified_at, verified_by, ...transaction } = row
  return { ...transaction, id: Number(row.id), proposal_id: periset_id == null ? null : Number(periset_id), researcher_id: row.researcher_id == null ? null : Number(row.researcher_id), budget_item_id: row.budget_item_id == null ? null : Number(row.budget_item_id), amount: String(row.amount),
    ...(verified_at && { review: { reviewer: profiles.find(profile => profile.id === verified_by)?.display_name ?? 'Ketua Divisi', note: reviewer_note ?? '', timestamp: verified_at } }) }
}

async function result(request) {
  const { data, error } = await request
  if (error) throw Object.assign(new Error(error.message), { code: error.code })
  return data
}

async function allRows(client, table, ascending, columns = '*', orderColumn = 'id') {
  const rows = []
  const limit = 100
  for (let from = 0; ; from += limit) {
    const page = await result(client.from(table).select(columns).order(orderColumn, { ascending }).range(from, from + limit - 1))
    rows.push(...page)
    if (page.length < limit) return rows
  }
}

async function loadPurchases(client) {
  try {
    const [items, documents] = await Promise.all([
      allRows(client, 'purchase_items', false), allRows(client, 'purchase_documents', false),
    ])
    return { items, documents, available: true, ...await loadPurchaseCancellations(client) }
  } catch (error) {
    if (!['PGRST205', '42P01'].includes(error.code) || !/\b(purchase_items|purchase_documents)\b/i.test(error.message)) throw error
    return { items: [], documents: [], available: false, cancellations: [], cancellationsAvailable: false }
  }
}

// Riwayat Dibatalkan Penjual (migrasi 202612300006). Tanpa tabel ini Rekap Pembelian tetap berjalan tanpa tab riwayat.
async function loadPurchaseCancellations(client) {
  try {
    return { cancellations: await allRows(client, 'purchase_cancellations', false), cancellationsAvailable: true }
  } catch (error) {
    if (!['PGRST205', '42P01'].includes(error.code) || !/\bpurchase_cancellations\b/i.test(error.message)) throw error
    return { cancellations: [], cancellationsAvailable: false }
  }
}

// Biaya admin per ajuan RPD (migrasi 202612300007). Tanpa tabel ini RPD dan Rekap Pembelian tetap berjalan.
async function loadRpdAdminFees(client) {
  try {
    return { rows: await allRows(client, 'rpd_admin_fees', true, '*', 'rpd_request_id'), available: true }
  } catch (error) {
    if (!['PGRST205', '42P01'].includes(error.code) || !/\brpd_admin_fees\b/i.test(error.message)) throw error
    return { rows: [], available: false }
  }
}

// Pembayaran pembelian (migrasi 202612310001). Semua akun membaca pembayaran ajuan yang dapat dilihatnya
// (biaya admin tercetak di RPD); rincian barangnya hanya untuk akun Rekap Pembelian.
async function loadPurchasePayments(client, withItems) {
  try {
    const [payments, items] = await Promise.all([
      allRows(client, 'purchase_payments', true),
      withItems ? allRows(client, 'purchase_payment_items', true, '*', 'purchase_item_id') : [],
    ])
    return { payments, items, available: true }
  } catch (error) {
    if (!['PGRST205', '42P01'].includes(error.code) || !/\bpurchase_payment(s|_items)\b/i.test(error.message)) throw error
    return { payments: [], items: [], available: false }
  }
}

// Arsip Kwitansi & Rekap di Google Drive (migrasi 202612310002).
async function loadPurchaseKwitansiFiles(client) {
  try {
    return { rows: await allRows(client, 'purchase_kwitansi_files', true, '*', 'rpd_request_id'), available: true }
  } catch (error) {
    if (!['PGRST205', '42P01'].includes(error.code) || !/\bpurchase_kwitansi_files\b/i.test(error.message)) throw error
    return { rows: [], available: false }
  }
}

// Edge Function drive-storage (Google Drive, 202612310002_drive_storage.sql). unavailable berarti fungsinya belum
// dipasang atau secret Google belum diisi, sehingga pemanggil memakai Supabase Storage seperti sebelumnya.
async function invokeDrive(client, body) {
  if (!client.functions?.invoke) return { unavailable: true }
  const { data, error } = await client.functions.invoke('drive-storage', { method: 'POST', body })
  if (!error) return { data }
  const payload = await error.context?.json?.().catch(() => null)
  if (!error.context || payload?.code === 'DRIVE_NOT_CONFIGURED' || payload?.code === 'NOT_FOUND'
    || (error.context.status === 404 && !payload?.error)) return { unavailable: true }
  throw Object.assign(new Error(payload?.error ?? error.message), { code: payload?.code })
}

// Data tetap Kwitansi & Rekap Pembelian (migrasi 202612310001), satu baris.
async function loadKwitansiSettings(client) {
  try {
    const rows = await result(client.from('kwitansi_settings').select('value,version,updated_at'))
    const row = rows?.[0]
    return { available: true, value: row?.value ?? null, version: row ? Number(row.version) : 0, updated_at: row?.updated_at ?? null }
  } catch (error) {
    if (!['PGRST205', '42P01'].includes(error.code) || !/\bkwitansi_settings\b/i.test(error.message)) throw error
    return { available: false, value: null, version: 0, updated_at: null }
  }
}

async function loadRpdSignatureStatuses(client) {
  try {
    return { rows: await allRows(client, 'rpd_signature_status', false, '*', 'rpd_request_id'), available: true }
  } catch (error) {
    if (!['PGRST205', '42P01'].includes(error.code) || !/\brpd_signature_status\b/i.test(error.message)) throw error
    return { rows: [], available: false }
  }
}

async function loadRpdSignedDocuments(client) {
  try {
    return { rows: await allRows(client, 'rpd_signed_documents', false), available: true }
  } catch (error) {
    if (!['PGRST205', '42P01'].includes(error.code) || !/\brpd_signed_documents\b/i.test(error.message)) throw error
    return { rows: [], available: false }
  }
}

async function loadSppdRequests(client) {
  try {
    return { rows: await allRows(client, 'sppd_requests', false), available: true }
  } catch (error) {
    if (!['PGRST205', '42P01'].includes(error.code) || !/\bsppd_requests\b/i.test(error.message)) throw error
    return { rows: [], available: false }
  }
}

async function loadSppdRekap(client) {
  try {
    const [realizations, documents] = await Promise.all([
      allRows(client, 'sppd_realizations', false), allRows(client, 'sppd_documents', false),
    ])
    return { realizations, documents, available: true }
  } catch (error) {
    if (!['PGRST205', '42P01'].includes(error.code) || !/\b(sppd_realizations|sppd_documents)\b/i.test(error.message)) throw error
    return { realizations: [], documents: [], available: false }
  }
}

async function loadTimProgramPeople(client) {
  try {
    return { rows: await allRows(client, 'tim_program_people', true, '*', 'full_name'), available: true }
  } catch (error) {
    if (!['PGRST205', '42P01'].includes(error.code) || !/\btim_program_people\b/i.test(error.message)) throw error
    return { rows: [], available: false }
  }
}

// Jenis anggaran per tahun; null sebelum 202612290003_jenis_anggaran.sql dipasang (BKU/RIIM tetap berlaku).
async function loadFundingTypes(client) {
  try {
    const rows = await allRows(client, 'jenis_anggaran', true)
    return rows.map(row => ({ id: Number(row.id), fiscal_year: Number(row.fiscal_year), kode: row.kode, nama: row.nama }))
  } catch (error) {
    if (!['PGRST205', '42P01'].includes(error.code) || !/\bjenis_anggaran\b/i.test(error.message)) throw error
    return null
  }
}

const nullableNumber = value => value == null ? null : Number(value)
const mapSppdRealization = row => ({
  ...row, id: Number(row.id), sppd_request_id: Number(row.sppd_request_id), researcher_id: Number(row.researcher_id), proposal_id: Number(row.proposal_id),
  daily_allowance: Number(row.daily_allowance), transport_cost: Number(row.transport_cost), lodging_cost: Number(row.lodging_cost),
  other_cost: Number(row.other_cost), total: Number(row.total), budget_item_id: nullableNumber(row.budget_item_id),
  transaction_id: nullableNumber(row.transaction_id), version: Number(row.version),
})

const mapSppdRequest = row => ({
  ...row, id: Number(row.id), researcher_id: Number(row.researcher_id), proposal_id: Number(row.proposal_id), version: Number(row.version),
  travelers: Array.isArray(row.travelers) ? row.travelers : [],
  departure_time: row.departure_time ? String(row.departure_time).slice(0, 5) : null,
  return_time: row.return_time ? String(row.return_time).slice(0, 5) : null,
  daily_allowance_rate: Number(row.daily_allowance_rate), transport_cost: Number(row.transport_cost), lodging_rate: Number(row.lodging_rate),
})

async function requireChanged(query, message = 'Data sudah berubah atau Anda tidak memiliki akses. Muat ulang lalu coba lagi.') {
  const row = await result(query.select('id').maybeSingle())
  if (!row) throw new Error(message)
}

function proposalPayload(state, input, id) {
  const { proposals } = saveProposal(state, input, id, state.role)
  const { researcher_name, title, total_fund, budget_items, fiscal_year, funding_source, program_project_id } = id ? proposals.find(p => p.id === id) : proposals.at(-1)
  return { researcher_name, title, total_fund, fiscal_year, funding_source, program_project_id, budget_items: budget_items.map(({ id, name, amount }) => ({ id, name, amount })) }
}

function requireOperator(state) {
  if (!canManageResearchData(state.role)) throw new Error('Peran ini tidak dapat mengubah data periset, proposal, dan pusat riset.')
}
// Operator/admin mengubah semua periset; PIC hanya periset di pusat risetnya (researchers_pic_* di database).
function requireResearcherManager(state, centerId) {
  if (!canManageResearchers(state.role)) throw new Error('Peran ini tidak dapat mengubah data periset.')
  if (!managesResearcher(state, { pusat_riset_id: centerId })) throw new Error('PIC hanya dapat mengelola periset di pusat risetnya.')
}

// prepareImage shrinks photos before upload; tests pass their own.
export function createDfriData(client, { prepareImage = compressImage } = {}) {
  let transactionSubscription = 0
  return {
    subscribe(onSession) {
      const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => onSession(session?.user ?? null))
      return () => subscription.unsubscribe()
    },
    subscribeToTransactions(onChange) {
      const channel = client.channel('dfri-transactions:' + ++transactionSubscription)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, () => onChange())
        .subscribe(status => { if (status === 'SUBSCRIBED') onChange() })
      return () => { void client.removeChannel(channel) }
    },
    subscribeToRpdRequests(onChange) {
      const channel = client.channel('dfri-rpd-requests:' + ++transactionSubscription)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'rpd_requests' }, () => onChange())
        .subscribe(status => { if (status === 'SUBSCRIBED') onChange() })
      return () => { void client.removeChannel(channel) }
    },
    subscribeToSppdRequests(onChange) {
      const channel = client.channel('dfri-sppd-requests:' + ++transactionSubscription)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'sppd_requests' }, () => onChange())
        .subscribe()
      return () => { void client.removeChannel(channel) }
    },
    subscribeToSppdRekap(onChange) {
      const channel = client.channel('dfri-sppd-rekap:' + ++transactionSubscription)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'sppd_realizations' }, () => onChange())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'sppd_documents' }, () => onChange())
        .subscribe()
      return () => { void client.removeChannel(channel) }
    },
    subscribeToRpdSignatureStatus(onChange) {
      const channel = client.channel('dfri-rpd-signatures:' + ++transactionSubscription)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'rpd_signature_status' }, () => onChange())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'rpd_signed_documents' }, () => onChange())
        .subscribe()
      return () => { void client.removeChannel(channel) }
    },
    subscribeToPurchaseItems(onChange) {
      const channel = client.channel('dfri-purchase-items:' + ++transactionSubscription)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'purchase_items' }, () => onChange())
        .subscribe(status => { if (status === 'SUBSCRIBED') onChange() })
      // Kanal terpisah: sebelum migrasi 202612310001 tabel pembayaran belum ada dan kanal ini saja yang gagal.
      const payments = client.channel('dfri-purchase-payments:' + ++transactionSubscription)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'purchase_payments' }, () => onChange())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'purchase_payment_items' }, () => onChange())
        .subscribe()
      return () => { void client.removeChannel(channel); void client.removeChannel(payments) }
    },
    async loadNotificationTransactions() {
      // researcher_id membatasi antrean PIC dan Kapus pada periset pusat risetnya.
      const rows = await allRows(client, 'transactions', false, 'id,periset_id,researcher_id,version,status,description,created_by,transaction_date,verified_at')
      return rows.map(row => ({
        ...row, id: Number(row.id), proposal_id: row.periset_id == null ? null : Number(row.periset_id),
        researcher_id: row.researcher_id == null ? null : Number(row.researcher_id),
        review: row.verified_at ? { timestamp: row.verified_at } : undefined,
      }))
    },
    async loadNotificationRpdRequests() {
      const rows = await allRows(client, 'rpd_requests', false, 'id,researcher_id,proposal_id,status,reviewer_note,created_by,version,updated_at,reviewed_at')
      return rows.map(row => ({ ...row, id: Number(row.id), researcher_id: Number(row.researcher_id), proposal_id: Number(row.proposal_id) }))
    },
    signIn(email, password) {
      return result(client.auth.signInWithPassword({ email, password }))
    },
    async signInWithTimProgram(token) {
      if (!token) throw new Error('Tiket login Tim Program tidak ditemukan. Buka Web Keuangan dari tombol di Web Program.')
      const { data, error } = await client.functions.invoke('login-tim-program', { method: 'POST', body: { token } })
      if (error) {
        const body = await error.context?.json?.().catch(() => null)
        throw new Error(body?.error ?? 'Login dengan akun Tim Program gagal. Pastikan Edge Function login-tim-program sudah dipasang.')
      }
      if (!data?.token_hash) throw new Error('Login dengan akun Tim Program gagal. Coba lagi dari Web Program.')
      await result(client.auth.verifyOtp({ token_hash: data.token_hash, type: 'magiclink' }))
    },
    signOut() {
      return result(client.auth.signOut({ scope: 'local' }))
    },
    async changePassword(password, confirmation) {
      if (!password?.trim() || !confirmation?.trim()) throw new Error('Isi kata sandi baru dan konfirmasinya.')
      if (password.length < minPasswordLength) throw new Error(`Kata sandi baru minimal ${minPasswordLength} karakter.`)
      if (password !== confirmation) throw new Error('Konfirmasi kata sandi tidak cocok.')
      try {
        await result(client.auth.updateUser({ password }))
      } catch (err) {
        if (['reauthentication_needed', 'reauth_nonce_missing', 'session_expired', 'session_not_found'].includes(err.code)) {
          throw new Error('Keluar dan masuk kembali sebelum mengubah kata sandi.')
        }
        if (err.code === 'same_password') throw new Error('Kata sandi baru harus berbeda dari kata sandi lama.')
        if (err.code === 'weak_password') throw new Error('Kata sandi baru terlalu lemah. Gunakan kata sandi yang lebih kuat.')
        throw new Error('Kata sandi gagal diubah. Coba lagi.')
      }
    },
    async load(user) {
      const profiles = await result(client.from('profiles').select('id,role,display_name,pic_pusat_riset_id'))
      const profile = profiles.find(p => p.id === user.id)
      if (!profile || !['operator', 'ketua_divisi', 'researcher', 'program', 'finance', 'admin', 'pic', 'kapus'].includes(profile.role)) throw new Error('Akun ini belum diberi role DFRI. Minta Administrator atau Operator mengaturnya di Kelola Akun.')
      const role = profile.role === 'ketua_divisi' ? 'ketua' : profile.role
      const [proposals, transactions, centers, researcherRows, rpdRequests, purchases, signatures, signedDocuments, sppd, sppdRekap, timProgram, fundingTypes, adminFees, payments, kwitansiSettings, kwitansiFiles] = await Promise.all([
        allRows(client, 'periset', true), allRows(client, 'transactions', false), allRows(client, 'pusat_riset', true),
        allRows(client, 'researchers', true), allRows(client, 'rpd_requests', false),
        canViewPurchases(profile.role) ? loadPurchases(client) : { items: [], documents: [], available: false, cancellations: [], cancellationsAvailable: false },
        canViewRpdSignatures(profile.role) ? loadRpdSignatureStatuses(client) : { rows: [], available: false },
        canViewRpdSignatures(profile.role) ? loadRpdSignedDocuments(client) : { rows: [], available: false },
        canViewSppd(profile.role) || canViewSppdRekap(role) ? loadSppdRequests(client) : { rows: [], available: false },
        canViewSppdRekap(role) ? loadSppdRekap(client) : { realizations: [], documents: [], available: false },
        role !== 'researcher' ? loadTimProgramPeople(client) : { rows: [], available: false },
        loadFundingTypes(client),
        loadRpdAdminFees(client),
        loadPurchasePayments(client, canViewPurchases(profile.role)),
        loadKwitansiSettings(client),
        canViewPurchases(profile.role) ? loadPurchaseKwitansiFiles(client) : { rows: [], available: false },
      ])
      const researchers = researcherRows.map(row => ({ ...row, id: Number(row.id), proposal_id: Number(row.proposal_id),
        pusat_riset_id: row.pusat_riset_id == null ? null : Number(row.pusat_riset_id) }))
      const researcherNames = researcherNamesById(researchers)
      const proposalCenters = new Map()
      for (const row of researchers) {
        if (!proposalCenters.has(row.proposal_id)) proposalCenters.set(row.proposal_id, new Set())
        if (row.pusat_riset_id !== null) proposalCenters.get(row.proposal_id).add(row.pusat_riset_id)
      }
      const ownResearcher = researchers.find(row => row.profile_id === user.id)
      // Kontak akun sendiri; kolomnya baru ada setelah migrasi 202612300004, jadi kegagalan diabaikan.
      let contact = {}
      try {
        contact = (await result(client.from('profiles').select('phone,contact_email').eq('id', user.id)))?.[0] ?? {}
      } catch {
        contact = {}
      }
      const profileName = id => profiles.find(row => row.id === id)?.display_name ?? null
      // Pusat riset Kapus adalah pusat_riset yang head_profile_id-nya akun ini (202612300005_kapus_role.sql).
      const kapusCenter = role === 'kapus' ? centers.find(row => row.head_profile_id === user.id) : null
      return { role,
        picCenterId: role === 'pic' && profile.pic_pusat_riset_id != null ? Number(profile.pic_pusat_riset_id)
          : kapusCenter ? Number(kapusCenter.id) : null,
        auth: { user: { id: user.id, email: user.email, name: profile.display_name, phone: ownResearcher?.phone ?? '', organization: organizations[0],
          contactPhone: contact.phone ?? '', contactEmail: contact.contact_email ?? '' } },
        kapusAccounts: profiles.filter(row => row.role === 'kapus').map(row => ({ id: row.id, name: row.display_name }))
          .sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''), 'id')),
        researchers, proposals: proposals.map(row => mapProposal(row, proposalCenters.get(Number(row.id)))), fundingTypes,
        transactions: transactions.map(row => ({ ...mapTransaction(row, profiles), researcherName: researcherNames.get(Number(row.researcher_id)) })),
        rpdRequests: rpdRequests.map(row => ({ ...row, id: Number(row.id), researcher_id: Number(row.researcher_id),
          proposal_id: Number(row.proposal_id), items: Array.isArray(row.items) ? row.items : [] })),
        rpdAdminFeesAvailable: adminFees.available,
        rpdAdminFees: adminFees.rows.map(row => ({ ...row, rpd_request_id: Number(row.rpd_request_id), amount: Number(row.amount) })),
        purchasePaymentsAvailable: payments.available,
        purchasePayments: payments.payments.map(row => ({ ...row, id: Number(row.id), rpd_request_id: Number(row.rpd_request_id),
          admin_fee: Number(row.admin_fee), version: Number(row.version) })),
        purchasePaymentItems: payments.items.map(row => ({ purchase_item_id: Number(row.purchase_item_id), payment_id: Number(row.payment_id), amount: Number(row.amount) })),
        kwitansiSettings: kwitansiSettings,
        purchaseKwitansiFiles: kwitansiFiles.rows.map(row => ({ ...row, rpd_request_id: Number(row.rpd_request_id) })),
        rpdSignatureAvailable: signatures.available,
        rpdSignatureStatuses: signatures.rows.map(row => ({ ...row, rpd_request_id: Number(row.rpd_request_id), version: Number(row.version) })),
        sppdAvailable: sppd.available,
        timProgramAvailable: timProgram.available,
        timProgramPeople: timProgram.rows.map(row => ({ ...row, pusat_riset_id: row.pusat_riset_id == null ? null : Number(row.pusat_riset_id) })),
        sppdRequests: sppd.rows.map(mapSppdRequest),
        sppdRekapAvailable: sppdRekap.available,
        sppdRealizations: sppdRekap.realizations.map(mapSppdRealization),
        sppdDocuments: sppdRekap.documents.map(row => ({ ...row, id: Number(row.id), sppd_request_id: Number(row.sppd_request_id), size_bytes: Number(row.size_bytes) })),
        rpdSignedDocumentsAvailable: signedDocuments.available,
        rpdSignedDocuments: signedDocuments.rows.map(row => ({ ...row, id: Number(row.id), rpd_request_id: Number(row.rpd_request_id), size_bytes: Number(row.size_bytes) })),
        purchaseAvailable: purchases.available,
        purchaseItems: purchases.items.map(row => ({ ...row, id: Number(row.id), rpd_request_id: Number(row.rpd_request_id),
          researcher_id: Number(row.researcher_id), proposal_id: Number(row.proposal_id) })),
        purchaseDocuments: purchases.documents.map(row => ({ ...row, id: Number(row.id), purchase_item_id: Number(row.purchase_item_id),
          cancellation_id: row.cancellation_id == null ? null : Number(row.cancellation_id) })),
        purchaseCancellationsAvailable: purchases.cancellationsAvailable,
        purchaseCancellations: purchases.cancellations.map(row => ({ ...row, id: Number(row.id), purchase_item_id: Number(row.purchase_item_id),
          payment_id: row.payment_id == null ? null : Number(row.payment_id), refund_amount: row.refund_amount == null ? null : Number(row.refund_amount),
          cancelled_by_name: row.cancelled_by ? profileName(row.cancelled_by) : null })),
        centers: centers.map(row => ({ ...row, id: Number(row.id), head_profile_id: row.head_profile_id ?? null,
          head_account_name: row.head_profile_id ? profileName(row.head_profile_id) : null })).sort((a, b) => a.name.localeCompare(b.name, 'id')) }
    },
    async updateRpdContact(state, input) {
      if (state.role !== 'researcher') throw new Error('Hanya periset yang dapat mengubah kontaknya.')
      const researcher = state.researchers.find(row => row.profile_id === state.auth.user.id)
      if (!researcher) throw new Error('Akun belum ditautkan ke data periset.')
      const fields = input !== null && typeof input === 'object' ? input : { phone: input }
      const phone = String(fields.phone ?? '').trim()
      if (phone.length < 3 || phone.length > 40) throw new Error('Isi nomor kontak 3–40 karakter.')
      const update = { phone, ...(fields.nip !== undefined && { nip: normalizeNip(fields.nip) }) }
      await requireChanged(client.from('researchers').update(update).eq('id', researcher.id)
        .eq('profile_id', state.auth.user.id), 'Kontak tidak tersimpan. Periksa tautan akun periset.')
    },
    async uploadRpdImage(state, file, researcherId) {
      const staff = canManageRpd(state.role)
      const researcher = staff
        ? state.researchers.find(row => row.id === Number(researcherId))
        : state.role === 'researcher' ? state.researchers.find(row => row.profile_id === state.auth.user.id) : null
      if (!researcher) throw new Error('Pilih periset yang valid sebelum mengunggah gambar RPD.')
      const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
      if (Object.hasOwn(extensions, file.type)) file = await prepareImage(file)
      if (!Object.hasOwn(extensions, file.type) || file.size > 5 * 1024 * 1024) {
        throw new Error('Gambar harus JPG, PNG, atau WebP dan maksimal 5 MB.')
      }
      // Gambar unggahan PIC disimpan di foldernya sendiri; storage tidak mengizinkannya menulis ke folder periset.
      const ownerId = staff && !isPic(state.role) ? researcher.profile_id ?? state.auth.user.id : state.auth.user.id
      const path = ownerId + '/' + createRpdId() + '.' + extensions[file.type]
      const { data, error } = await client.storage.from('rpd-images').upload(path, file, {
        cacheControl: '3600', upsert: false, contentType: file.type,
      })
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      return data.path
    },
    async removeRpdImage(state, path) {
      if (!path || (!canManageResearchData(state.role) && !path.startsWith(state.auth.user.id + '/'))) {
        throw new Error('Gambar RPD tidak dapat dihapus oleh akun ini.')
      }
      const { error } = await client.storage.from('rpd-images').remove([path])
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
    },
    async getRpdImageUrl(path) {
      const { data, error } = await client.storage.from('rpd-images').createSignedUrl(path, 3600)
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      return data.signedUrl
    },
    async saveRpdRequest(state, input, id) {
      const staff = canManageRpd(state.role)
      if (!staff && state.role !== 'researcher') throw new Error('Peran ini tidak dapat membuat atau mengubah ajuan RPD.')
      const userId = state.auth.user.id
      const researcher = staff
        ? state.researchers.find(row => row.id === Number(input.researcher_id))
        : state.researchers.find(row => row.profile_id === userId)
      if (!researcher) throw new Error(staff ? 'Pilih periset yang valid.' : 'Akun belum ditautkan ke data periset.')
      const proposal = state.proposals.find(row => row.id === researcher.proposal_id)
      if (!proposal) throw new Error('Proposal untuk periset ini tidak tersedia.')
      const previous = id == null ? null : state.rpdRequests.find(request => request.id === id)
      if (id != null && (!previous || previous.researcher_id !== researcher.id)) {
        throw new Error('Ajuan RPD tidak ditemukan atau bukan milik akun ini.')
      }
      const items = normalizeRpdItems(input.items)
      const status = previous && previous.status !== 'DRAFT' ? 'PENDING' : input.status
      if (!['DRAFT', 'PENDING'].includes(status)) throw new Error('Status ajuan RPD tidak valid.')
      const row = { researcher_id: researcher.id, proposal_id: proposal.id, items, status }
      const table = client.from('rpd_requests')
      if (previous) {
        await requireChanged(table.update(row).eq('id', previous.id).eq('status', previous.status).eq('version', previous.version))
      } else {
        await result(table.insert(row))
      }
    },
    async deleteRpdRequest(state, id) {
      const request = state.rpdRequests.find(row => row.id === id)
      if (!['researcher', 'pic'].includes(state.role) || !request || request.created_by !== state.auth.user.id || request.status !== 'DRAFT') {
        throw new Error('Hanya draf RPD milik sendiri yang dapat dihapus.')
      }
      await requireChanged(client.from('rpd_requests').delete().eq('id', id).eq('status', 'DRAFT'))
    },
    async reviewRpdRequest(state, id, status, note, marks) {
      if (!canReviewRpd(state.role)) throw new Error('Hanya operator, admin, PIC, atau Kepala Pusat Riset yang dapat memverifikasi ajuan RPD.')
      const request = state.rpdRequests.find(row => row.id === id)
      if (!request || request.status !== 'PENDING') throw new Error('Ajuan RPD sudah berubah. Muat ulang lalu coba lagi.')
      if (!['APPROVED', 'REJECTED'].includes(status)) throw new Error('Keputusan verifikasi tidak valid.')
      const reviewer_note = String(note ?? '').trim()
      if (status === 'REJECTED' && !reviewer_note) throw new Error('Isi catatan jika menolak ajuan.')
      const changes = { status, reviewer_note }
      if (marks && Object.keys(marks).length) changes.items = applyRpdItemMarks(request.items, marks)
      const reviewedItems = changes.items ?? request.items
      if (status === 'APPROVED' && Array.isArray(reviewedItems) && !reviewedItems.some(isRpdItemPurchasable)) {
        throw new Error('Tandai minimal satu barang dapat dibeli sebelum menyetujui ajuan RPD.')
      }
      await requireChanged(client.from('rpd_requests').update(changes)
        .eq('id', id).eq('status', 'PENDING').eq('version', request.version))
    },
    // Simpan tanda barang (dapat dibeli, modal/bahan) tanpa memutuskan verifikasi.
    async saveRpdItemMarks(state, id, marks) {
      if (!canReviewRpd(state.role)) throw new Error('Hanya operator, admin, PIC, atau Kepala Pusat Riset yang dapat menandai barang RPD.')
      const request = state.rpdRequests.find(row => row.id === id)
      if (!request || request.status !== 'PENDING') throw new Error('Ajuan RPD sudah berubah. Muat ulang lalu coba lagi.')
      await requireChanged(client.from('rpd_requests').update({ items: applyRpdItemMarks(request.items, marks) })
        .eq('id', id).eq('status', 'PENDING').eq('version', request.version))
    },
    async saveSppdRequest(state, input, id) {
      const staff = canManageResearchData(state.role)
      if (!staff && state.role !== 'researcher') throw new Error('Peran ini tidak dapat membuat atau mengubah ajuan SPPD.')
      const previous = id == null ? null : (state.sppdRequests ?? []).find(request => request.id === id)
      if (id != null && !previous) throw new Error('Ajuan SPPD tidak ditemukan. Muat ulang lalu coba lagi.')
      const researcher = previous
        ? state.researchers.find(row => row.id === previous.researcher_id)
        : staff
          ? state.researchers.find(row => row.id === Number(input.researcher_id))
          : state.researchers.find(row => row.profile_id === state.auth.user.id)
      if (!researcher) throw new Error(staff ? 'Pilih periset yang valid.' : 'Akun belum ditautkan ke data periset.')
      if (!staff && researcher.profile_id !== state.auth.user.id) throw new Error('Ajuan SPPD ini bukan milik akun Anda.')
      if (!state.proposals.some(row => row.id === researcher.proposal_id)) throw new Error('Proposal untuk periset ini tidak tersedia.')
      const status = previous && previous.status !== 'DRAFT' ? 'PENDING' : input.status
      if (!['DRAFT', 'PENDING'].includes(status)) throw new Error('Status ajuan SPPD tidak valid.')
      const fields = { ...normalizeSppdInput(input), status }
      const table = client.from('sppd_requests')
      if (previous) {
        await requireChanged(table.update(fields).eq('id', previous.id).eq('status', previous.status).eq('version', previous.version))
      } else {
        await result(table.insert({ researcher_id: researcher.id, proposal_id: researcher.proposal_id, ...fields }))
      }
    },
    async deleteSppdRequest(state, id) {
      const request = (state.sppdRequests ?? []).find(row => row.id === id)
      if (!request || request.status !== 'DRAFT' || request.created_by !== state.auth.user.id) {
        throw new Error('Hanya draf SPPD yang Anda buat sendiri yang dapat dihapus.')
      }
      await requireChanged(client.from('sppd_requests').delete().eq('id', id).eq('status', 'DRAFT'))
    },
    async reviewSppdRequest(state, id, status, note) {
      if (!canReviewSppd(state.role)) throw new Error('Hanya operator, admin, PIC, atau Kepala Pusat Riset yang dapat memverifikasi ajuan SPPD.')
      const request = (state.sppdRequests ?? []).find(row => row.id === id)
      if (request && !canManageResearchData(state.role) && !reviewsResearcher(state, request.researcher_id)) {
        throw new Error('PIC dan Kepala Pusat Riset hanya dapat memverifikasi ajuan SPPD periset di pusat risetnya.')
      }
      if (!request || request.status !== 'PENDING') throw new Error('Ajuan SPPD sudah berubah. Muat ulang lalu coba lagi.')
      if (!['APPROVED', 'REJECTED'].includes(status)) throw new Error('Keputusan verifikasi tidak valid.')
      const reviewer_note = String(note ?? '').trim()
      if (status === 'REJECTED' && !reviewer_note) throw new Error('Isi catatan jika mengembalikan ajuan.')
      await requireChanged(client.from('sppd_requests').update({ status, reviewer_note })
        .eq('id', id).eq('status', 'PENDING').eq('version', request.version))
    },
    async updateRpdSignatureStatus(state, requestId, changes) {
      if (!canManageRpdSignatures(state.role)) throw new Error('Hanya operator, Tim Keuangan, atau admin yang dapat mencatat tanda tangan RPD.')
      const id = Number(requestId)
      if (!Number.isSafeInteger(id) || id <= 0 || !state.rpdRequests.some(row => row.id === id && row.status === 'APPROVED')) {
        throw new Error('Status tanda tangan hanya dapat dicatat untuk RPD yang sudah disetujui.')
      }
      const previous = (state.rpdSignatureStatuses ?? []).find(row => row.rpd_request_id === id)
      const next = {
        head_signed: Boolean(changes.head_signed ?? previous?.head_signed ?? false),
        leader_signed: Boolean(changes.leader_signed ?? previous?.leader_signed ?? false),
      }
      const table = client.from('rpd_signature_status')
      const query = previous
        ? table.update(next).eq('rpd_request_id', id).eq('version', previous.version)
        : table.insert({ rpd_request_id: id, ...next })
      const row = await result(query.select('rpd_request_id').maybeSingle())
      if (!row) throw new Error('Status tanda tangan sudah berubah atau Anda tidak memiliki akses. Muat ulang lalu coba lagi.')
    },
    async uploadRpdSignedDocument(state, requestId, file) {
      if (!canUploadRpdSignedDocuments(state.role)) throw new Error('Dokumen RPD bertanda tangan hanya dapat diunggah oleh pengelola atau periset pemilik RPD.')
      const id = Number(requestId)
      if (!Number.isSafeInteger(id) || id <= 0 || !state.rpdRequests.some(row => row.id === id && row.status === 'APPROVED')) {
        throw new Error('Dokumen bertanda tangan hanya dapat diunggah untuk RPD yang sudah disetujui.')
      }
      file = await prepareImage(file)
      const extension = validatePurchaseDocument(file)
      const path = state.auth.user.id + '/' + createRpdId() + '.' + extension
      const bucket = client.storage.from('rpd-signed-documents')
      const { data, error } = await bucket.upload(path, file, { cacheControl: '3600', upsert: false, contentType: file.type })
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      try {
        await result(client.from('rpd_signed_documents').insert({
          rpd_request_id: id, storage_path: data.path, original_name: file.name, mime_type: file.type, size_bytes: file.size,
        }))
      } catch (insertError) {
        await bucket.remove([data.path])
        throw insertError
      }
      return data.path
    },
    async removeRpdSignedDocument(state, documentId) {
      if (!canUploadRpdSignedDocuments(state.role)) throw new Error('Dokumen RPD bertanda tangan hanya dapat dihapus oleh pengelola atau periset pengunggahnya.')
      const document = (state.rpdSignedDocuments ?? []).find(row => row.id === Number(documentId))
      if (!document) throw new Error('Dokumen RPD bertanda tangan tidak ditemukan.')
      if (!canManageRpdSignatures(state.role) && document.created_by !== state.auth.user.id) throw new Error('Periset hanya dapat menghapus dokumen yang diunggahnya sendiri.')
      await requireChanged(client.from('rpd_signed_documents').delete().eq('id', document.id),
        'Dokumen tidak dapat dihapus. Hanya pengunggah atau admin yang dapat menghapusnya.')
      const { error } = await client.storage.from('rpd-signed-documents').remove([document.storage_path])
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
    },
    async getRpdSignedDocumentUrl(path) {
      const { data, error } = await client.storage.from('rpd-signed-documents').createSignedUrl(path, 3600)
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      return data.signedUrl
    },
    async saveSppdRealization(state, requestId, values, submit = false) {
      if (!canManageSppdRekap(state.role)) throw new Error('Hanya operator, Tim Keuangan, atau admin yang dapat mengisi realisasi SPPD.')
      const id = Number(requestId)
      if (!(state.sppdRequests ?? []).some(row => row.id === id && row.status === 'APPROVED')) throw new Error('Realisasi hanya dapat diisi untuk SPPD yang sudah disetujui.')
      const realization = (state.sppdRealizations ?? []).find(row => row.sppd_request_id === id)
      if (realization && ['PENDING', 'APPROVED'].includes(realization.status)) throw new Error('Realisasi SPPD ini sedang diverifikasi atau sudah disetujui dan tidak dapat diubah.')
      const p_values = normalizeRealizationInput(values)
      await result(client.rpc('save_sppd_realization', { p_sppd_request_id: id, p_values, p_submit: Boolean(submit), p_version: realization?.version ?? null }))
    },
    async withdrawSppdRealization(state, requestId) {
      if (!canManageSppdRekap(state.role)) throw new Error('Hanya operator, Tim Keuangan, atau admin yang dapat menarik realisasi SPPD.')
      const realization = (state.sppdRealizations ?? []).find(row => row.sppd_request_id === Number(requestId))
      if (realization?.status !== 'PENDING') throw new Error('Hanya realisasi yang menunggu verifikasi yang dapat ditarik kembali.')
      await result(client.rpc('withdraw_sppd_realization', { p_sppd_request_id: realization.sppd_request_id, p_version: realization.version }))
    },
    async uploadSppdDocument(state, requestId, type, file) {
      if (!canManageSppdRekap(state.role)) throw new Error('Hanya operator, Tim Keuangan, atau admin yang dapat mengunggah dokumen SPPD.')
      const id = Number(requestId)
      if (!(state.sppdRequests ?? []).some(row => row.id === id && row.status === 'APPROVED')) throw new Error('Dokumen hanya dapat diunggah untuk SPPD yang sudah disetujui.')
      if (!Object.hasOwn(SPPD_DOCUMENT_TYPES, type)) throw new Error('Pilih jenis dokumen SPPD.')
      file = await prepareImage(file)
      const extension = validatePurchaseDocument(file)
      const path = state.auth.user.id + '/' + createRpdId() + '.' + extension
      const bucket = client.storage.from('sppd-documents')
      const { data, error } = await bucket.upload(path, file, { cacheControl: '3600', upsert: false, contentType: file.type })
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      try {
        await result(client.from('sppd_documents').insert({
          sppd_request_id: id, document_type: type, storage_path: data.path, original_name: file.name, mime_type: file.type, size_bytes: file.size,
        }))
      } catch (insertError) {
        await bucket.remove([data.path])
        throw insertError
      }
      return data.path
    },
    async removeSppdDocument(state, documentId) {
      if (!canManageSppdRekap(state.role)) throw new Error('Hanya operator, Tim Keuangan, atau admin yang dapat menghapus dokumen SPPD.')
      const document = (state.sppdDocuments ?? []).find(row => row.id === Number(documentId))
      if (!document) throw new Error('Dokumen SPPD tidak ditemukan.')
      await requireChanged(client.from('sppd_documents').delete().eq('id', document.id),
        'Dokumen tidak dapat dihapus. Hanya pengunggah atau admin yang dapat menghapusnya, dan hanya sebelum realisasi diajukan.')
      const { error } = await client.storage.from('sppd-documents').remove([document.storage_path])
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
    },
    async getSppdDocumentUrl(path) {
      const { data, error } = await client.storage.from('sppd-documents').createSignedUrl(path, 3600)
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      return data.signedUrl
    },
    async setRpdAdminFee(state, requestId, value) {
      if (!canManagePurchases(state.role)) throw new Error('Hanya operator, admin, atau PIC pusat riset yang dapat mengisi biaya admin.')
      const id = Number(requestId)
      if (!state.rpdRequests.some(row => row.id === id && row.status === 'APPROVED')) throw new Error('Biaya admin hanya dapat diisi untuk ajuan RPD yang disetujui.')
      const { data, error } = await client.rpc('set_rpd_admin_fee', { p_request_id: id, p_amount: parseRpdAdminFee(value) })
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      return data == null ? null : Number(data)
    },
    // Catat atau ubah satu pembayaran (checkout): barang yang dipilih menjadi Sudah Dibeli, barang yang dikeluarkan kembali ke Akan Dibeli.
    async savePurchasePayment(state, input) {
      if (!canManagePurchases(state.role)) throw new Error('Hanya operator, admin, atau PIC pusat riset yang dapat mencatat pembayaran.')
      const requestId = Number(input.requestId)
      if (!state.rpdRequests.some(row => row.id === requestId && row.status === 'APPROVED')) throw new Error('Pembayaran hanya dapat dicatat untuk ajuan RPD yang disetujui.')
      const previous = input.paymentId == null ? null : (state.purchasePayments ?? []).find(row => row.id === Number(input.paymentId))
      if (input.paymentId != null && (!previous || previous.rpd_request_id !== requestId)) throw new Error('Pembayaran tidak ditemukan.')
      const ids = new Set(state.purchaseItems.filter(row => row.rpd_request_id === requestId).map(row => row.id))
      if ((input.items ?? []).some(entry => !ids.has(Number(entry.id)))) throw new Error('Barang pembayaran harus berasal dari ajuan RPD ini.')
      const { data, error } = await client.rpc('save_purchase_payment', {
        p_payment_id: previous?.id ?? null, p_request_id: requestId, p_version: previous?.version ?? null, ...normalizePaymentInput(input),
      })
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      return Number(data)
    },
    async deletePurchasePayment(state, id) {
      if (!canManagePurchases(state.role)) throw new Error('Hanya operator, admin, atau PIC pusat riset yang dapat menghapus pembayaran.')
      const previous = (state.purchasePayments ?? []).find(row => row.id === Number(id))
      if (!previous) throw new Error('Pembayaran tidak ditemukan.')
      const { error } = await client.rpc('delete_purchase_payment', { p_payment_id: previous.id, p_version: previous.version })
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
    },
    async saveKwitansiSettings(state, input) {
      if (!hasFullAccess(state.role)) throw new Error('Hanya pengelola yang dapat mengubah Pengaturan Kwitansi.')
      if (!state.kwitansiSettings?.available) throw new Error('Pengaturan Kwitansi belum tersedia. Terapkan migrasi 202612310001_purchase_payments.sql.')
      const { data, error } = await client.rpc('save_kwitansi_settings', { p_value: cleanKwitansiSettings(input), p_version: state.kwitansiSettings.version })
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      return Number(data)
    },
    async syncPurchaseItemsFromRpdRequest(state, requestId) {
      if (!canManagePurchases(state.role)) throw new Error('Hanya operator, admin, atau PIC pusat riset yang dapat mengelola rekap pembelian.')
      const id = Number(requestId)
      if (!Number.isSafeInteger(id) || id <= 0 || !state.rpdRequests.some(row => row.id === id && row.status === 'APPROVED')) {
        throw new Error('Pilih ajuan RPD yang sudah disetujui.')
      }
      const { data, error } = await client.rpc('sync_purchase_items_for_request', { p_request_id: id })
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      return Number(data ?? 0)
    },
    async updatePurchaseStatus(state, id, status) {
      if (!canManagePurchases(state.role)) throw new Error('Hanya operator, admin, atau PIC pusat riset yang dapat mengubah status pembelian.')
      if (!['BELUM_DIBELI', 'SUDAH_DIBELI', 'DIBATALKAN'].includes(status)) throw new Error('Status pembelian tidak valid.')
      const previous = state.purchaseItems.find(row => row.id === Number(id))
      if (!previous) throw new Error('Barang pembelian tidak ditemukan.')
      await requireChanged(client.from('purchase_items').update({ status })
        .eq('id', previous.id).eq('status', previous.status).eq('version', previous.version))
    },
    // Barang sudah dibeli ditandai dibatalkan penjual: riwayat dicatat, invoicenya ikut pindah, barang kembali ke Akan Dibeli.
    async cancelPurchaseBySeller(state, id, note) {
      if (!canManagePurchases(state.role)) throw new Error('Hanya operator, admin, atau PIC pusat riset yang dapat mengubah status pembelian.')
      const previous = state.purchaseItems.find(row => row.id === Number(id))
      if (!previous) throw new Error('Barang pembelian tidak ditemukan.')
      if (previous.status !== 'SUDAH_DIBELI') throw new Error('Hanya barang yang sudah dibeli yang dapat ditandai dibatalkan penjual.')
      const { data, error } = await client.rpc('cancel_purchase_by_seller', {
        p_purchase_item_id: previous.id, p_version: previous.version, p_note: cleanCancellationNote(note),
      })
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      return Number(data)
    },
    async uploadPurchaseDocument(state, purchaseItemId, documentType, file, cancellationId = null) {
      if (!canManagePurchases(state.role)) throw new Error('Hanya operator, admin, atau PIC pusat riset yang dapat mengunggah dokumen pembelian.')
      if (!['INVOICE', 'TANDA_TERIMA'].includes(documentType)) throw new Error('Pilih jenis dokumen yang valid.')
      if (!state.purchaseItems.some(row => row.id === Number(purchaseItemId))) throw new Error('Barang pembelian tidak ditemukan.')
      if (cancellationId != null && (documentType !== 'INVOICE' || !(state.purchaseCancellations ?? [])
        .some(row => row.id === Number(cancellationId) && row.purchase_item_id === Number(purchaseItemId)))) {
        throw new Error('Pembatalan barang tidak ditemukan.')
      }
      file = await prepareImage(file)
      const extension = validatePurchaseDocument(file)
      // Google Drive bila sudah dipasang; bila belum, Supabase Storage seperti sebelumnya.
      const form = new FormData()
      form.append('action', 'upload')
      form.append('purchase_item_id', String(Number(purchaseItemId)))
      form.append('document_type', documentType)
      if (cancellationId != null) form.append('cancellation_id', String(Number(cancellationId)))
      form.append('file', file, file.name)
      const drive = await invokeDrive(client, form)
      if (!drive.unavailable) return drive.data?.drive_url ?? null
      const path = state.auth.user.id + '/' + createRpdId() + '.' + extension
      const { data, error } = await client.storage.from('purchase-documents').upload(path, file, {
        cacheControl: '3600', upsert: false, contentType: file.type,
      })
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      try {
        await result(client.from('purchase_documents').insert({
          purchase_item_id: Number(purchaseItemId),
          ...(cancellationId != null ? { cancellation_id: Number(cancellationId) } : {}),
          document_type: documentType,
          storage_path: data.path,
          original_name: file.name,
          mime_type: file.type,
          size_bytes: file.size,
        }))
      } catch (insertError) {
        await client.storage.from('purchase-documents').remove([data.path])
        throw insertError
      }
      return data.path
    },
    async removePurchaseDocument(state, id) {
      if (!canManagePurchases(state.role)) throw new Error('Hanya operator, admin, atau PIC pusat riset yang dapat menghapus dokumen pembelian.')
      const document = state.purchaseDocuments.find(row => row.id === Number(id))
      if (!document) throw new Error('Dokumen pembelian tidak ditemukan.')
      if (document.storage_provider === 'drive') {
        const drive = await invokeDrive(client, { action: 'remove', document_id: document.id })
        if (drive.unavailable) throw new Error('Google Drive sedang tidak tersedia, jadi dokumen ini belum dapat dihapus.')
        return
      }
      await requireChanged(client.from('purchase_documents').delete().eq('id', document.id))
      const { error } = await client.storage.from('purchase-documents').remove([document.storage_path])
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
    },
    // Dokumen Drive dibuka lewat Edge Function, jadi akun yang berhak di aplikasi tidak perlu menjadi anggota Shared Drive.
    async downloadPurchaseDocument(document) {
      const drive = await invokeDrive(client, { action: 'download', document_id: Number(document.id) })
      if (drive.unavailable) throw new Error('Google Drive sedang tidak tersedia. Coba lagi beberapa saat.')
      return new Blob([drive.data], { type: document.mime_type || 'application/octet-stream' })
    },
    // Menyimpan (atau menimpa) Kwitansi & Rekap di folder RPD-nya. null bila Drive belum dipasang.
    async saveKwitansiToDrive(state, requestId, fileName, blob) {
      if (!canManagePurchases(state.role)) return null
      const form = new FormData()
      form.append('action', 'save_kwitansi')
      form.append('rpd_request_id', String(Number(requestId)))
      form.append('file_name', fileName)
      form.append('file', new File([blob], fileName, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const drive = await invokeDrive(client, form)
      return drive.unavailable ? null : drive.data?.drive_url ?? null
    },
    async driveStatus(state) {
      if (!hasFullAccess(state.role)) throw new Error('Hanya akun berakses penuh yang dapat mengatur Google Drive.')
      const drive = await invokeDrive(client, { action: 'status' })
      return drive.unavailable ? { deployed: false, configured: false } : { deployed: true, ...drive.data }
    },
    // Memindahkan dokumen lama dari Supabase Storage ke Drive, beberapa dokumen per panggilan.
    async migrateDriveDocuments(state, after = 0) {
      if (!hasFullAccess(state.role)) throw new Error('Hanya akun berakses penuh yang dapat memindahkan dokumen ke Google Drive.')
      const drive = await invokeDrive(client, { action: 'migrate', after: Number(after) || 0, limit: 5 })
      if (drive.unavailable) throw new Error('Google Drive belum dipasang.')
      return drive.data
    },
    async getPurchaseDocumentUrl(path) {
      const { data, error } = await client.storage.from('purchase-documents').createSignedUrl(path, 3600)
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      return data.signedUrl
    },
    async saveResearcher(state, input, id) {
      if (!canManageResearchers(state.role)) throw new Error('Peran ini tidak dapat mengubah data periset.')
      const name = input.name.trim()
      if (!name) throw new Error('Isi nama periset.')
      const pusat_riset_id = Number(input.pusat_riset_id)
      if (!state.centers.some(center => center.id === pusat_riset_id)) throw new Error('Pilih pusat riset yang valid.')
      requireResearcherManager(state, pusat_riset_id)
      const proposal_id = Number(input.proposal_id)
      const proposal = state.proposals.find(proposal => proposal.id === proposal_id)
      if (!proposal) throw new Error('Pilih proposal yang valid.')
      if (proposal.pusat_riset_ids?.length && !proposal.pusat_riset_ids.includes(pusat_riset_id)) throw new Error('Pilih pusat riset yang didanai proposal ini.')
      const pagu = Number(input.pagu)
      if (!String(input.pagu ?? '').trim() || !Number.isSafeInteger(pagu) || pagu < 0) throw new Error('Isi pagu anggaran yang valid.')
      const allowance = researcherAllowance(proposal, state.researchers, id)
      if (pagu > allowance) throw new Error('Pagu anggaran melebihi sisa pagu proposal: ' + rupiah(allowance) + '.')
      const tim_program_id = input.tim_program_id === undefined ? undefined : input.tim_program_id || null
      if (tim_program_id && !state.timProgramPeople?.some(person => person.id === tim_program_id)) throw new Error('Data Tim Program yang dipilih tidak ditemukan. Muat ulang halaman.')
      const kode = input.kode === undefined ? undefined : normalizeKode(input.kode, 'Kode periset', 40)
      const row = { name, pusat_riset_id, proposal_id, pagu, ...(input.nip !== undefined && { nip: normalizeNip(input.nip) }), ...(tim_program_id !== undefined && { tim_program_id }), ...(kode !== undefined && { kode }) }
      const table = client.from('researchers')
      if (id) {
        const previous = state.researchers.find(researcher => researcher.id === id)
        if (!previous) throw new Error('Data periset tidak ditemukan.')
        requireResearcherManager(state, previous.pusat_riset_id)
        const query = table.update(row).eq('id', id).eq('name', previous.name).eq('proposal_id', previous.proposal_id).eq('pagu', previous.pagu)
        await requireChanged(previous.pusat_riset_id === null
          ? query.is('pusat_riset_id', null)
          : query.eq('pusat_riset_id', previous.pusat_riset_id))
      } else await result(table.insert(row))
    },
    async listAccounts(state) {
      if (!canManageAccounts(state.role)) throw new Error('Peran ini tidak dapat mengelola akun.')
      const { data, error } = await client.rpc('list_accounts')
      if (error) {
        if (['PGRST202', '42883'].includes(error.code)) throw new Error('Fitur Kelola Akun belum dipasang. Jalankan migrasi 202612280002_full_access_roles_and_accounts.sql.')
        throw Object.assign(new Error(error.message), { code: error.code })
      }
      return (data ?? []).map(mapAccount)
    },
    async saveAccount(state, accountId, input) {
      if (!canManageAccounts(state.role)) throw new Error('Peran ini tidak dapat mengelola akun.')
      if (!accountId) throw new Error('Pilih akun yang akan diatur.')
      if (accountId === state.auth.user.id) throw new Error('Role akun Anda sendiri tidak dapat diubah.')
      const values = normalizeAccountInput(input)
      if (values.researcher_id !== null) {
        const researcher = state.researchers.find(row => row.id === values.researcher_id)
        if (!researcher) throw new Error('Data periset yang dipilih tidak ditemukan. Muat ulang halaman.')
        if (researcher.profile_id && researcher.profile_id !== accountId) throw new Error('Data periset ini sudah ditautkan ke akun lain.')
      }
      await result(client.rpc('set_account_role', { p_user: accountId, p_role: values.role,
        p_display_name: values.display_name, p_researcher_id: values.researcher_id, p_pusat_riset_id: values.pusat_riset_id }))
    },
    async createAccount(state, input) {
      if (!canManageAccounts(state.role)) throw new Error('Peran ini tidak dapat mengelola akun.')
      const values = normalizeNewAccountInput(input, minPasswordLength)
      if (values.researcher_id !== null) {
        const researcher = state.researchers.find(row => row.id === values.researcher_id)
        if (!researcher) throw new Error('Data periset yang dipilih tidak ditemukan. Muat ulang halaman.')
        if (researcher.profile_id) throw new Error('Data periset ini sudah ditautkan ke akun lain.')
      }
      const { data, error } = await client.functions.invoke('create-account', { method: 'POST', body: values })
      if (error) {
        const body = await error.context?.json?.().catch(() => null)
        throw new Error(body?.error ?? 'Akun gagal dibuat. Pastikan Edge Function create-account sudah dipasang.')
      }
      return data
    },
    async resetAccountPassword(state, accountId, password) {
      if (!canManageAccounts(state.role)) throw new Error('Peran ini tidak dapat mengelola akun.')
      if (!accountId) throw new Error('Pilih akun yang akan diatur ulang kata sandinya.')
      if (accountId === state.auth.user.id) throw new Error('Ganti kata sandi akun Anda sendiri di Pengaturan → Password.')
      const value = String(password ?? '')
      if (value.length < minPasswordLength) throw new Error(`Kata sandi baru minimal ${minPasswordLength} karakter.`)
      if (value.length > 72) throw new Error('Kata sandi baru maksimal 72 karakter.')
      const { data, error } = await client.functions.invoke('create-account', { method: 'POST', body: { action: 'reset_password', user_id: accountId, password: value } })
      if (error) {
        const body = await error.context?.json?.().catch(() => null)
        throw new Error(body?.error ?? 'Kata sandi gagal diatur ulang. Pastikan Edge Function create-account versi terbaru sudah dipasang.')
      }
      return data
    },
    async setAccountDisabled(state, accountId, disabled) {
      if (!canManageAccounts(state.role)) throw new Error('Peran ini tidak dapat mengelola akun.')
      if (!accountId) throw new Error('Pilih akun yang akan diatur.')
      if (accountId === state.auth.user.id) throw new Error('Akun Anda sendiri tidak dapat dinonaktifkan. Minta akun berakses penuh lain.')
      const { data, error } = await client.functions.invoke('create-account', { method: 'POST', body: { action: 'set_disabled', user_id: accountId, disabled: Boolean(disabled) } })
      if (error) {
        const body = await error.context?.json?.().catch(() => null)
        throw new Error(body?.error ?? 'Status akun gagal diubah. Pastikan Edge Function create-account versi terbaru sudah dipasang.')
      }
      return data
    },
    async syncTimProgram(state) {
      requireOperator(state)
      const { data, error } = await client.functions.invoke('sync-tim-program', { method: 'POST' })
      if (error) {
        const body = await error.context?.json?.().catch(() => null)
        throw new Error(body?.error ?? 'Sinkron Tim Program gagal. Pastikan Edge Function sync-tim-program sudah dipasang.')
      }
      return data
    },
    async deleteResearcher(state, id) {
      const researcher = state.researchers?.find(row => row.id === id)
      requireResearcherManager(state, researcher?.pusat_riset_id)
      const name = researcher?.name
      const blockers = researcherDeleteBlockers(state, id)
      if (blockers.length) throw new Error(researcherDeleteMessage(name, blockers))
      try {
        await requireChanged(client.from('researchers').delete().eq('id', id))
      } catch (error) {
        // Records this account cannot see (or added meanwhile) can still block the delete in the database.
        if (error.code === '23503') throw new Error(researcherDeleteMessage(name, []))
        throw error
      }
    },
    async saveProposal(state, input, id) {
      requireOperator(state)
      const contract_number = input.contract_number?.trim()
      const scheme = input.scheme?.trim()
      const period = input.period.trim()
      const program_project_id = input.program_project_id?.trim() || null
      const { type, proposal_status } = input
      const centerInput = input.pusat_riset_ids ?? (input.pusat_riset_id === undefined ? undefined : [input.pusat_riset_id])
      const pusat_riset_ids = centerInput === undefined ? undefined : [...new Set([centerInput].flat().filter(value => String(value ?? '').trim()).map(Number))]
      if (contract_number !== undefined && (!contract_number || contract_number.length > 120)) throw new Error('Isi nomor kontrak (maksimal 120 karakter).')
      if (scheme?.length > 120 || period.length > 80) throw new Error('Skema atau periode terlalu panjang.')
      if (program_project_id?.length > 120) throw new Error('ID proyek Tim Program maksimal 120 karakter.')
      if (!Object.hasOwn(types, type) || !Object.hasOwn(proposalStatuses, proposal_status)) throw new Error('Pilih jenis dan status proposal yang valid.')
      if (pusat_riset_ids !== undefined && !pusat_riset_ids.length) throw new Error('Pilih minimal satu pusat riset.')
      if (pusat_riset_ids?.some(centerId => !state.centers.some(center => center.id === centerId))) throw new Error('Pilih pusat riset yang valid.')
      const row = { ...proposalPayload(state, { ...input, program_project_id }, id), period: period || null, type, proposal_status,
        ...(contract_number !== undefined && { contract_number }),
        ...(scheme !== undefined && { scheme: scheme || null }),
        ...(pusat_riset_ids !== undefined && { pusat_riset_ids, pusat_riset_id: pusat_riset_ids[0] }) }
      const table = client.from('periset')
      try {
        if (id) {
          const previous = state.proposals.find(p => p.id === id)
          const query = table.update(row).eq('id', id).eq('title', previous.title)
            .eq('researcher_name', previous.researcher_name).eq('total_fund', previous.total_fund)
          await requireChanged(previous.pusat_riset_id === null
            ? query.is('pusat_riset_id', null)
            : query.eq('pusat_riset_id', previous.pusat_riset_id))
        } else await result(table.insert(row))
      } catch (error) {
        if (error.code === '23503' && /periset_jenis_anggaran_fkey/.test(error.message)) {
          throw new Error('Jenis anggaran ' + row.funding_source + ' tidak tersedia di TA ' + row.fiscal_year + '. Tambahkan di Manajemen Riset → Jenis Anggaran atau pilih jenis lain.')
        }
        throw error
      }
    },
    async saveFundingType(state, input, id) {
      requireOperator(state)
      if (!state.fundingTypes) throw new Error('Fitur Jenis Anggaran belum dipasang. Jalankan migrasi 202612290003_jenis_anggaran.sql.')
      const values = normalizeFundingTypeInput(input)
      if (id) {
        const previous = state.fundingTypes.find(type => type.id === id)
        if (!previous) throw new Error('Jenis anggaran tidak ditemukan. Muat ulang halaman.')
        if (values.kode !== previous.kode || values.fiscal_year !== previous.fiscal_year) throw new Error('Kode dan tahun jenis anggaran tidak dapat diubah. Tambahkan jenis baru bila perlu.')
        await requireChanged(client.from('jenis_anggaran').update({ nama: values.nama }).eq('id', id))
        return
      }
      if (state.fundingTypes.some(type => type.fiscal_year === values.fiscal_year && type.kode === values.kode)) {
        throw new Error('Jenis anggaran ' + values.kode + ' sudah ada di TA ' + values.fiscal_year + '.')
      }
      try {
        await result(client.from('jenis_anggaran').insert(values))
      } catch (error) {
        if (error.code === '23505') throw new Error('Jenis anggaran ' + values.kode + ' sudah ada di TA ' + values.fiscal_year + '.')
        throw error
      }
    },
    async deleteFundingType(state, id) {
      requireOperator(state)
      const type = state.fundingTypes?.find(row => row.id === id)
      if (!type) throw new Error('Jenis anggaran tidak ditemukan. Muat ulang halaman.')
      const used = fundingTypeUsage(state, type)
      const inUse = () => new Error('Jenis anggaran ' + type.kode + ' masih dipakai ' + (used || 'beberapa') + ' proposal di TA ' + type.fiscal_year + '. Ganti jenis anggaran proposal itu dulu.')
      if (used) throw inUse()
      try {
        await requireChanged(client.from('jenis_anggaran').delete().eq('id', id))
      } catch (error) {
        if (error.code === '23503') throw inUse()
        throw error
      }
    },
    async copyFundingTypes(state, fromYear, toYear) {
      requireOperator(state)
      if (!state.fundingTypes) throw new Error('Fitur Jenis Anggaran belum dipasang. Jalankan migrasi 202612290003_jenis_anggaran.sql.')
      const rows = missingFundingTypes(state, fromYear, toYear).map(({ kode, nama }) => normalizeFundingTypeInput({ fiscal_year: toYear, kode, nama }))
      if (!rows.length) throw new Error('Semua jenis anggaran TA ' + fromYear + ' sudah ada di TA ' + toYear + '.')
      try {
        await result(client.from('jenis_anggaran').insert(rows))
      } catch (error) {
        if (error.code === '23505') throw new Error('Sebagian jenis anggaran sudah ditambahkan di TA ' + toYear + '. Muat ulang halaman lalu coba lagi.')
        throw error
      }
      return rows.length
    },
    async deleteProposal(state, id) {
      requireOperator(state)
      if (state.researchers.some(row => row.proposal_id === id)) throw new Error('Proposal masih digunakan oleh periset dan tidak dapat dihapus.')
      if (state.transactions.some(row => row.proposal_id === id)) throw new Error('Proposal masih memiliki transaksi dan tidak dapat dihapus.')
      try {
        await requireChanged(client.from('periset').delete().eq('id', id))
      } catch (error) {
        if (error.code === '23503') throw new Error('Proposal masih digunakan oleh periset atau transaksi dan tidak dapat dihapus.')
        throw error
      }
    },
    async saveCenter(state, input, id) {
      requireOperator(state)
      const fields = typeof input === 'string' ? { name: input } : input
      const name = String(fields.name ?? '').trim()
      if (!name || name.length > 120) throw new Error('Isi nama pusat riset (maksimal 120 karakter).')
      const row = { name }
      if (typeof input !== 'string' && fields.kode !== undefined) row.kode = normalizeKode(fields.kode, 'Kode pusat riset', 30)
      // Signature details are optional; a plain name keeps the existing columns untouched.
      if (typeof input !== 'string') {
        const { head_name, head_nip, head_title, head_rank, signature_city } = normalizeKapusFields(fields)
        Object.assign(row, { head_name, head_nip, signature_city })
        // Jabatan, pangkat, dan akun kepala hanya diubah bila form mengirimnya (kolom dari migrasi 202612300004).
        if (fields.head_title !== undefined) row.head_title = head_title
        if (fields.head_rank !== undefined) row.head_rank = head_rank
        if (fields.head_profile_id !== undefined) {
          const headId = String(fields.head_profile_id ?? '').trim() || null
          if (headId && !(state.kapusAccounts ?? []).some(account => account.id === headId)) throw new Error('Pilih akun Ketua Divisi yang valid sebagai Kepala Pusat Riset.')
          if (headId && state.centers.some(center => center.head_profile_id === headId && center.id !== id)) throw new Error('Akun itu sudah menjadi Kepala Pusat Riset lain. Lepaskan dulu dari pusat riset tersebut.')
          row.head_profile_id = headId
        }
      }
      try {
        if (id) {
          await requireChanged(client.from('pusat_riset').update(row).eq('id', id))
          return id
        }
        const inserted = await result(client.from('pusat_riset').insert(row).select('id').single())
        return Number(inserted.id)
      } catch (error) {
        if (error.code === '23505') throw new Error(/pusat_riset_kode_unique/.test(error.message) ? 'Kode pusat riset ' + row.kode + ' sudah dipakai pusat riset lain.' : 'Nama pusat riset sudah digunakan.')
        throw error
      }
    },
    // Ketua Divisi mengisi profilnya sebagai Kepala Pusat Riset: pusat riset yang dipimpin, data TTD RPD, dan kontak.
    async saveKapusProfile(state, input) {
      if (state.role !== 'kapus') throw new Error('Hanya akun Kepala Pusat Riset yang dapat mengisi profil Kepala Pusat Riset.')
      const userId = state.auth.user.id
      // Pusat riset Kapus diatur administrator di Kelola Akun; Kapus hanya mengisi data penanda tangannya.
      const center = ownKapusCenter(state.centers, userId)
      if (!center) throw new Error('Akun belum ditautkan ke pusat riset. Minta administrator mengaturnya di Kelola Akun.')
      const fields = normalizeKapusFields(input)
      if (!fields.head_name || !fields.head_nip) throw new Error('Isi nama lengkap beserta gelar dan NIP untuk tanda tangan RPD.')
      const contact = normalizeContact(input)
      await requireChanged(client.from('pusat_riset').update(fields).eq('id', center.id).eq('head_profile_id', userId))
      await requireChanged(client.from('profiles').update(contact).eq('id', userId))
    },
    async deleteCenter(state, id) {
      requireOperator(state)
      const message = 'Pusat riset masih digunakan oleh periset atau proposal dan tidak dapat dihapus.'
      if (state.researchers.some(row => row.pusat_riset_id === id) || state.proposals.some(row => row.centerIds.includes(id))) throw new Error(message)
      try {
        await requireChanged(client.from('pusat_riset').delete().eq('id', id))
      } catch (error) {
        if (error.code === '23503') throw new Error(message)
        throw error
      }
    },
    async saveTransaction(state, input, id, status) {
      const previous = state.transactions.find(t => t.id === id)
      const debit = isDebit(input)
      const researcher = debit ? null : state.researchers.find(row => row.id === Number(input.researcher_id))
      const legacy = previous?.researcher_id === null && !isDebit(previous) && !input.researcher_id
      if (!debit && !researcher && !legacy) throw new Error('Pilih periset untuk transaksi.')
      if (previous?.proposal_id != null && researcher && researcher.proposal_id !== previous.proposal_id) {
        throw new Error('Pilih periset dari proposal transaksi ini.')
      }
      const proposal = state.proposals.find(p => p.id === (previous?.proposal_id ?? researcher?.proposal_id))
      const { transactions: [saved] } = saveTransaction(state, proposal, input, id, status, state.role)
      const { budget_item_id, jenis_belanja, transaction_date, description, amount, recipient_name, spj_link, transaction_number, transaction_kind, procurement_method, proposed_by } = saved
      const row = { budget_item_id, transaction_date, description, amount, recipient_name, spj_link, transaction_number, transaction_kind, procurement_method, proposed_by, status,
        researcher_id: researcher?.id ?? null, ...(jenis_belanja && { jenis_belanja }) }
      const table = client.from('transactions')
      if (id) {
        const query = table.update(previous.proposal_id === saved.proposal_id ? row : { ...row, periset_id: saved.proposal_id })
          .eq('id', id).eq('status', previous.status)
        await requireChanged(previous.researcher_id === null
          ? query.is('researcher_id', null)
          : query.eq('researcher_id', previous.researcher_id))
      } else await result(table.insert({ ...row, periset_id: saved.proposal_id }))
    },
    async deleteTransaction(id) {
      await requireChanged(client.from('transactions').delete().eq('id', id).neq('status', 'APPROVED'))
    },
    async reviewTransaction(state, id, status, note) {
      const { transactions } = reviewTransaction(state, id, status, note, state.role)
      if (!canVerifyTransaction(state, state.transactions.find(t => t.id === id))) {
        throw new Error('Transaksi ini tidak dapat diverifikasi oleh akun Anda.')
      }
      const { review, version } = transactions.find(t => t.id === id)
      const previousStatus = state.transactions.find(t => t.id === id).status
      const stale = 'Transaksi telah diubah, muat ulang'
      if (version == null) throw new Error(stale)
      await requireChanged(client.from('transactions').update({ status, reviewer_note: review.note })
        .eq('id', id).eq('status', previousStatus).eq('version', version), stale)
    },
  }
}
