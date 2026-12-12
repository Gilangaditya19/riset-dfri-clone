import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { RocketLoader } from './rocket-loader.mjs'

test('the status announces loading while the decorative rocket is hidden from assistive technology', () => {
  const html = renderToStaticMarkup(RocketLoader({}))
  assert.match(html, /role="status"/)
  assert.match(html, /class="rocket-loader-label">Memuat…</)
  assert.match(html, /<svg[^>]*aria-hidden="true"[^>]*focusable="false"/)
})
