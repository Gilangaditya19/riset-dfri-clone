// Menunggu gambar di area cetak selesai dimuat (URL bertanda tangan sudah ada dan <img> sudah lengkap)
// sebelum window.print(), supaya PDF tidak berisi "Memuat gambar…". Mengembalikan false bila waktu habis.
export function printImagesReady(root) {
  if (!root) return true
  if (root.querySelector('.rpd-image-loading')) return false
  return [...root.querySelectorAll('img')].every(image => image.complete)
}

export async function waitForPrintImages(root, { timeout = 15000, interval = 200, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  for (let waited = 0; ; waited += interval) {
    if (printImagesReady(root)) return true
    if (waited >= timeout) return false
    await sleep(interval)
  }
}
