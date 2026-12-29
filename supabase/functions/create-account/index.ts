// Tambah Akun di halaman Kelola Akun: membuat akun login (email + kata sandi awal) tanpa membuka Supabase Dashboard.
// Pemanggilnya akun berakses penuh (admin, operator, ketua divisi, tim keuangan) yang sedang login.
// Membuat akun untuk orang lain butuh service role key, jadi langkah itu ada di sini, bukan di browser.
// Role, nama tampilan, tautan periset, dan pusat riset PIC disimpan dengan set_account_role yang dipanggil
// dengan sesi pemanggil, sehingga aturan dan pesan galatnya sama dengan tombol Atur. Bila langkah itu gagal,
// akun login yang baru dibuat dihapus lagi, jadi tidak tertinggal akun tanpa role.
//
// Atur Ulang Kata Sandi (body { action: 'reset_password', user_id, password }): akun berakses penuh memberi akun lain
// kata sandi baru, misalnya saat pemiliknya lupa. Kata sandi sendiri diganti di Pengaturan → Password, bukan di sini.
// Akun yang dinonaktifkan tidak dapat diberi kata sandi baru.
//
// Nonaktifkan / Aktifkan (body { action: 'set_disabled', user_id, disabled }): akun nonaktif diblokir (ban) di
// Supabase Auth sehingga tidak dapat masuk, termasuk lewat Tim Program, dan tidak dapat memperbarui sesinya;
// sesi yang sudah terbuka berakhir saat access token-nya kedaluwarsa (paling lama 1 jam). Profil, role, tautan
// periset, dan riwayatnya tetap disimpan, jadi akun dapat diaktifkan lagi. Akun sendiri dan akun demo lama
// (202612120011_disable_demo_accounts.sql) tidak dapat diubah di sini.
//
// Pasang dengan Verify JWT dimatikan (sama seperti login-tim-program): fungsi ini memeriksa sendiri sesi
// pemanggil lewat can_sync_tim_program (akses penuh) dan set_account_role. Tidak butuh secret tambahan.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const validPassword = (password: string) => password.length >= 6 && password.length <= 72
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const demoAccounts = ['df010000-0000-4000-8000-000000000001', 'df010000-0000-4000-8000-000000000002']
const isBanned = (user: { banned_until?: string | null }) => Boolean(user.banned_until && new Date(user.banned_until) > new Date())

// Akun lain yang dituju: bukan akun pemanggil, ada, dan bukan akun anonim. Mengembalikan Response bila ditolak.
// deno-lint-ignore no-explicit-any
async function findTarget(service: any, request: Request, userId: unknown, ownMessage: string) {
  if (typeof userId !== 'string' || !uuidPattern.test(userId)) return reply(400, { error: 'Pilih akun yang akan diatur.' })
  const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: me } = await service.auth.getUser(token)
  if (!me?.user) return reply(401, { error: 'Sesi Anda sudah berakhir. Masuk lagi lalu coba lagi.' })
  if (me.user.id === userId) return reply(400, { error: ownMessage })
  const { data: target, error } = await service.auth.admin.getUserById(userId)
  const user = target?.user
  if (error || !user || user.is_anonymous) return reply(404, { error: 'Akun tidak ditemukan. Muat ulang daftar akun.' })
  return user
}

// deno-lint-ignore no-explicit-any
async function setDisabled(service: any, request: Request, input: Record<string, unknown>) {
  if (typeof input.disabled !== 'boolean') return reply(400, { error: 'Data akun tidak valid. Muat ulang halaman lalu coba lagi.' })
  const user = await findTarget(service, request, input.user_id, 'Akun Anda sendiri tidak dapat dinonaktifkan. Minta akun berakses penuh lain.')
  if (user instanceof Response) return user
  if (demoAccounts.includes(user.id)) return reply(400, { error: 'Akun demo lama tetap nonaktif.' })
  if (user.deleted_at) return reply(400, { error: 'Akun ini sudah dihapus dan tidak dapat diaktifkan lagi.' })
  if (isBanned(user) === input.disabled) return reply(200, { id: user.id, disabled: input.disabled })
  const { error } = await service.auth.admin.updateUserById(user.id, { ban_duration: input.disabled ? '876000h' : 'none' })
  if (error) {
    console.error('Changing account status failed', user.id, error)
    return reply(500, { error: 'Status akun gagal diubah. Coba lagi beberapa saat.' })
  }
  return reply(200, { id: user.id, disabled: input.disabled })
}

// deno-lint-ignore no-explicit-any
async function resetPassword(service: any, request: Request, input: Record<string, unknown>) {
  const password = typeof input.password === 'string' ? input.password : ''
  if (!validPassword(password)) return reply(400, { error: 'Kata sandi baru 6 sampai 72 karakter.' })
  const user = await findTarget(service, request, input.user_id, 'Ganti kata sandi akun Anda sendiri di Pengaturan → Password.')
  if (user instanceof Response) return user
  const userId = user.id
  if (user.deleted_at || isBanned(user)) {
    return reply(400, { error: 'Akun ini dinonaktifkan, jadi kata sandinya tidak dapat diatur ulang.' })
  }
  const { error } = await service.auth.admin.updateUserById(userId, { password })
  if (error) {
    if (error.code === 'weak_password') return reply(400, { error: 'Kata sandi baru terlalu lemah. Gunakan kata sandi yang lebih panjang atau acak.' })
    if (error.code === 'same_password') return reply(400, { error: 'Kata sandi baru harus berbeda dari kata sandi lama.' })
    console.error('Password reset failed', userId, error)
    return reply(500, { error: 'Kata sandi gagal diatur ulang. Coba lagi beberapa saat.' })
  }
  return reply(200, { id: userId, email: user.email ?? '' })
}

const optionalId = (value: unknown) => value === null || value === undefined || value === '' ? null : Number(value)

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (request.method !== 'POST') return reply(405, { error: 'Metode tidak didukung.' })

  const url = Deno.env.get('SUPABASE_URL')!
  const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: request.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: allowed, error: roleError } = await caller.rpc('can_sync_tim_program')
  if (roleError || allowed !== true) return reply(403, { error: 'Hanya akun berakses penuh yang dapat mengelola akun.' })

  const input = await request.json().catch(() => null)
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  if (input?.action === 'reset_password') return resetPassword(service, request, input)
  if (input?.action === 'set_disabled') return setDisabled(service, request, input)

  const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : ''
  const password = typeof input?.password === 'string' ? input.password : ''
  const displayName = typeof input?.display_name === 'string' ? input.display_name.trim() : ''
  const researcherId = optionalId(input?.researcher_id)
  const centerId = optionalId(input?.pusat_riset_id)
  if (!emailPattern.test(email) || email.length > 254) return reply(400, { error: 'Isi email yang valid.' })
  if (!validPassword(password)) return reply(400, { error: 'Kata sandi awal 6 sampai 72 karakter.' })
  if (!displayName) return reply(400, { error: 'Isi nama tampilan akun.' })
  if (typeof input?.role !== 'string' || [researcherId, centerId].some(id => id !== null && !Number.isSafeInteger(id))) {
    return reply(400, { error: 'Data akun tidak valid. Muat ulang halaman lalu coba lagi.' })
  }

  const { data: created, error: createError } = await service.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: displayName, source: 'kelola_akun' },
  })
  if (createError || !created?.user) {
    const code = (createError as { code?: string } | null)?.code
    if (code === 'email_exists' || /already|registered|exists/i.test(createError?.message ?? '')) {
      return reply(409, { error: 'Email ini sudah terdaftar. Cari akunnya di Daftar Akun, lalu pilih Atur.' })
    }
    if (code === 'weak_password') return reply(400, { error: 'Kata sandi awal terlalu lemah. Gunakan kata sandi yang lebih panjang atau acak.' })
    if (code === 'validation_failed' || code === 'email_address_invalid') return reply(400, { error: 'Isi email yang valid.' })
    console.error('Account creation failed', createError)
    return reply(500, { error: 'Akun gagal dibuat. Coba lagi beberapa saat.' })
  }

  const userId = created.user.id
  const { error: roleSaveError } = await caller.rpc('set_account_role', {
    p_user: userId, p_role: input.role, p_display_name: displayName, p_researcher_id: researcherId, p_pusat_riset_id: centerId,
  })
  if (roleSaveError) {
    const { error: cleanupError } = await service.auth.admin.deleteUser(userId)
    if (cleanupError) console.error('Cleanup of account without role failed', userId, cleanupError)
    return reply(400, { error: roleSaveError.message })
  }
  return reply(200, { id: userId, email })
})
