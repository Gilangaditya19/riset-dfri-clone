import assert from 'node:assert/strict'
import test from 'node:test'
import { MAX_IMAGE_INPUT_BYTES, compressImage, compressedFileName, fitWithin, keepSmaller, shouldCompress } from './image-compress.mjs'

const MB = 1024 * 1024
const photo = (size, type = 'image/jpeg', name = 'IMG_2041.JPG') => new File([new Uint8Array(size)], name, { type })

function fakeTools({ width = 4000, height = 3000, outputSize = 400 * 1024, failDecode = false } = {}) {
  const calls = { encode: [], closed: 0 }
  return {
    calls,
    decode: async () => {
      if (failDecode) throw new Error('cannot decode')
      return { width, height, close: () => { calls.closed++ } }
    },
    encode: async (bitmap, w, h, quality) => {
      calls.encode.push({ w, h, quality })
      return outputSize === null ? null : new Blob([new Uint8Array(outputSize)], { type: 'image/jpeg' })
    },
  }
}

test('shouldCompress only for large-enough JPG, PNG, or WebP', () => {
  assert.equal(shouldCompress({ type: 'image/jpeg', size: 2 * MB }), true)
  assert.equal(shouldCompress({ type: 'image/png', size: 2 * MB }), true)
  assert.equal(shouldCompress({ type: 'image/webp', size: 2 * MB }), true)
  assert.equal(shouldCompress({ type: 'application/pdf', size: 8 * MB }), false)
  assert.equal(shouldCompress({ type: 'image/jpeg', size: 100 * 1024 }), false)
  assert.equal(shouldCompress({ type: 'image/jpeg', size: MAX_IMAGE_INPUT_BYTES + 1 }), false)
  assert.equal(shouldCompress(null), false)
})

test('fitWithin scales the longest side down, never up', () => {
  assert.deepEqual(fitWithin(4000, 3000, 2000), { width: 2000, height: 1500 })
  assert.deepEqual(fitWithin(3000, 4000, 2000), { width: 1500, height: 2000 })
  assert.deepEqual(fitWithin(1200, 800, 2000), { width: 1200, height: 800 })
})

test('compressedFileName switches the extension to .jpg', () => {
  assert.equal(compressedFileName('Kwitansi Hotel.PNG'), 'Kwitansi Hotel.jpg')
  assert.equal(compressedFileName('scan.webp'), 'scan.jpg')
  assert.equal(compressedFileName('tanpa-ekstensi'), 'tanpa-ekstensi.jpg')
  assert.equal(compressedFileName(''), 'gambar.jpg')
})

test('keepSmaller requires a saving of at least 10 percent', () => {
  const original = { size: 1000 }
  assert.equal(keepSmaller(original, { size: 899 }).size, 899)
  assert.equal(keepSmaller(original, { size: 950 }), original)
  assert.equal(keepSmaller(original, null), original)
})

test('compressImage resizes a large photo into a smaller JPEG file', async () => {
  const tools = fakeTools()
  const result = await compressImage(photo(6 * MB, 'image/png', 'Kwitansi.png'), { tools })
  assert.equal(result.type, 'image/jpeg')
  assert.equal(result.name, 'Kwitansi.jpg')
  assert.equal(result.size, 400 * 1024)
  assert.deepEqual(tools.calls.encode, [{ w: 2000, h: 1500, quality: 0.82 }])
  assert.equal(tools.calls.closed, 1)
})

test('compressImage keeps the original when it cannot help', async () => {
  const pdf = photo(6 * MB, 'application/pdf', 'invoice.pdf')
  assert.equal(await compressImage(pdf, { tools: fakeTools() }), pdf)
  const small = photo(200 * 1024)
  assert.equal(await compressImage(small, { tools: fakeTools() }), small)
  const big = photo(MB)
  assert.equal(await compressImage(big, { tools: fakeTools({ outputSize: 990 * 1024 }) }), big)
  assert.equal(await compressImage(big, { tools: fakeTools({ outputSize: null }) }), big)
  const broken = fakeTools({ failDecode: true })
  assert.equal(await compressImage(big, { tools: broken }), big)
  assert.equal(await compressImage(big, { tools: null }), big)
})

test('compressImage leaves files unchanged outside the browser', async () => {
  const big = photo(2 * MB)
  assert.equal(await compressImage(big), big)
})
