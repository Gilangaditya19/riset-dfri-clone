// Reads periset from Tim Program's Supabase (read-only role, view dfri_sync.periset) and stores them in
// the Direktori Tim Program of this project. Only operator and admin accounts may run it.
// Secret: TIM_PROGRAM_DB_URL, the pooler connection string of the read-only role in Tim Program's project.
import { createClient } from 'npm:@supabase/supabase-js@2'
import postgres from 'npm:postgres@3.4.5'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (request.method !== 'POST') return reply(405, { error: 'Metode tidak didukung.' })

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const source = Deno.env.get('TIM_PROGRAM_DB_URL')
  if (!source) return reply(500, { error: 'Koneksi ke database Tim Program belum diatur (secret TIM_PROGRAM_DB_URL).' })

  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: request.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  })
  const { data: allowed, error: roleError } = await caller.rpc('can_sync_tim_program')
  if (roleError || allowed !== true) return reply(403, { error: 'Hanya operator atau admin yang dapat menyinkronkan data Tim Program.' })

  const sql = postgres(source, { prepare: false, max: 1, connect_timeout: 15, idle_timeout: 5 })
  let people
  try {
    people = await sql`select id, full_name, nip, unit_kerja, satuan_kerja from dfri_sync.periset`
  } catch (error) {
    console.error('Tim Program read failed', error)
    return reply(502, { error: 'Database Tim Program tidak dapat dibaca. Periksa secret TIM_PROGRAM_DB_URL dan akses baca di Tim Program.' })
  } finally {
    await sql.end({ timeout: 5 })
  }

  const service = createClient(url, serviceKey, { auth: { persistSession: false } })
  const { data, error } = await service.rpc('sync_tim_program_people', { people: people.map(row => ({ ...row })) })
  if (error) {
    console.error('Sync failed', error)
    return reply(500, { error: 'Data Tim Program gagal disimpan: ' + error.message })
  }
  return reply(200, data)
})
