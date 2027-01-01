// Google Drive untuk dokumen Rekap Pembelian (202612310002_drive_storage.sql).
// Kredensial Google hanya ada di Secrets fungsi ini; browser tidak pernah memegangnya.
//
// Secrets, pilih salah satu cara:
//   A. Akun Google pribadi/Gmail (OAuth, izin drive.file):
//        GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_REFRESH_TOKEN
//      File memakai kuota akun itu. Izin drive.file hanya menjangkau file buatan aplikasi ini, jadi fungsi membuat
//      sendiri folder "DFRI PEMBELIAN" di Drive Saya (ID-nya disimpan di drive_folders dengan kunci 'root').
//      GOOGLE_DRIVE_ROOT_ID opsional: folder lain yang juga dibuat aplikasi ini.
//   B. Shared Drive instansi (akun layanan, peran Content manager):
//        GOOGLE_SERVICE_ACCOUNT_JSON (isi lengkap file kunci JSON) dan GOOGLE_DRIVE_ROOT_ID (ID Shared Drive)
//   Bila kedua cara lengkap, cara B yang dipakai. Tanpa keduanya fungsi menjawab 503 DRIVE_NOT_CONFIGURED
//   dan aplikasi tetap memakai Supabase Storage.
//
// Aksi (POST):
//   upload        FormData: purchase_item_id, document_type, cancellation_id?, file   → invoice/tanda terima ke folder barang
//   save_kwitansi FormData: rpd_request_id, file_name, file                           → Kwitansi & Rekap (ditimpa bila nama sama)
//   download      JSON { document_id }   → isi file (application/octet-stream) bila akun boleh membaca dokumennya
//   remove        JSON { document_id }   → hapus dokumen (aturan hapus sama dengan dokumen Supabase) lalu pindahkan file ke Trash
//   status        JSON                   → konfigurasi Drive dan jumlah dokumen lama di Supabase (akses penuh)
//   migrate       JSON { after?, limit? } → pindahkan dokumen lama dari Supabase Storage ke Drive (akses penuh)
// Hak akses diperiksa database dengan sesi pemanggil (purchase_drive_target, purchase_drive_request_target, RLS),
// lalu pencatatan memakai service role. Pasang dengan Verify JWT dimatikan; fungsi memeriksa sesi sendiri.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const maxDocumentBytes = 10 * 1024 * 1024
const documentTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const xlsxType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const kwitansiNamePattern = /^[A-Za-z0-9 .,#&()_-]{1,150}\.xlsx$/
const folderType = 'application/vnd.google-apps.folder'
const DRIVE = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'

class DriveError extends Error {
  constructor(public status: number, public detail: string) { super('Google Drive ' + status + ': ' + detail.slice(0, 300)) }
}

// Pesan untuk pengguna dari galat Drive yang umum saat pemasangan.
function driveMessage(error: unknown) {
  const oauth = config()?.mode === 'oauth'
  if (error instanceof DriveError) {
    if (error.status === 404) return oauth
      ? 'Folder Google Drive tidak ditemukan atau tidak dibuat oleh aplikasi ini. Kosongkan GOOGLE_DRIVE_ROOT_ID agar folder ' + rootFolderName + ' dibuat otomatis.'
      : 'Folder Google Drive tidak ditemukan. Periksa GOOGLE_DRIVE_ROOT_ID dan pastikan akun layanan sudah menjadi anggota Shared Drive.'
    if (error.status === 403 && /storageQuotaExceeded/i.test(error.detail)) return oauth
      ? 'Penyimpanan Google Drive akun ini sudah penuh. Kosongkan ruang atau tambah kuota lewat Google One.'
      : 'Akun layanan tidak punya kuota. Gunakan Shared Drive dan tambahkan akun layanan sebagai Content manager.'
    if (error.status === 403) return oauth
      ? 'Akun Google tidak mengizinkan aplikasi mengubah file ini. Buat ulang refresh token dengan izin drive.file.'
      : 'Akun layanan tidak punya izin menulis di Google Drive. Jadikan akun layanan Content manager di Shared Drive.'
    if (error.status === 401) return oauth
      ? 'Izin Google Drive ditolak atau sudah kedaluwarsa. Buat refresh token baru lalu perbarui secret GOOGLE_OAUTH_REFRESH_TOKEN.'
      : 'Kunci akun layanan Google ditolak. Periksa secret GOOGLE_SERVICE_ACCOUNT_JSON.'
  }
  return 'Google Drive sedang tidak dapat dihubungi. Coba lagi beberapa saat.'
}

const rootFolderName = 'DFRI PEMBELIAN'
type Settings = { rootId: string, rootChain: Folder[] } & (
  | { mode: 'service_account', email: string, privateKey: string }
  | { mode: 'oauth', clientId: string, clientSecret: string, refreshToken: string })

function config(): Settings | null {
  const env = (name: string) => Deno.env.get(name)?.trim() ?? ''
  const rootId = env('GOOGLE_DRIVE_ROOT_ID')
  const json = env('GOOGLE_SERVICE_ACCOUNT_JSON')
  if (json && rootId) {
    try {
      const key = JSON.parse(json)
      if (typeof key.client_email === 'string' && typeof key.private_key === 'string') {
        return { mode: 'service_account', email: key.client_email, privateKey: key.private_key, rootId, rootChain: [] }
      }
    } catch {
      // Kunci tidak valid: coba cara OAuth.
    }
  }
  const clientId = env('GOOGLE_OAUTH_CLIENT_ID'), clientSecret = env('GOOGLE_OAUTH_CLIENT_SECRET'), refreshToken = env('GOOGLE_OAUTH_REFRESH_TOKEN')
  if (!clientId || !clientSecret || !refreshToken) return null
  // Tanpa GOOGLE_DRIVE_ROOT_ID, folder utama dibuat sekali di Drive Saya ('root' = Drive Saya di Drive API).
  return { mode: 'oauth', clientId, clientSecret, refreshToken, rootId: rootId || 'root', rootChain: rootId ? [] : [{ key: 'root', name: rootFolderName }] }
}

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const encodeJson = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)))
let cachedToken: { token: string, expires: number } | null = null

// Access token Google (refresh token OAuth, atau JWT RS256 akun layanan), disimpan sampai 5 menit sebelum kedaluwarsa.
async function accessToken() {
  if (cachedToken && cachedToken.expires > Date.now() + 300_000) return cachedToken.token
  const settings = config()!
  const body = settings.mode === 'oauth'
    ? new URLSearchParams({ grant_type: 'refresh_token', client_id: settings.clientId, client_secret: settings.clientSecret, refresh_token: settings.refreshToken })
    : new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: await serviceAccountAssertion(settings) })
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
  })
  if (!response.ok) throw new DriveError(401, await response.text())
  const token = await response.json()
  cachedToken = { token: token.access_token, expires: Date.now() + Number(token.expires_in ?? 3600) * 1000 }
  return cachedToken.token
}

async function serviceAccountAssertion(settings: { email: string, privateKey: string }) {
  const der = Uint8Array.from(atob(settings.privateKey.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), char => char.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const now = Math.floor(Date.now() / 1000)
  const unsigned = encodeJson({ alg: 'RS256', typ: 'JWT' }) + '.' + encodeJson({
    iss: settings.email, scope: 'https://www.googleapis.com/auth/drive', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned)))
  return unsigned + '.' + base64url(signature)
}

async function drive(url: string, init: RequestInit = {}) {
  const response = await fetch(url, { ...init, headers: { Authorization: 'Bearer ' + await accessToken(), ...(init.headers ?? {}) } })
  if (!response.ok) throw new DriveError(response.status, await response.text())
  return response
}

const fileFields = 'fields=id,webViewLink&supportsAllDrives=true'
async function createFolder(name: string, parent: string) {
  const response = await drive(DRIVE + '/files?' + fileFields, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: folderType, parents: [parent] }),
  })
  return (await response.json()).id as string
}
async function uploadFile(parent: string, name: string, mimeType: string, bytes: Uint8Array) {
  const boundary = 'dfri-' + crypto.randomUUID()
  const body = new Blob([
    '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify({ name, parents: [parent] }) + '\r\n',
    '--' + boundary + '\r\nContent-Type: ' + mimeType + '\r\n\r\n', bytes, '\r\n--' + boundary + '--',
  ])
  const response = await drive(UPLOAD + '/files?uploadType=multipart&' + fileFields, {
    method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body,
  })
  return await response.json() as { id: string, webViewLink?: string }
}
async function replaceContent(fileId: string, mimeType: string, bytes: Uint8Array) {
  const response = await drive(UPLOAD + '/files/' + encodeURIComponent(fileId) + '?uploadType=media&' + fileFields, {
    method: 'PATCH', headers: { 'Content-Type': mimeType }, body: bytes,
  })
  return await response.json() as { id: string, webViewLink?: string }
}
async function trashFile(fileId: string) {
  try {
    await drive(DRIVE + '/files/' + encodeURIComponent(fileId) + '?supportsAllDrives=true', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }),
    })
  } catch (error) {
    console.error('Moving Drive file to trash failed', fileId, error)
  }
}
const viewUrl = (file: { id: string, webViewLink?: string }) => file.webViewLink ?? 'https://drive.google.com/file/d/' + file.id + '/view'

// deno-lint-ignore no-explicit-any
type Client = any
type Folder = { key: string, name: string }

// Membuat (bila belum ada) rantai folder dari folder utama dan mengembalikan ID folder terakhir.
// Kunci folder disimpan di drive_folders; bila dua permintaan membuat folder yang sama, duplikatnya dibuang.
async function ensureFolders(service: Client, chain: Folder[]) {
  const settings = config()!
  let parent = settings.rootId
  for (const folder of [...settings.rootChain, ...chain]) {
    const { data: known } = await service.from('drive_folders').select('folder_id').eq('key', folder.key).maybeSingle()
    if (known?.folder_id) { parent = known.folder_id; continue }
    const created = await createFolder(folder.name, parent)
    const { error } = await service.from('drive_folders').insert({ key: folder.key, folder_id: created, name: folder.name })
    if (error) {
      const { data: winner } = await service.from('drive_folders').select('folder_id').eq('key', folder.key).maybeSingle()
      if (!winner?.folder_id) throw new Error('Folder Drive gagal dicatat: ' + error.message)
      await trashFile(created)
      parent = winner.folder_id
    } else {
      parent = created
    }
  }
  return parent
}

async function folderExists(id: string) {
  try {
    const folder = await (await drive(DRIVE + '/files/' + encodeURIComponent(id) + '?fields=trashed&supportsAllDrives=true')).json()
    return folder.trashed !== true
  } catch (error) {
    if (error instanceof DriveError && error.status === 404) return false
    throw error
  }
}

// Folder tersimpan bisa sudah dihapus dari Drive. Bila Drive menjawab 404, cache dibuang mulai dari folder pertama
// yang hilang atau ada di Sampah (folder di atasnya tetap dipakai, jadi folder utama tidak terduplikasi), lalu dicoba sekali lagi.
async function withFolders<T>(service: Client, chain: Folder[], action: (folderId: string) => Promise<T>) {
  try {
    return await action(await ensureFolders(service, chain))
  } catch (error) {
    if (!(error instanceof DriveError) || error.status !== 404) throw error
    const all = [...config()!.rootChain, ...chain]
    const { data: known } = await service.from('drive_folders').select('key, folder_id').in('key', all.map(folder => folder.key))
    const ids = new Map<string, string>((known ?? []).map((row: { key: string, folder_id: string }) => [row.key, row.folder_id]))
    for (let index = 0; index < all.length; index++) {
      const id = ids.get(all[index].key)
      if (id && await folderExists(id)) continue
      await service.from('drive_folders').delete().in('key', all.slice(index).map(folder => folder.key))
      break
    }
    return await action(await ensureFolders(service, chain))
  }
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0) {
  return signature.every((value, index) => bytes[offset + index] === value)
}
// Isi file harus sesuai jenisnya (bukan hanya nama/MIME dari browser).
function matchesType(bytes: Uint8Array, mimeType: string) {
  if (mimeType === 'application/pdf') return startsWith(bytes, [0x25, 0x50, 0x44, 0x46])
  if (mimeType === 'image/png') return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])
  if (mimeType === 'image/jpeg') return startsWith(bytes, [0xff, 0xd8, 0xff])
  if (mimeType === 'image/webp') return startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  if (mimeType === xlsxType) return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])
  return false
}
const cleanName = (value: string) => value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 255)
const positiveId = (value: unknown) => {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

async function readFile(form: FormData, allowed: string[]) {
  const file = form.get('file')
  if (!(file instanceof File)) return reply(400, { error: 'Pilih file yang akan diunggah.' })
  if (file.size <= 0 || file.size > maxDocumentBytes) return reply(400, { error: 'Ukuran file maksimal 10 MB.' })
  if (!allowed.includes(file.type)) return reply(400, { error: 'Jenis file tidak didukung.' })
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!matchesType(bytes, file.type)) return reply(400, { error: 'Isi file tidak sesuai dengan jenisnya.' })
  return { file, bytes }
}

async function uploadDocument(caller: Client, service: Client, actor: string, form: FormData) {
  const itemId = positiveId(form.get('purchase_item_id'))
  const cancellationId = form.get('cancellation_id') ? positiveId(form.get('cancellation_id')) : null
  const documentType = String(form.get('document_type') ?? '')
  if (!itemId || (form.get('cancellation_id') && !cancellationId)) return reply(400, { error: 'Data dokumen tidak valid.' })
  const { data: target, error } = await caller.rpc('purchase_drive_target', {
    p_purchase_item_id: itemId, p_document_type: documentType, p_cancellation_id: cancellationId,
  })
  if (error) return reply(403, { error: error.message })
  const read = await readFile(form, documentTypes)
  if (read instanceof Response) return read
  const originalName = cleanName(read.file.name) || 'dokumen'
  const uploaded = await withFolders(service, target.folders, folderId =>
    uploadFile(folderId, target.file_prefix + ' - ' + originalName, read.file.type, read.bytes))
  const { data: id, error: recordError } = await service.rpc('record_drive_purchase_document', {
    p_actor: actor, p_purchase_item_id: itemId, p_document_type: documentType, p_cancellation_id: cancellationId,
    p_drive_file_id: uploaded.id, p_drive_url: viewUrl(uploaded), p_original_name: originalName, p_mime_type: read.file.type, p_size_bytes: read.file.size,
  })
  if (recordError) {
    await trashFile(uploaded.id)
    return reply(400, { error: recordError.message })
  }
  return reply(200, { id, drive_url: viewUrl(uploaded) })
}

async function saveKwitansi(caller: Client, service: Client, actor: string, form: FormData) {
  const requestId = positiveId(form.get('rpd_request_id'))
  const fileName = String(form.get('file_name') ?? '')
  if (!requestId || !kwitansiNamePattern.test(fileName)) return reply(400, { error: 'Nama file kwitansi tidak valid.' })
  const { data: target, error } = await caller.rpc('purchase_drive_request_target', { p_request_id: requestId })
  if (error) return reply(403, { error: error.message })
  const read = await readFile(form, [xlsxType])
  if (read instanceof Response) return read
  const { data: existing } = await service.from('purchase_kwitansi_files').select('drive_file_id')
    .eq('rpd_request_id', requestId).eq('file_name', fileName).maybeSingle()
  let saved: { id: string, webViewLink?: string } | null = null
  if (existing?.drive_file_id) {
    try {
      saved = await replaceContent(existing.drive_file_id, xlsxType, read.bytes)
    } catch (error) {
      if (!(error instanceof DriveError) || error.status !== 404) throw error
    }
  }
  saved ??= await withFolders(service, target.folders, folderId => uploadFile(folderId, fileName, xlsxType, read.bytes))
  const { error: recordError } = await service.from('purchase_kwitansi_files').upsert({
    rpd_request_id: requestId, file_name: fileName, drive_file_id: saved.id, drive_url: viewUrl(saved),
    updated_by: actor, updated_at: new Date().toISOString(),
  })
  if (recordError) return reply(500, { error: 'Kwitansi tersimpan di Drive, tetapi gagal dicatat: ' + recordError.message })
  return reply(200, { drive_url: viewUrl(saved) })
}

async function downloadDocument(caller: Client, input: Record<string, unknown>) {
  const id = positiveId(input.document_id)
  if (!id) return reply(400, { error: 'Dokumen tidak valid.' })
  // RLS purchase_documents menentukan siapa yang boleh membaca (pengelola, PIC, Kapus pusatnya).
  const { data: document } = await caller.from('purchase_documents').select('drive_file_id')
    .eq('id', id).eq('storage_provider', 'drive').maybeSingle()
  if (!document?.drive_file_id) return reply(404, { error: 'Dokumen tidak ditemukan atau tidak dapat dibuka akun ini.' })
  const response = await drive(DRIVE + '/files/' + encodeURIComponent(document.drive_file_id) + '?alt=media&supportsAllDrives=true')
  return new Response(response.body, { status: 200, headers: { ...cors, 'Content-Type': 'application/octet-stream' } })
}

async function removeDocument(caller: Client, input: Record<string, unknown>) {
  const id = positiveId(input.document_id)
  if (!id) return reply(400, { error: 'Dokumen tidak valid.' })
  // Aturan hapus sama dengan dokumen Supabase: pengelola, atau PIC untuk dokumen yang diunggahnya sendiri.
  const { data, error } = await caller.from('purchase_documents').delete()
    .eq('id', id).eq('storage_provider', 'drive').select('drive_file_id')
  if (error || !data?.length) return reply(403, { error: 'Dokumen tidak dapat dihapus. Hanya pengunggah atau admin yang dapat menghapusnya.' })
  await trashFile(data[0].drive_file_id)
  return reply(200, { id })
}

async function pendingCount(service: Client) {
  const { count } = await service.from('purchase_documents').select('id', { count: 'exact', head: true }).eq('storage_provider', 'supabase')
  return count ?? 0
}

// Folder utama akun Google (cara OAuth): dibuat bila belum ada, dibuat ulang bila sudah dihapus permanen.
async function oauthRoot(service: Client) {
  const id = await ensureFolders(service, [])
  try {
    return await (await drive(DRIVE + '/files/' + encodeURIComponent(id) + '?fields=name,trashed&supportsAllDrives=true')).json() as { name: string, trashed?: boolean }
  } catch (error) {
    if (!(error instanceof DriveError) || error.status !== 404 || !config()!.rootChain.length) throw error
    await service.from('drive_folders').delete().eq('key', 'root')
    await ensureFolders(service, [])
    return { name: rootFolderName, trashed: false }
  }
}

async function status(service: Client) {
  const settings = config()
  const pending = await pendingCount(service)
  if (!settings) return reply(200, { configured: false, pending })
  const base = { configured: true, mode: settings.mode, pending, ...(settings.mode === 'service_account' ? { service_account: settings.email } : {}) }
  try {
    if (settings.mode === 'oauth') {
      const root = await oauthRoot(service)
      // Akun dan kuota hanya pelengkap; galatnya tidak membuat status gagal.
      const about = await drive(DRIVE + '/about?fields=user(emailAddress),storageQuota(limit,usage)')
        .then(response => response.json()).catch(() => null)
      const quota = about?.storageQuota
      return reply(200, {
        ...base, ok: !root.trashed, root_name: root.name,
        ...(root.trashed ? { error: 'Folder ' + root.name + ' ada di Sampah Google Drive. Pulihkan folder itu dari Sampah.' } : {}),
        account: about?.user?.emailAddress ?? null,
        quota: quota ? { usage: Number(quota.usage ?? 0), limit: quota.limit ? Number(quota.limit) : null } : null,
      })
    }
    let name = null
    try {
      name = (await (await drive(DRIVE + '/drives/' + encodeURIComponent(settings.rootId) + '?fields=name')).json()).name
    } catch (error) {
      if (!(error instanceof DriveError) || error.status !== 404) throw error
      name = (await (await drive(DRIVE + '/files/' + encodeURIComponent(settings.rootId) + '?fields=name&supportsAllDrives=true')).json()).name
    }
    return reply(200, { ...base, ok: true, root_name: name })
  } catch (error) {
    console.error('Drive status failed', error)
    return reply(200, { ...base, ok: false, error: driveMessage(error) })
  }
}

// Memindahkan dokumen lama per kelompok kecil; after melewati dokumen yang gagal agar antrean tidak macet.
async function migrate(service: Client, input: Record<string, unknown>) {
  const after = positiveId(input.after) ?? 0
  const limit = Math.min(10, positiveId(input.limit) ?? 5)
  const { data: rows, error } = await service.from('purchase_documents')
    .select('id, purchase_item_id, document_type, cancellation_id, storage_path, original_name, mime_type')
    .eq('storage_provider', 'supabase').gt('id', after).order('id').limit(limit)
  if (error) return reply(500, { error: error.message })
  let moved = 0
  const failures: string[] = []
  for (const row of rows ?? []) {
    try {
      const { data: target, error: targetError } = await service.rpc('purchase_drive_target_service', {
        p_purchase_item_id: row.purchase_item_id, p_cancellation_id: row.cancellation_id, p_document_type: row.document_type,
      })
      if (targetError) throw new Error(targetError.message)
      const { data: blob, error: downloadError } = await service.storage.from('purchase-documents').download(row.storage_path)
      if (downloadError || !blob) throw new Error('File di Supabase Storage tidak ditemukan.')
      const bytes = new Uint8Array(await blob.arrayBuffer())
      const uploaded = await withFolders(service, target.folders, folderId =>
        uploadFile(folderId, target.file_prefix + ' - ' + row.original_name, row.mime_type, bytes))
      const { data: oldPath, error: moveError } = await service.rpc('move_purchase_document_to_drive', {
        p_document_id: row.id, p_storage_path: row.storage_path, p_drive_file_id: uploaded.id, p_drive_url: viewUrl(uploaded),
      })
      if (moveError || !oldPath) {
        await trashFile(uploaded.id)
        throw new Error(moveError?.message ?? 'Dokumen berubah saat dipindahkan.')
      }
      const { error: removeError } = await service.storage.from('purchase-documents').remove([oldPath])
      if (removeError) console.error('Removing migrated object failed', oldPath, removeError)
      moved += 1
    } catch (error) {
      console.error('Migrating purchase document failed', row.id, error)
      failures.push(row.original_name + ': ' + (error instanceof DriveError ? driveMessage(error) : (error as Error).message))
    }
  }
  const last = rows?.length ? rows[rows.length - 1].id : null
  return reply(200, { moved, failed: failures.length, failures, last_id: last, done: (rows?.length ?? 0) < limit, pending: await pendingCount(service) })
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (request.method !== 'POST') return reply(405, { error: 'Metode tidak didukung.' })

  const url = Deno.env.get('SUPABASE_URL')!
  const authorization = request.headers.get('Authorization') ?? ''
  const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: me } = await service.auth.getUser(authorization.replace(/^Bearer\s+/i, ''))
  if (!me?.user) return reply(401, { error: 'Sesi Anda sudah berakhir. Masuk lagi lalu coba lagi.' })

  const isForm = (request.headers.get('Content-Type') ?? '').startsWith('multipart/form-data')
  const form = isForm ? await request.formData().catch(() => null) : null
  const input = isForm ? null : await request.json().catch(() => null)
  const action = String(form?.get('action') ?? input?.action ?? '')

  try {
    if (action === 'status' || action === 'migrate') {
      const { data: fullAccess } = await caller.rpc('can_sync_tim_program')
      if (fullAccess !== true) return reply(403, { error: 'Hanya akun berakses penuh yang dapat mengatur Google Drive.' })
      if (action === 'status') return await status(service)
    }
    if (!config()) return reply(503, { code: 'DRIVE_NOT_CONFIGURED', error: 'Google Drive belum dipasang.' })
    if (action === 'upload' && form) return await uploadDocument(caller, service, me.user.id, form)
    if (action === 'save_kwitansi' && form) return await saveKwitansi(caller, service, me.user.id, form)
    if (action === 'download' && input) return await downloadDocument(caller, input)
    if (action === 'remove' && input) return await removeDocument(caller, input)
    if (action === 'migrate' && input) return await migrate(service, input)
    return reply(400, { error: 'Aksi tidak dikenal.' })
  } catch (error) {
    console.error('drive-storage failed', action, error)
    return reply(502, { error: driveMessage(error) })
  }
})
