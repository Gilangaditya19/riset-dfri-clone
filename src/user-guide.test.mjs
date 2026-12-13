import assert from 'node:assert/strict'
import test from 'node:test'
import { guideSectionId, normalizeGuidePath } from './user-guide.mjs'

test('the guide alias uses the same application route as the canonical path', () => {
  assert.equal(normalizeGuidePath('/guide'), '/user-guide')
  assert.equal(normalizeGuidePath('/user-guide'), '/user-guide')
  assert.equal(normalizeGuidePath('/dashboard'), '/dashboard')
})

test('guide fragments resolve only to guide section IDs', () => {
  assert.equal(guideSectionId('#panduan-0'), 'panduan-0')
  assert.equal(guideSectionId('#panduan-8'), 'panduan-8')
  assert.equal(guideSectionId('#panduan-10'), 'panduan-10')
  for (const invalid of ['', '#panduan-', '#panduan-08', '#panduan-8-extra', '#settings', '#%']) {
    assert.equal(guideSectionId(invalid), null)
  }
})
