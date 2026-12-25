// Shrinks photos in the browser before they are uploaded: phone photos of 4–12 MB become a few hundred KB
// JPEG while kwitansi and invoice text stays readable. PDFs and small images are uploaded unchanged, and the
// original is kept whenever compression would not make the file meaningfully smaller.

export const COMPRESSIBLE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const MAX_IMAGE_SIDE = 2000
export const IMAGE_QUALITY = 0.82
// Images smaller than this are already cheap to store.
export const MIN_COMPRESS_BYTES = 300 * 1024
// Larger originals are not decoded at all (memory on phones); size validation then rejects them.
export const MAX_IMAGE_INPUT_BYTES = 30 * 1024 * 1024

export const shouldCompress = file => Boolean(file) && COMPRESSIBLE_IMAGE_TYPES.includes(file.type)
  && file.size > MIN_COMPRESS_BYTES && file.size <= MAX_IMAGE_INPUT_BYTES

// Scales width × height down so the longest side is at most maxSide, never up.
export function fitWithin(width, height, maxSide = MAX_IMAGE_SIDE) {
  const scale = Math.min(1, maxSide / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

export function compressedFileName(name) {
  const base = String(name ?? '').replace(/\.[A-Za-z0-9]{1,5}$/, '') || 'gambar'
  return base + '.jpg'
}

// Keep the compressed version only if it saves at least 10 %.
export const keepSmaller = (original, compressed) => compressed && compressed.size < original.size * 0.9 ? compressed : original

function browserImageTools() {
  if (typeof createImageBitmap !== 'function') return null
  const hasOffscreen = typeof OffscreenCanvas === 'function'
  if (!hasOffscreen && typeof document === 'undefined') return null
  return {
    decode: file => createImageBitmap(file, { imageOrientation: 'from-image' }),
    async encode(bitmap, width, height, quality) {
      const canvas = hasOffscreen ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height })
      const context = canvas.getContext('2d')
      if (!context) return null
      // JPEG has no transparency: transparent PNG areas become white instead of black.
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
      context.drawImage(bitmap, 0, 0, width, height)
      return hasOffscreen
        ? canvas.convertToBlob({ type: 'image/jpeg', quality })
        : new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
    },
  }
}

// Returns a smaller JPEG File, or the original file when it is not an image, already small, cannot be
// decoded in this browser, or would not get smaller. Never throws: validation after it decides what to accept.
export async function compressImage(file, { tools = browserImageTools(), maxSide = MAX_IMAGE_SIDE, quality = IMAGE_QUALITY } = {}) {
  if (!shouldCompress(file) || !tools) return file
  let bitmap
  try {
    bitmap = await tools.decode(file)
    const { width, height } = fitWithin(bitmap.width, bitmap.height, maxSide)
    const blob = await tools.encode(bitmap, width, height, quality)
    if (!blob) return file
    const compressed = new File([blob], compressedFileName(file.name), { type: 'image/jpeg', lastModified: file.lastModified ?? Date.now() })
    return keepSmaller(file, compressed)
  } catch {
    return file
  } finally {
    bitmap?.close?.()
  }
}
