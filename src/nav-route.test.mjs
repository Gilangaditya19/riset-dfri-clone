import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activeNavIndex } from './nav-route.mjs'

const dashboard = { href: '/dashboard' }
const operator = [dashboard, { routes: ['/proposals', '/periset'] }, { routes: ['/transactions/approvals', '/kwitanku'] }, { routes: ['/reports/budget-card'] }]
const ketua = [dashboard, { href: '/proposals' }]

test('highlights the operator group for a submenu or nested route', () => {
  assert.equal(activeNavIndex('/dashboard', operator), 0)
  assert.equal(activeNavIndex('/proposals/2/transactions/3', operator), 1)
  assert.equal(activeNavIndex('/periset', operator), 1)
  assert.equal(activeNavIndex('/kwitanku', operator), 2)
  assert.equal(activeNavIndex('/reports/budget-card', operator), 3)
})

test('does not highlight a similarly prefixed route or an item outside the current role’s menu', () => {
  assert.equal(activeNavIndex('/kwitanku-extra', operator), -1)
  assert.equal(activeNavIndex('/settings/profile', operator), -1)
  assert.equal(activeNavIndex('/proposals/2', ketua), 1)
  assert.equal(activeNavIndex('/kwitanku', ketua), -1)
})
