import assert from 'node:assert/strict'
import test from 'node:test'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { transformSync } from 'esbuild'

// Menjalankan supabase/functions/drive-storage/index.ts di Node dengan Supabase dan Google API palsu.
const source = fs.readFileSync(new URL('../supabase/functions/drive-storage/index.ts', import.meta.url), 'utf8')
  .replace("import { createClient } from 'npm:@supabase/supabase-js@2'", 'const createClient = globalThis.__createClient')
const code = transformSync(source, { loader: 'ts', format: 'esm' }).code

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
const serviceAccount = JSON.stringify({ client_email: 'dfri@project.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) })
const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37])

function setup({ configured = true, oauth = false, refreshToken = 'refresh-token', targetError = null, fullAccess = true, recordError = null } = {}) {
  const env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
    ...(configured && !oauth && { GOOGLE_SERVICE_ACCOUNT_JSON: serviceAccount, GOOGLE_DRIVE_ROOT_ID: 'rootDrive0001' }),
    ...(oauth && { GOOGLE_OAUTH_CLIENT_ID: 'client-id', GOOGLE_OAUTH_CLIENT_SECRET: 'client-secret', GOOGLE_OAUTH_REFRESH_TOKEN: refreshToken }) }
  const db = { drive_folders: [], purchase_kwitansi_files: [], purchase_documents: [
    { id: 5, storage_provider: 'drive', drive_file_id: 'invoiceFile001' },
    { id: 6, purchase_item_id: 20, document_type: 'INVOICE', cancellation_id: null, storage_provider: 'supabase', storage_path: 'u/old.pdf', original_name: 'old.pdf', mime_type: 'application/pdf' },
  ] }
  const calls = { rpc: [], google: [], removed: [] }
  // ID Drive yang sudah dihapus pengguna: permintaan ke atau ke dalamnya dijawab 404.
  const missing = new Set()
  const chain = [{ key: 'ta:2026', name: 'TA 2026' }, { key: 'ta:2026/c:1', name: 'Pusat A' }]
  function query(table, role) {
    const q = { filters: [], op: 'select' }
    const rows = () => db[table].filter(row => q.filters.every(([column, value, kind]) =>
      kind === 'gt' ? row[column] > value : kind === 'in' ? value.includes(row[column]) : row[column] === value))
    const builder = {
      select(columns, options) { if (q.op === 'select') q.head = options?.head; q.returning = true; return builder },
      eq(column, value) { q.filters.push([column, value]); return builder },
      gt(column, value) { q.filters.push([column, value, 'gt']); return builder },
      in(column, value) { q.filters.push([column, value, 'in']); return builder },
      order() { return builder },
      limit(count) { q.limit = count; return builder },
      insert(row) { q.op = 'insert'; q.row = row; return builder },
      upsert(row) { q.op = 'upsert'; q.row = row; return builder },
      delete() { q.op = 'delete'; return builder },
      maybeSingle() { q.single = true; return builder },
      then(resolve) {
        if (q.op === 'insert') {
          if (db[table].some(row => row.key === q.row.key)) return resolve({ error: { code: '23505', message: 'duplicate' } })
          db[table].push(q.row); return resolve({ error: null })
        }
        if (q.op === 'upsert') {
          db[table] = db[table].filter(row => !(row.rpd_request_id === q.row.rpd_request_id && row.file_name === q.row.file_name))
          db[table].push(q.row); return resolve({ error: null })
        }
        if (q.op === 'delete') {
          // Sesi pemanggil hanya boleh menghapus dokumen 5 (meniru RLS).
          const matched = rows().filter(row => role === 'service' || row.id === 5)
          db[table] = db[table].filter(row => !matched.includes(row))
          return resolve({ data: matched, error: null })
        }
        const found = rows()
        if (q.head) return resolve({ count: found.length, error: null })
        if (q.single) return resolve({ data: found[0] ?? null, error: null })
        return resolve({ data: found.slice(0, q.limit ?? found.length), error: null })
      },
    }
    return builder
  }
  globalThis.__createClient = (url, key) => ({
    from: table => query(table, key === 'service' ? 'service' : 'caller'),
    auth: { getUser: async token => ({ data: { user: token === 'user-token' ? { id: 'actor-uuid' } : null } }) },
    storage: { from: () => ({
      download: async path => ({ data: path === 'u/old.pdf' ? new Blob([pdf]) : null, error: path === 'u/old.pdf' ? null : { message: 'missing' } }),
      remove: async paths => { calls.removed.push(...paths); return { error: null } },
    }) },
    async rpc(name, params) {
      calls.rpc.push([key === 'service' ? 'service' : 'caller', name, params])
      if (name === 'can_sync_tim_program') return { data: fullAccess, error: null }
      if (name === 'purchase_drive_target') return targetError ? { data: null, error: { message: targetError } } : { data: { folders: [...chain, { key: 'item', name: '01 Motor' }], file_prefix: 'Invoice' }, error: null }
      if (name === 'purchase_drive_request_target') return { data: { folders: [...chain, { key: 'kwitansi:7', name: 'Kwitansi & Rekap' }] }, error: null }
      if (name === 'purchase_drive_target_service') return { data: { folders: chain, file_prefix: 'Invoice' }, error: null }
      if (name === 'record_drive_purchase_document') return recordError ? { data: null, error: { message: recordError } } : { data: 41, error: null }
      if (name === 'move_purchase_document_to_drive') {
        Object.assign(db.purchase_documents.find(row => row.id === params.p_document_id), { storage_provider: 'drive', storage_path: null })
        return { data: params.p_storage_path, error: null }
      }
      return { data: null, error: { message: 'unknown rpc' } }
    },
  })
  let nextId = 0
  globalThis.fetch = async (url, init = {}) => {
    const entry = { url: String(url), method: init.method ?? 'GET', headers: init.headers ?? {} }
    if (init.body instanceof Blob) entry.body = Buffer.from(await init.body.arrayBuffer()).toString('latin1')
    else if (init.body instanceof URLSearchParams) entry.body = init.body.toString()
    else entry.body = init.body
    calls.google.push(entry)
    if (entry.url === 'https://oauth2.googleapis.com/token') {
      const params = new URLSearchParams(entry.body)
      if (params.get('grant_type') === 'refresh_token') {
        return params.get('refresh_token') === 'refresh-token' ? Response.json({ access_token: 'google-token', expires_in: 3599 })
          : new Response('{"error":"invalid_grant","error_description":"Token has been expired or revoked."}', { status: 400 })
      }
      const [header, payload, signature] = new URLSearchParams(entry.body).get('assertion').split('.')
      const valid = crypto.verify('RSA-SHA256', Buffer.from(header + '.' + payload), publicKey, Buffer.from(signature, 'base64url'))
      entry.claims = JSON.parse(Buffer.from(payload, 'base64url').toString())
      return valid ? Response.json({ access_token: 'google-token', expires_in: 3600 }) : new Response('bad signature', { status: 401 })
    }
    if ([...missing].some(id => entry.url.includes('/files/' + id) || String(entry.body ?? '').includes('"parents":["' + id + '"]'))) {
      return new Response('{"error":{"code":404,"message":"File not found"}}', { status: 404 })
    }
    if (entry.url.includes('alt=media')) return new Response(pdf)
    if (entry.url.includes('/drives/')) return Response.json({ name: 'DFRI Pembelian' })
    if (entry.url.includes('/about?')) return Response.json({ user: { emailAddress: 'pemilik@contoh.test' }, storageQuota: { limit: '16106127360', usage: '1073741824' } })
    if (entry.method === 'GET') return Response.json({ name: 'DFRI PEMBELIAN', trashed: false })
    const id = 'driveObject' + String(++nextId).padStart(3, '0')
    return Response.json({ id, webViewLink: 'https://drive.google.com/file/d/' + id + '/view' })
  }
  globalThis.Deno = { env: { get: name => env[name] }, serve: handler => { globalThis.__handler = handler } }
  return { db, calls, missing }
}

async function load() {
  await import('data:text/javascript;base64,' + Buffer.from(code + '\n// ' + Math.random()).toString('base64'))
  return globalThis.__handler
}
const post = (body, token = 'user-token') => new Request('https://fn.example.test/drive-storage', {
  method: 'POST', headers: { Authorization: 'Bearer ' + token, ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) },
  body: body instanceof FormData ? body : JSON.stringify(body),
})
const upload = (fields, file = new File([pdf], 'inv motor.pdf', { type: 'application/pdf' })) => {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) form.append(key, value)
  if (file) form.append('file', file)
  return form
}

test('uploads an invoice into its folder chain with a signed service-account token and records it', async () => {
  const { db, calls } = setup()
  const handler = await load()
  const response = await handler(post(upload({ action: 'upload', purchase_item_id: '20', document_type: 'INVOICE' })))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { id: 41, drive_url: 'https://drive.google.com/file/d/driveObject004/view' })
  const token = calls.google.find(call => call.url.includes('oauth2'))
  assert.equal(token.claims.iss, 'dfri@project.iam.gserviceaccount.com')
  assert.equal(token.claims.scope, 'https://www.googleapis.com/auth/drive')
  // Tiga folder dibuat berurutan dari root, lalu file diunggah ke folder barang.
  const folders = calls.google.filter(call => call.url.startsWith('https://www.googleapis.com/drive/v3/files?'))
  assert.deepEqual(folders.map(call => JSON.parse(call.body)), [
    { name: 'TA 2026', mimeType: 'application/vnd.google-apps.folder', parents: ['rootDrive0001'] },
    { name: 'Pusat A', mimeType: 'application/vnd.google-apps.folder', parents: ['driveObject001'] },
    { name: '01 Motor', mimeType: 'application/vnd.google-apps.folder', parents: ['driveObject002'] },
  ])
  assert.ok(folders.every(call => call.headers.Authorization === 'Bearer google-token' && call.url.includes('supportsAllDrives=true')))
  const file = calls.google.find(call => call.url.includes('uploadType=multipart'))
  assert.match(file.headers['Content-Type'], /^multipart\/related; boundary=dfri-/)
  assert.ok(file.body.includes('{"name":"Invoice - inv motor.pdf","parents":["driveObject003"]}'))
  assert.ok(file.body.includes('Content-Type: application/pdf\r\n\r\n%PDF-1.7\r\n--dfri-'))
  assert.deepEqual(db.drive_folders.map(folder => folder.key), ['ta:2026', 'ta:2026/c:1', 'item'])
  assert.deepEqual(calls.rpc.find(call => call[1] === 'purchase_drive_target'), ['caller', 'purchase_drive_target', { p_purchase_item_id: 20, p_document_type: 'INVOICE', p_cancellation_id: null }])
  const record = calls.rpc.find(call => call[1] === 'record_drive_purchase_document')
  assert.equal(record[0], 'service')
  assert.deepEqual([record[2].p_actor, record[2].p_drive_file_id, record[2].p_original_name, record[2].p_size_bytes], ['actor-uuid', 'driveObject004', 'inv motor.pdf', 8])

  // Folder yang sudah tercatat dipakai lagi.
  const second = await handler(post(upload({ action: 'upload', purchase_item_id: '20', document_type: 'INVOICE' })))
  assert.equal(second.status, 200)
  assert.equal(calls.google.filter(call => call.url.startsWith('https://www.googleapis.com/drive/v3/files?')).length, 3)
})

test('rejects unconfigured Drive, signed-out callers, denied items, fake files, and trashes files that cannot be recorded', async () => {
  let handler
  setup({ configured: false })
  handler = await load()
  const missing = await handler(post(upload({ action: 'upload', purchase_item_id: '20', document_type: 'INVOICE' })))
  assert.equal(missing.status, 503)
  assert.equal((await missing.json()).code, 'DRIVE_NOT_CONFIGURED')

  setup()
  handler = await load()
  assert.equal((await handler(post({ action: 'status' }, 'expired'))).status, 401)

  setup({ targetError: 'Barang pembelian tidak ditemukan atau tidak dapat dikelola akun ini.' })
  handler = await load()
  const denied = await handler(post(upload({ action: 'upload', purchase_item_id: '20', document_type: 'INVOICE' })))
  assert.equal(denied.status, 403)
  assert.match((await denied.json()).error, /tidak dapat dikelola/)

  const { calls } = setup()
  handler = await load()
  const fake = await handler(post(upload({ action: 'upload', purchase_item_id: '20', document_type: 'INVOICE' }, new File(['<html>'], 'x.pdf', { type: 'application/pdf' }))))
  assert.equal(fake.status, 400)
  assert.match((await fake.json()).error, /tidak sesuai/)
  assert.equal(calls.google.length, 0)

  const failing = setup({ recordError: 'Dokumen pembelian tidak dapat disimpan oleh akun ini.' })
  handler = await load()
  const rejected = await handler(post(upload({ action: 'upload', purchase_item_id: '20', document_type: 'INVOICE' })))
  assert.equal(rejected.status, 400)
  const trash = failing.calls.google.at(-1)
  assert.equal(trash.method, 'PATCH')
  assert.match(trash.url, /\/files\/driveObject004\?supportsAllDrives=true$/)
  assert.equal(trash.body, '{"trashed":true}')
})

test('saves kwitansi, replacing the same file name on later downloads', async () => {
  const { db, calls } = setup()
  const handler = await load()
  const xlsx = () => new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1])], 'k.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const fields = { action: 'save_kwitansi', rpd_request_id: '7', file_name: 'Pembelian 1 - 05-11-2026.xlsx' }
  const first = await handler(post(upload(fields, xlsx())))
  assert.equal(first.status, 200)
  assert.deepEqual(db.purchase_kwitansi_files.map(row => [row.file_name, row.drive_file_id, row.updated_by]), [['Pembelian 1 - 05-11-2026.xlsx', 'driveObject004', 'actor-uuid']])
  const second = await handler(post(upload(fields, xlsx())))
  assert.equal(second.status, 200)
  const replace = calls.google.at(-1)
  assert.equal(replace.method, 'PATCH')
  assert.match(replace.url, /upload\/drive\/v3\/files\/driveObject004\?uploadType=media/)
  assert.equal(db.purchase_kwitansi_files.length, 1)
  assert.equal((await handler(post(upload({ ...fields, file_name: '../x.xlsx' }, xlsx())))).status, 400)
})

test('downloads and removes Drive documents through the caller session', async () => {
  const { db, calls } = setup()
  const handler = await load()
  const download = await handler(post({ action: 'download', document_id: 5 }))
  assert.equal(download.headers.get('Content-Type'), 'application/octet-stream')
  assert.deepEqual(new Uint8Array(await download.arrayBuffer()), pdf)
  assert.equal((await handler(post({ action: 'download', document_id: 6 }))).status, 404)
  const removed = await handler(post({ action: 'remove', document_id: 5 }))
  assert.equal(removed.status, 200)
  assert.equal(db.purchase_documents.some(row => row.id === 5), false)
  assert.match(calls.google.at(-1).url, /\/files\/invoiceFile001\?supportsAllDrives=true$/)
  assert.equal((await handler(post({ action: 'remove', document_id: 6 }))).status, 403)
})

test('reports status and migrates old Supabase documents for full-access accounts only', async () => {
  let { calls } = setup()
  let handler = await load()
  const status = await handler(post({ action: 'status' }))
  assert.deepEqual(await status.json(), { configured: true, mode: 'service_account', ok: true, root_name: 'DFRI Pembelian', service_account: 'dfri@project.iam.gserviceaccount.com', pending: 1 })
  const migrated = await handler(post({ action: 'migrate' }))
  assert.deepEqual(await migrated.json(), { moved: 1, failed: 0, failures: [], last_id: 6, done: true, pending: 0 })
  assert.deepEqual(calls.removed, ['u/old.pdf'])
  assert.ok(calls.google.some(call => call.body?.includes?.('"name":"Invoice - old.pdf"')))

  setup({ configured: false })
  handler = await load()
  assert.deepEqual(await (await handler(post({ action: 'status' }))).json(), { configured: false, pending: 1 })

  setup({ fullAccess: false })
  handler = await load()
  assert.equal((await handler(post({ action: 'migrate' }))).status, 403)
})

test('uses a personal Google account through OAuth, keeping files in an app-created DFRI PEMBELIAN folder', async () => {
  const { db, calls, missing } = setup({ oauth: true })
  const handler = await load()
  const response = await handler(post(upload({ action: 'upload', purchase_item_id: '20', document_type: 'INVOICE' })))
  assert.equal(response.status, 200)
  const token = calls.google.find(call => call.url.includes('oauth2'))
  assert.deepEqual(Object.fromEntries(new URLSearchParams(token.body)), { grant_type: 'refresh_token', client_id: 'client-id', client_secret: 'client-secret', refresh_token: 'refresh-token' })
  // Folder utama dibuat di Drive Saya, lalu rantai TA › Pusat › Barang di dalamnya.
  const created = () => calls.google.filter(call => call.url.startsWith('https://www.googleapis.com/drive/v3/files?')).map(call => JSON.parse(call.body))
  assert.deepEqual(created().map(folder => [folder.name, folder.parents[0]]), [
    ['DFRI PEMBELIAN', 'root'], ['TA 2026', 'driveObject001'], ['Pusat A', 'driveObject002'], ['01 Motor', 'driveObject003'],
  ])
  assert.deepEqual(db.drive_folders.map(folder => folder.key), ['root', 'ta:2026', 'ta:2026/c:1', 'item'])

  // Folder TA dihapus pengguna: hanya folder mulai TA yang dibuat ulang, folder utama tetap.
  for (const id of ['driveObject002', 'driveObject003', 'driveObject004']) missing.add(id)
  const again = await handler(post(upload({ action: 'upload', purchase_item_id: '20', document_type: 'INVOICE' })))
  assert.equal(again.status, 200)
  assert.deepEqual(created().slice(4).map(folder => [folder.name, folder.parents[0]]), [
    ['TA 2026', 'driveObject001'], ['Pusat A', 'driveObject006'], ['01 Motor', 'driveObject007'],
  ])
  assert.equal(db.drive_folders.find(folder => folder.key === 'root').folder_id, 'driveObject001')

  const status = await handler(post({ action: 'status' }))
  assert.deepEqual(await status.json(), {
    configured: true, mode: 'oauth', ok: true, root_name: 'DFRI PEMBELIAN', account: 'pemilik@contoh.test',
    quota: { usage: 1073741824, limit: 16106127360 }, pending: 1,
  })

  // Refresh token dicabut atau kedaluwarsa: status menjelaskan cara memperbaikinya, unggahan gagal dengan pesan yang sama.
  setup({ oauth: true, refreshToken: 'revoked' })
  const revoked = await load()
  const broken = await (await revoked(post({ action: 'status' }))).json()
  assert.deepEqual([broken.ok, broken.mode], [false, 'oauth'])
  assert.match(broken.error, /GOOGLE_OAUTH_REFRESH_TOKEN/)
  const failed = await revoked(post(upload({ action: 'upload', purchase_item_id: '20', document_type: 'INVOICE' })))
  assert.equal(failed.status, 502)
  assert.match((await failed.json()).error, /refresh token baru/)
})
