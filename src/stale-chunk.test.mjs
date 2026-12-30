import assert from 'node:assert/strict'
import test from 'node:test'
import { isChunkLoadError, reloadOnceForStaleChunk } from './stale-chunk.mjs'

const memoryStorage = () => {
  const values = new Map()
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

test('missing page files from an older deploy are recognised in each browser', () => {
  assert.equal(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/RpdRequests-abc.js')), true)
  assert.equal(isChunkLoadError(new TypeError('Importing a module script failed.')), true)
  assert.equal(isChunkLoadError(new TypeError('error loading dynamically imported module: https://x/a.js')), true)
  assert.equal(isChunkLoadError(new Error('Unable to preload CSS for /assets/a.css')), true)
  assert.equal(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'map')")), false)
  assert.equal(isChunkLoadError(undefined), false)
})

test('a stale page reloads once and not again within ten seconds', () => {
  const storage = memoryStorage()
  let reloads = 0
  const reload = () => { reloads += 1 }
  assert.equal(reloadOnceForStaleChunk(storage, 100_000, reload), true)
  assert.equal(reloadOnceForStaleChunk(storage, 105_000, reload), false)
  assert.equal(reloads, 1)
  assert.equal(reloadOnceForStaleChunk(storage, 111_000, reload), true)
  assert.equal(reloads, 2)
})
