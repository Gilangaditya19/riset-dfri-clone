// Kelola Akun: role disimpan di profiles dengan nama database (ketua_divisi), sedangkan aplikasi
// memakai 'ketua'. Label di sini dipakai di menu akun, panduan, dan halaman Kelola Akun.
export const accountRoles = [
  ['admin', 'Administrator'],
  ['operator', 'Operator'],
  ['ketua_divisi', 'Ketua Divisi'],
  ['finance', 'Tim Keuangan'],
  ['program', 'Tim Program'],
  ['pic', 'PIC Pusat Riset'],
  ['kapus', 'Kepala Pusat Riset'],
  ['researcher', 'Periset'],
]
const roleLabels = new Map(accountRoles)

export function roleLabel(role) {
  if (!role) return 'Belum ada role'
  return roleLabels.get(role === 'ketua' ? 'ketua_divisi' : role) ?? role
}

export function mapAccount(row) {
  return {
    id: row.id,
    email: row.email ?? '',
    display_name: row.display_name ?? '',
    role: row.role ?? null,
    created_at: row.created_at ?? null,
    last_sign_in_at: row.last_sign_in_at ?? null,
    disabled: Boolean(row.disabled),
    researcher_id: row.researcher_id == null ? null : Number(row.researcher_id),
    pic_pusat_riset_id: row.pic_pusat_riset_id == null ? null : Number(row.pic_pusat_riset_id),
  }
}

export function accountLabel(account) {
  return account.display_name.trim() || account.email || 'Akun tanpa email'
}

export function filterAccounts(accounts, { query = '', role = '' } = {}) {
  const words = query.trim().toLocaleLowerCase('id').split(/\s+/).filter(Boolean)
  return accounts.filter(account => {
    if (role === 'disabled' ? !account.disabled : role === 'none' ? account.role : role && account.role !== role) return false
    const text = (account.display_name + ' ' + account.email).toLocaleLowerCase('id')
    return words.every(word => text.includes(word))
  })
}

export function accountSummary(accounts) {
  const active = accounts.filter(account => !account.disabled)
  return {
    total: active.length,
    withoutRole: active.filter(account => !account.role).length,
    researchersWithoutLink: active.filter(account => account.role === 'researcher' && account.researcher_id === null).length,
    pics: active.filter(account => account.role === 'pic').length,
    disabled: accounts.length - active.length,
  }
}

// Akun demo lama (202612120011_disable_demo_accounts.sql) tetap nonaktif; akun sendiri diubah oleh akun lain.
const demoAccountIds = new Set(['df010000-0000-4000-8000-000000000001', 'df010000-0000-4000-8000-000000000002'])
export function canChangeAccountStatus(account, userId) {
  return Boolean(account) && account.id !== userId && !demoAccountIds.has(account.id)
}

// Data periset yang dapat ditautkan ke akun ini: yang belum ditautkan, atau yang sudah tertaut ke akun ini.
export function linkableResearchers(researchers, accountId) {
  return researchers.filter(row => !row.profile_id || row.profile_id === accountId)
}

export function normalizeAccountInput(input) {
  const role = String(input.role ?? '')
  const display_name = String(input.display_name ?? '').trim()
  if (!roleLabels.has(role)) throw new Error('Pilih role yang valid.')
  if (!display_name) throw new Error('Isi nama tampilan akun.')
  if (display_name.length > 120) throw new Error('Nama tampilan maksimal 120 karakter.')
  const researcher = role === 'researcher' && input.researcher_id ? Number(input.researcher_id) : null
  if (researcher !== null && !Number.isSafeInteger(researcher)) throw new Error('Pilih data periset yang valid.')
  // PIC memegang dan Kepala Pusat Riset memimpin satu pusat riset (set_account_role).
  const centerRole = role === 'pic' || role === 'kapus'
  const center = centerRole ? Number(input.pusat_riset_id) : null
  if (centerRole && (!input.pusat_riset_id || !Number.isSafeInteger(center) || center <= 0)) {
    throw new Error(role === 'pic' ? 'Pilih pusat riset yang dipegang PIC.' : 'Pilih pusat riset yang dipimpin Kepala Pusat Riset.')
  }
  return { role, display_name, researcher_id: researcher, pusat_riset_id: center }
}

// Tambah Akun: email dan kata sandi awal, lalu data yang sama dengan form Atur.
export function normalizeNewAccountInput(input, minPasswordLength) {
  const email = String(input.email ?? '').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Error('Isi email yang valid.')
  const password = String(input.password ?? '')
  if (password.length < minPasswordLength) throw new Error(`Kata sandi awal minimal ${minPasswordLength} karakter.`)
  if (password.length > 72) throw new Error('Kata sandi awal maksimal 72 karakter.')
  return { email, password, ...normalizeAccountInput(input) }
}

// Kata sandi awal acak tanpa huruf yang mudah tertukar (0/O, 1/l/I).
const passwordAlphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export function generatePassword(length = 12) {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, byte => passwordAlphabet[byte % passwordAlphabet.length]).join('')
}
