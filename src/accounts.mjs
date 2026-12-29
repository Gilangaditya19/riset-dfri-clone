// Kelola Akun: role disimpan di profiles dengan nama database (ketua_divisi), sedangkan aplikasi
// memakai 'ketua'. Label di sini dipakai di menu akun, panduan, dan halaman Kelola Akun.
export const accountRoles = [
  ['admin', 'Administrator'],
  ['operator', 'Operator'],
  ['ketua_divisi', 'Ketua Divisi'],
  ['finance', 'Tim Keuangan'],
  ['program', 'Tim Program'],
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
  }
}

export function accountLabel(account) {
  return account.display_name.trim() || account.email || 'Akun tanpa email'
}

export function filterAccounts(accounts, { query = '', role = '' } = {}) {
  const words = query.trim().toLocaleLowerCase('id').split(/\s+/).filter(Boolean)
  return accounts.filter(account => {
    if (role === 'none' ? account.role : role && account.role !== role) return false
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
  }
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
  return { role, display_name, researcher_id: researcher }
}
