import { createRpdId } from './rpd.mjs'

async function rasterizeBlob(blob, maxWidth, maxHeight) {
  const objectUrl = URL.createObjectURL(blob)
  try {
    const image = await new Promise((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('Format gambar tidak dapat dibaca.'))
      element.src = objectUrl
    })
    const scale = Math.min(1, maxWidth / image.naturalWidth, maxHeight / image.naturalHeight)
    const width = Math.max(1, Math.round(image.naturalWidth * scale))
    const height = Math.max(1, Math.round(image.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Browser tidak dapat memproses gambar.')
    context.drawImage(image, 0, 0, width, height)
    return { dataUrl: canvas.toDataURL('image/png'), width, height }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export async function rasterizeImage(url, maxWidth, maxHeight) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Gambar tidak dapat dimuat (HTTP ' + response.status + ').')
  return rasterizeBlob(await response.blob(), maxWidth, maxHeight)
}

export async function excelImageToFile(workbook, imageRef) {
  const image = workbook.getImage(Number(imageRef.imageId))
  if (!image?.buffer) throw new Error('Data gambar tertanam di Excel tidak dapat dibaca.')
  const extension = String(image.extension ?? '').toLowerCase()
  const mimeType = extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg'
    : extension === 'png' ? 'image/png'
      : extension === 'gif' ? 'image/gif'
        : extension === 'webp' ? 'image/webp' : 'application/octet-stream'
  const { dataUrl } = await rasterizeBlob(new Blob([image.buffer], { type: mimeType }), 1200, 1200)
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  const file = new File([bytes], 'RPD-' + createRpdId() + '.png', { type: 'image/png' })
  if (file.size > 5 * 1024 * 1024) throw new Error('Gambar hasil impor melebihi batas 5 MB.')
  return file
}
