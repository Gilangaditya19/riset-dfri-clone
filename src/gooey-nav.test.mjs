import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drainSource } from './gooey-nav/transfer.mjs'

test('completing flight after a long frame drains the remaining outgoing mass', () => {
  const source = { mass: 1, outgoing: 1 }
  const drop = { mass: 1, given: 0 }
  drainSource(source, drop, 0.05 / 0.09)
  assert.ok(source.mass > 0)
  assert.ok(source.outgoing > 0)
  drainSource(source, drop, 1)
  assert.deepEqual(source, { mass: 0, outgoing: 0 })
  assert.equal(drop.given, 1)
})
