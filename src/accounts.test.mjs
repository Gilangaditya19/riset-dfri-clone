import test from 'node:test'
import assert from 'node:assert/strict'
import { accountLabel, accountSummary, canChangeAccountStatus, filterAccounts, generatePassword, linkableResearchers, mapAccount, normalizeAccountInput, normalizeNewAccountInput, roleLabel } from './accounts.mjs'

const accounts = [
  { id: 'a', email: 'baru@brin.go.id', display_name: null, role: null, disabled: false, researcher_id: null },
  { id: 'b', email: 'ani@brin.go.id', display_name: 'Ani Wijaya', role: 'researcher', disabled: false, researcher_id: '7' },
  { id: 'c', email: 'budi@brin.go.id', display_name: 'Budi', role: 'researcher', disabled: false, researcher_id: null },
  { id: 'd', email: 'demo@brin.go.id', display_name: 'Demo', role: 'operator', disabled: true, researcher_id: null },
  { id: 'e', email: 'ketua@brin.go.id', display_name: 'Ketua', role: 'ketua_divisi', disabled: false, researcher_id: null },
  { id: 'f', email: 'pic@brin.go.id', display_name: 'Pic', role: 'pic', disabled: false, researcher_id: null, pic_pusat_riset_id: '4' },
].map(mapAccount)

test('labels roles in both database and app spelling', () => {
  assert.equal(roleLabel('ketua_divisi'), 'Ketua Divisi')
  assert.equal(roleLabel('ketua'), 'Ketua Divisi')
  assert.equal(roleLabel('finance'), 'Tim Keuangan')
  assert.equal(roleLabel('pic'), 'PIC Pusat Riset')
  assert.equal(accounts.find(a => a.id === 'f').pic_pusat_riset_id, 4)
  assert.equal(roleLabel(null), 'Belum ada role')
  assert.equal(roleLabel('lain'), 'lain')
})

test('maps accounts and falls back to the email as label', () => {
  assert.equal(accounts[1].researcher_id, 7)
  assert.equal(accounts[0].display_name, '')
  assert.equal(accountLabel(accounts[0]), 'baru@brin.go.id')
  assert.equal(accountLabel(accounts[1]), 'Ani Wijaya')
})

test('filters by text and role, including accounts without a role', () => {
  assert.deepEqual(filterAccounts(accounts, { query: 'ANI' }).map(a => a.id), ['b'])
  assert.deepEqual(filterAccounts(accounts, { query: 'brin budi' }).map(a => a.id), ['c'])
  assert.deepEqual(filterAccounts(accounts, { role: 'researcher' }).map(a => a.id), ['b', 'c'])
  assert.deepEqual(filterAccounts(accounts, { role: 'none' }).map(a => a.id), ['a'])
  assert.deepEqual(filterAccounts(accounts, { role: 'disabled' }).map(a => a.id), ['d'])
  assert.deepEqual(filterAccounts(accounts, { role: 'disabled', query: 'ani' }).map(a => a.id), [])
  assert.equal(filterAccounts(accounts).length, 6)
})

test('summarizes active accounts that still need attention', () => {
  assert.deepEqual(accountSummary(accounts), { total: 5, withoutRole: 1, researchersWithoutLink: 1, pics: 1, disabled: 1 })
})

test('keeps the own account and the old demo accounts out of disable and enable', () => {
  assert.equal(canChangeAccountStatus(accounts[1], 'me'), true)
  assert.equal(canChangeAccountStatus(accounts[1], 'b'), false)
  assert.equal(canChangeAccountStatus({ id: 'df010000-0000-4000-8000-000000000002' }, 'me'), false)
  assert.equal(canChangeAccountStatus(undefined, 'me'), false)
})

test('offers only researchers that are free or already linked to this account', () => {
  const researchers = [{ id: 1, profile_id: null }, { id: 2, profile_id: 'b' }, { id: 3, profile_id: 'c' }]
  assert.deepEqual(linkableResearchers(researchers, 'b').map(r => r.id), [1, 2])
  assert.deepEqual(linkableResearchers(researchers, 'x').map(r => r.id), [1])
})

test('validates the account form', () => {
  assert.deepEqual(normalizeAccountInput({ role: 'researcher', display_name: ' Ani ', researcher_id: '7' }), { role: 'researcher', display_name: 'Ani', researcher_id: 7, pusat_riset_id: null })
  assert.deepEqual(normalizeAccountInput({ role: 'finance', display_name: 'Ani', researcher_id: '7' }), { role: 'finance', display_name: 'Ani', researcher_id: null, pusat_riset_id: null })
  assert.deepEqual(normalizeAccountInput({ role: 'researcher', display_name: 'Ani', researcher_id: '' }), { role: 'researcher', display_name: 'Ani', researcher_id: null, pusat_riset_id: null })
  assert.deepEqual(normalizeAccountInput({ role: 'pic', display_name: 'Pic', researcher_id: '7', pusat_riset_id: '4' }), { role: 'pic', display_name: 'Pic', researcher_id: null, pusat_riset_id: 4 })
  assert.deepEqual(normalizeAccountInput({ role: 'admin', display_name: 'Ani', pusat_riset_id: '4' }).pusat_riset_id, null)
  assert.throws(() => normalizeAccountInput({ role: 'pic', display_name: 'Pic', pusat_riset_id: '' }), /pusat riset yang dipegang PIC/)
  assert.throws(() => normalizeAccountInput({ role: 'pic', display_name: 'Pic', pusat_riset_id: 'x' }), /pusat riset yang dipegang PIC/)
  assert.throws(() => normalizeAccountInput({ role: 'ketua', display_name: 'Ani' }), /role yang valid/)
  assert.throws(() => normalizeAccountInput({ role: 'admin', display_name: '  ' }), /nama tampilan/)
  assert.throws(() => normalizeAccountInput({ role: 'admin', display_name: 'x'.repeat(121) }), /120 karakter/)
})

test('validates a new account and generates readable passwords', () => {
  assert.deepEqual(normalizeNewAccountInput({ email: ' Ani@Brin.GO.id ', password: 'rahasia', role: 'pic', display_name: 'Ani', pusat_riset_id: '3' }, 6),
    { email: 'ani@brin.go.id', password: 'rahasia', role: 'pic', display_name: 'Ani', researcher_id: null, pusat_riset_id: 3 })
  for (const email of ['', 'ani', 'ani@brin', 'a b@x.id']) assert.throws(() => normalizeNewAccountInput({ email, password: 'rahasia', role: 'admin', display_name: 'A' }, 6), /email yang valid/)
  assert.throws(() => normalizeNewAccountInput({ email: 'a@x.id', password: '12345', role: 'admin', display_name: 'A' }, 6), /minimal 6/)
  assert.throws(() => normalizeNewAccountInput({ email: 'a@x.id', password: 'x'.repeat(73), role: 'admin', display_name: 'A' }, 6), /maksimal 72/)
  assert.throws(() => normalizeNewAccountInput({ email: 'a@x.id', password: 'rahasia', role: 'pic', display_name: 'A' }, 6), /dipegang PIC/)
  const passwords = new Set(Array.from({ length: 20 }, () => generatePassword()))
  assert.equal(passwords.size, 20)
  for (const password of passwords) assert.match(password, /^[a-km-zA-HJ-NP-Z2-9]{12}$/)
})
