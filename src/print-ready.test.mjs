import assert from 'node:assert/strict'
import test from 'node:test'
import { printImagesReady, waitForPrintImages } from './print-ready.mjs'

const root = ({ loading = false, images = [] }) => ({
  querySelector: selector => selector === '.rpd-image-loading' && loading ? {} : null,
  querySelectorAll: () => images,
})

test('print waits until RPD images have URLs and have loaded', async () => {
  assert.equal(printImagesReady(null), true)
  assert.equal(printImagesReady(root({ images: [{ complete: true }] })), true)
  assert.equal(printImagesReady(root({ loading: true })), false)
  assert.equal(printImagesReady(root({ images: [{ complete: true }, { complete: false }] })), false)

  const state = { loading: true, images: [] }
  const live = { querySelector: s => s === '.rpd-image-loading' && state.loading ? {} : null, querySelectorAll: () => state.images }
  let sleeps = 0
  const sleep = async () => { sleeps += 1; if (sleeps === 2) state.loading = false }
  assert.equal(await waitForPrintImages(live, { sleep }), true)
  assert.equal(sleeps, 2)
  assert.equal(await waitForPrintImages(root({ loading: true }), { timeout: 600, interval: 200, sleep: async () => {} }), false)
})
