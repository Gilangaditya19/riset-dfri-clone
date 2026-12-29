// Masuk ke Web Keuangan dengan akun Web Program (Tim Program), tanpa kata sandi di sini.
// Web Program mengirim access token Supabase-nya ke /masuk-tim-program#token=...; halaman itu meneruskannya ke
// fungsi ini. Fungsi ini menanyakan ke Auth API Tim Program milik siapa token itu (GET /auth/v1/user), lalu
// prepare_tim_program_login memutuskan apakah orangnya boleh masuk dan menyiapkan akun DFRI-nya. Hasilnya
// token_hash magic link yang dipakai browser dengan auth.verifyOtp; tidak ada email yang dikirim.
// Token Tim Program tidak disimpan.
//
// Pasang dengan Verify JWT dimatikan: pemanggilnya belum login, dan publishable key proyek ini bukan JWT.
// Secret: TIM_PROGRAM_PUBLISHABLE_KEY (publishable/anon key proyek Supabase Tim Program).
// Opsional: TIM_PROGRAM_SUPABASE_URL (default proyek Tim Program yang sudah dipakai sinkron periset).
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const refused: Record<string, string> = {
  not_registered: 'Akun Tim Program Anda belum terdaftar di Data Periset Web Keuangan. Hubungi admin keuangan.',
  disabled: 'Akun Web Keuangan Anda dinonaktifkan. Hubungi admin keuangan.',
  linked_elsewhere: 'Data periset Anda sudah ditautkan ke akun Web Keuangan lain. Hubungi admin keuangan.',
  invalid: 'Akun Tim Program Anda tidak memiliki email. Hubungi admin Tim Program.',
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (request.method !== 'POST') return reply(405, { error: 'Metode tidak didukung.' })

  const timProgramUrl = (Deno.env.get('TIM_PROGRAM_SUPABASE_URL') ?? 'https://oghkvlczkvanitgkmfyr.supabase.co').replace(/\/+$/, '')
  const timProgramKey = Deno.env.get('TIM_PROGRAM_PUBLISHABLE_KEY')
  if (!timProgramKey) return reply(500, { error: 'Login Tim Program belum diatur (secret TIM_PROGRAM_PUBLISHABLE_KEY).' })

  let token: unknown
  try { ({ token } = await request.json()) } catch { token = null }
  if (typeof token !== 'string' || token.length < 20 || token.length > 8192) {
    return reply(400, { error: 'Tiket login Tim Program tidak ditemukan. Buka Web Keuangan dari tombol di Web Program.' })
  }

  let answer: Response
  try {
    answer = await fetch(timProgramUrl + '/auth/v1/user', { headers: { apikey: timProgramKey, Authorization: 'Bearer ' + token } })
  } catch (error) {
    console.error('Tim Program Auth API unreachable', error)
    return reply(502, { error: 'Server login Tim Program tidak dapat dihubungi. Coba lagi beberapa saat.' })
  }
  if (answer.status === 401 || answer.status === 403) {
    return reply(401, { error: 'Sesi Tim Program tidak valid atau sudah berakhir. Login ulang di Web Program, lalu buka Web Keuangan lagi.' })
  }
  if (!answer.ok) {
    console.error('Tim Program Auth API answered', answer.status)
    return reply(502, { error: 'Server login Tim Program sedang bermasalah. Coba lagi beberapa saat.' })
  }
  const timUser = await answer.json().catch(() => null)
  const timId = typeof timUser?.id === 'string' ? timUser.id : null
  const email = typeof timUser?.email === 'string' ? timUser.email.trim().toLowerCase() : ''
  if (!timId || !email) return reply(403, { error: refused.invalid })

  const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const prepare = () => service.rpc('prepare_tim_program_login', { p_tim_id: timId, p_email: email })
  let { data: prepared, error } = await prepare()
  if (!error && prepared?.status === 'create') {
    const { error: createError } = await service.auth.admin.createUser({
      email, email_confirm: true,
      user_metadata: { full_name: prepared.display_name, source: 'tim_program', tim_program_id: timId },
    })
    if (createError && !/already|registered|exists/i.test(createError.message)) {
      console.error('Account creation failed', createError)
      return reply(500, { error: 'Akun Web Keuangan gagal dibuat. Coba lagi atau hubungi admin keuangan.' })
    }
    ;({ data: prepared, error } = await prepare())
  }
  if (error) {
    console.error('prepare_tim_program_login failed', error)
    return reply(500, { error: 'Login Tim Program gagal diproses. Coba lagi beberapa saat.' })
  }
  if (prepared?.status !== 'ok') return reply(403, { error: refused[prepared?.status] ?? 'Login dengan akun Tim Program ditolak.' })

  const { data: link, error: linkError } = await service.auth.admin.generateLink({ type: 'magiclink', email })
  const tokenHash = link?.properties?.hashed_token
  if (linkError || !tokenHash) {
    console.error('Session link failed', linkError)
    return reply(500, { error: 'Sesi Web Keuangan gagal dibuat. Coba lagi beberapa saat.' })
  }
  return reply(200, { token_hash: tokenHash })
})
