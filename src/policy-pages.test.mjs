import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'

// Halaman publik untuk Branding layar izin Google (home page, privacy policy, terms of service).
const page = name => fs.readFileSync(new URL('../public/' + name, import.meta.url), 'utf8')

test('privacy and terms pages describe the drive.file access and link each other', () => {
  const privacy = page('privacy.html')
  const terms = page('terms.html')
  for (const html of [privacy, terms]) {
    assert.match(html, /<html lang="id">/)
    assert.match(html, /href="\/"/)
    // Repo dan halaman ini publik: tidak boleh memuat alamat email siapa pun.
    assert.doesNotMatch(html, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)
    assert.doesNotMatch(html, /<script/i)
  }
  assert.match(privacy, /<code>drive\.file<\/code>/)
  assert.match(privacy, /Limited Use/)
  assert.match(privacy, /https:\/\/developers\.google\.com\/terms\/api-services-user-data-policy/)
  assert.match(privacy, /https:\/\/myaccount\.google\.com\/permissions/)
  assert.match(privacy, /href="\/terms\.html"/)
  assert.match(terms, /href="\/privacy\.html"/)
})
