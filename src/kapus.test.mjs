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

test('Ketua Divisi saves the Kapus profile on one center and its own contact', async () => {
  const calls = []
  const api = createDfriData(client(calls))
  const state = { role: 'ketua', auth: { user: { id: 'me' } }, centers: [
    { id: 1, name: 'Pusat A', head_profile_id: 'me' },
    { id: 2, name: 'Pusat B', head_profile_id: null },
    { id: 3, name: 'Pusat C', head_profile_id: 'other', head_account_name: 'Dr. C' },
  ] }
  const input = { center_id: '2', head_name: 'Dr. Saya', head_nip: '197501012000031001', head_title: '', head_rank: 'Pembina', signature_city: 'Bogor', phone: '0812', contact_email: '' }
  await api.saveKapusProfile(state, input)
  assert.deepEqual(calls.map(call => [call.table, call.update, call.filters]), [
    ['pusat_riset', { head_profile_id: null }, [['id', 1], ['head_profile_id', 'me']]],
    ['pusat_riset', { head_name: 'Dr. Saya', head_nip: '197501012000031001', head_title: null, head_rank: 'Pembina', signature_city: 'Bogor', head_profile_id: 'me' }, [['id', 2]]],
    ['profiles', { phone: '0812', contact_email: null }, [['id', 'me']]],
  ])
  await assert.rejects(api.saveKapusProfile(state, { ...input, center_id: '3' }), /sudah memiliki Kepala Pusat Riset \(Dr\. C\)/)
  await assert.rejects(api.saveKapusProfile(state, { ...input, head_nip: '' }), /NIP/)
  await assert.rejects(api.saveKapusProfile({ ...state, role: 'operator' }, input), /Ketua Divisi/)
})
