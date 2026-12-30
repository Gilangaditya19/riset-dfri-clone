import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeContact, normalizeKapusFields, ownKapusCenter } from './kapus.mjs'
import { createDfriData } from './dfri-data.mjs'

test('Kapus fields and contact are trimmed and validated', () => {
  assert.deepEqual(normalizeKapusFields({ head_name: ' Dr. A ', head_nip: '1975 0101 2000 031001', head_title: '', head_rank: ' Pembina (IV/a) ', signature_city: 'Bogor' }),
    { head_name: 'Dr. A', head_nip: '197501012000031001', head_title: null, head_rank: 'Pembina (IV/a)', signature_city: 'Bogor' })
  assert.throws(() => normalizeKapusFields({ head_title: 'x'.repeat(201) }), /Jabatan/)
  assert.deepEqual(normalizeContact({ phone: ' 0812 ', contact_email: 'a@brin.go.id' }), { phone: '0812', contact_email: 'a@brin.go.id' })
  assert.deepEqual(normalizeContact({}), { phone: null, contact_email: null })
  assert.throws(() => normalizeContact({ contact_email: 'bukan' }), /surel/)
  assert.equal(ownKapusCenter([{ id: 1, head_profile_id: 'x' }, { id: 2, head_profile_id: 'me' }], 'me').id, 2)
})

function client(calls) {
  return {
    from(table) {
      const query = { table, filters: [] }
      calls.push(query)
      const builder = {
        update(payload) { query.update = payload; return builder },
        eq(field, value) { query.filters.push([field, value]); return builder },
        select() { return builder },
        maybeSingle() { return builder },
        then(resolve) { return resolve({ data: { id: 1 } }) },
      }
      return builder
    },
  }
}

test('Kepala Pusat Riset saves the signer data of its own center and its own contact', async () => {
  const calls = []
  const api = createDfriData(client(calls))
  const state = { role: 'kapus', auth: { user: { id: 'me' } }, centers: [
    { id: 1, name: 'Pusat A', head_profile_id: 'other' },
    { id: 2, name: 'Pusat B', head_profile_id: 'me' },
  ] }
  // center_id dari form lama diabaikan: pusat riset Kapus diatur di Kelola Akun.
  const input = { center_id: '1', head_name: 'Dr. Saya', head_nip: '197501012000031001', head_title: '', head_rank: 'Pembina', signature_city: 'Bogor', phone: '0812', contact_email: '' }
  await api.saveKapusProfile(state, input)
  assert.deepEqual(calls.map(call => [call.table, call.update, call.filters]), [
    ['pusat_riset', { head_name: 'Dr. Saya', head_nip: '197501012000031001', head_title: null, head_rank: 'Pembina', signature_city: 'Bogor' }, [['id', 2], ['head_profile_id', 'me']]],
    ['profiles', { phone: '0812', contact_email: null }, [['id', 'me']]],
  ])
  await assert.rejects(api.saveKapusProfile({ ...state, centers: [state.centers[0]] }, input), /belum ditautkan ke pusat riset/)
  await assert.rejects(api.saveKapusProfile(state, { ...input, head_nip: '' }), /NIP/)
  await assert.rejects(api.saveKapusProfile({ ...state, role: 'ketua' }, input), /Hanya akun Kepala Pusat Riset/)
})

test('Kepala Pusat Riset routes and review rights stay inside its own center', async () => {
  const { canAccessRoute, canManageRpd, canManageResearchers, canManagePurchases, canReviewRpd, canReviewSppd, canViewPurchases,
    canViewRpdSignatures, canViewSppd, canVerifyTransaction, managesResearcher, reviewsResearcher } = await import('./demo.mjs')
  for (const path of ['/dashboard', '/proposals', '/proposals/3', '/periset', '/rpd', '/sppd', '/purchases', '/transactions/approvals', '/transactions/rpd', '/verifikasi/9', '/settings/profile', '/user-guide']) {
    assert.equal(canAccessRoute('kapus', path), true, path)
  }
  for (const path of ['/accounts', '/jenis-anggaran', '/transactions/sppd', '/kwitanku', '/reports/budget-card']) assert.equal(canAccessRoute('kapus', path), false, path)
  assert.deepEqual([canReviewRpd, canReviewSppd, canViewPurchases, canViewRpdSignatures, canViewSppd].map(can => can('kapus')), [true, true, true, true, true])
  assert.deepEqual([canManageRpd, canManageResearchers, canManagePurchases].map(can => can('kapus')), [false, false, false])
  const state = { role: 'kapus', picCenterId: 5, auth: { user: { id: 'me' } }, researchers: [{ id: 2, pusat_riset_id: 5 }, { id: 3, pusat_riset_id: 6 }] }
  assert.equal(reviewsResearcher(state, 2), true)
  assert.equal(reviewsResearcher(state, 3), false)
  assert.equal(reviewsResearcher({ ...state, picCenterId: null }, 2), false)
  assert.equal(managesResearcher(state, { pusat_riset_id: 5 }), false)
  assert.equal(canVerifyTransaction(state, { researcher_id: 2, created_by: 'other' }), true)
  assert.equal(canVerifyTransaction(state, { researcher_id: 2, created_by: 'me' }), false)
  assert.equal(canVerifyTransaction(state, { researcher_id: 3, created_by: 'other' }), false)
  const { transactionNotifications } = await import('./transaction-notifications.mjs')
  assert.deepEqual(transactionNotifications([
    { id: 1, status: 'PENDING', researcher_id: 2, created_by: 'other', version: 1, description: 'A' },
    { id: 2, status: 'PENDING', researcher_id: 3, created_by: 'other', version: 1, description: 'B' },
    { id: 3, status: 'PENDING', researcher_id: null, created_by: 'other', version: 1, description: 'Debet' },
  ], 'kapus', 'me', state).map(notice => notice.transactionId), [1])
})

test('accounts: Kepala Pusat Riset needs the center it leads', async () => {
  const { normalizeAccountInput, roleLabel } = await import('./accounts.mjs')
  assert.equal(roleLabel('kapus'), 'Kepala Pusat Riset')
  assert.deepEqual(normalizeAccountInput({ role: 'kapus', display_name: ' Dr. K ', pusat_riset_id: '4' }),
    { role: 'kapus', display_name: 'Dr. K', researcher_id: null, pusat_riset_id: 4 })
  assert.throws(() => normalizeAccountInput({ role: 'kapus', display_name: 'K' }), /dipimpin Kepala Pusat Riset/)
  assert.deepEqual(normalizeAccountInput({ role: 'finance', display_name: 'F', pusat_riset_id: '4' }).pusat_riset_id, null)
})
