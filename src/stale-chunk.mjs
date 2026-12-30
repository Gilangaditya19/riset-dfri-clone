// Setelah deploy baru, tab yang masih terbuka meminta file halaman versi lama yang sudah tidak ada.
const chunkErrorPattern = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i
const reloadKey = 'dfri-stale-chunk-reload'
const reloadCooldownMs = 10_000

export function isChunkLoadError(error) {
  return error?.name === 'ChunkLoadError' || chunkErrorPattern.test(String(error?.message ?? error ?? ''))
}

// Memuat ulang sekali; jika baru saja dicoba, berhenti agar tidak memuat ulang terus-menerus.
export function reloadOnceForStaleChunk(storage, now, reload) {
  const last = Number(storage?.getItem(reloadKey) ?? 0)
  if (now - last < reloadCooldownMs) return false
  storage?.setItem(reloadKey, String(now))
  reload()
  return true
}
