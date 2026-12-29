// Tambah Akun di halaman Kelola Akun: membuat akun login (email + kata sandi awal) tanpa membuka Supabase Dashboard.
// Pemanggilnya akun berakses penuh (admin, operator, ketua divisi, tim keuangan) yang sedang login.
// Membuat akun untuk orang lain butuh service role key, jadi langkah itu ada di sini, bukan di browser.
// Role, nama tampilan, tautan periset, dan pusat riset PIC disimpan dengan set_account_role yang dipanggil
// dengan sesi pemanggil, sehingga aturan dan pesan galatnya sama dengan tombol Atur. Bila langkah itu gagal,
// akun login yang baru dibuat dihapus lagi, jadi tidak tertinggal akun tanpa role.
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
  if (roleError || allowed !== true) return reply(403, { error: 'Hanya akun berakses penuh yang dapat menambah akun.' })

  const input = await request.json().catch(() => null)
  const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : ''
  const password = typeof input?.password === 'string' ? input.password : ''
  const displayName = typeof input?.display_name === 'string' ? input.display_name.trim() : ''
  const researcherId = optionalId(input?.researcher_id)
  const centerId = optionalId(input?.pusat_riset_id)
  if (!emailPattern.test(email) || email.length > 254) return reply(400, { error: 'Isi email yang valid.' })
  if (password.length < 6 || password.length > 72) return reply(400, { error: 'Kata sandi awal 6 sampai 72 karakter.' })
  if (!displayName) return reply(400, { error: 'Isi nama tampilan akun.' })
  if (typeof input?.role !== 'string' || [researcherId, centerId].some(id => id !== null && !Number.isSafeInteger(id))) {
    return reply(400, { error: 'Data akun tidak valid. Muat ulang halaman lalu coba lagi.' })
  }

  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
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
