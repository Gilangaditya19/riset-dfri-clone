import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import postcss from 'postcss'

test('contains Kwitanku stacking layers below the portal masthead', () => {
  const css = postcss.parse(readFileSync(new URL('./style.css', import.meta.url), 'utf8'))
  const workspace = css.nodes.find(rule => rule.selector === '.kwitanku-workspace')
  const masthead = css.nodes.find(rule => rule.selector === '.site-masthead')
  assert.equal(workspace?.nodes.find(decl => decl.prop === 'isolation')?.value, 'isolate')
  assert.ok(Number(masthead?.nodes.find(decl => decl.prop === 'z-index')?.value) > 0)
})
