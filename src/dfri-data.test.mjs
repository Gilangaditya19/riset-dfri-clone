import assert from 'node:assert/strict'
import test from 'node:test'
import { createDfriData } from './dfri-data.mjs'

const operator = { id: 'op', email: 'operator@example.test' }
const ketua = { id: 'head', email: 'ketua@example.test' }
const profiles = [
  { id: operator.id, role: 'operator', display_name: 'Operator Demo' },
  { id: ketua.id, role: 'ketua_divisi', display_name: 'Ketua Demo' },
]
const periset = [{ id: '3', researcher_name: 'Periset Fiktif', title: 'Studi Demo', total_fund: 500000,
  budget_items: [{ id: 1, name: 'Anggaran Proposal', amount: 500000 }] }]
const pending = { id: '8', periset_id: '3', budget_item_id: 1, amount: 300000, status: 'PENDING', version: 1 }
const rejected = { ...pending, status: 'REJECTED', reviewer_note: 'Periksa bukti', verified_by: ketua.id, verified_at: '2026-01-20T12:00:00Z' }
const input = { budget_item_id: '1', description: ' Uji coba ', amount: '200000', transaction_date: '2026-01-25', recipient_name: '', spj_link: '' }

function fakeClient(rows, failure) {
  const calls = []
  const client = {
    from(table) {
      const query = { table, filters: [] }
      calls.push(query)
      const builder = {
        select(columns) { query.columns = columns; return builder },
        order(column, options) { query.order = { column, ...options }; return builder },
        range(from, to) { query.range = [from, to]; return builder },
        insert(payload) { query.insert = payload; return builder },
        update(payload) { query.update = payload; return builder },
        delete() { query.delete = true; return builder },
        eq(field, value) { query.filters.push([field, value]); return builder },
        neq(field, value) { query.filters.push([field, value, 'neq']); return builder },
        maybeSingle() { query.single = true; return builder },
        then(resolve) {
          if (failure) return resolve(failure)
          const data = rows[table]
          if (query.single && Array.isArray(data)) {
            const row = data.find(row => query.filters.every(([column, value]) => row[column] === value))
            return resolve({ data: row ? { id: row.id } : null })
          }
          return resolve({ data: query.range ? data.slice(query.range[0], query.range[1] + 1) : data })
        },
      }
      return builder
    },
  }
  return { client, calls }
}

test('routes session changes, sign-in, and local sign-out through Supabase Auth', async () => {
  const calls = []
  let emit
  const api = createDfriData({ auth: {
    onAuthStateChange(callback) {
      emit = callback
      return { data: { subscription: { unsubscribe: () => calls.push('unsubscribe') } } }
    },
    signInWithPassword(payload) { calls.push(payload); return { data: { user: operator } } },
    signOut(options) { calls.push(options); return {} },
  } })
  const users = []
  const unsubscribe = api.subscribe(user => users.push(user))
  emit('INITIAL_SESSION', null)
  assert.deepEqual(await api.signIn(operator.email, 'demo-operator'), { user: operator })
  emit('SIGNED_IN', { user: operator })
  await api.signOut()
  emit('SIGNED_OUT', null)
  unsubscribe()
  assert.deepEqual(users, [null, operator, null])
  assert.deepEqual(calls, [{ email: operator.email, password: 'demo-operator' }, { scope: 'local' }, 'unsubscribe'])
})

test('loads Supabase rows and derives the UI role from the authenticated profile', async () => {
  const { client } = fakeClient({ profiles, periset, transactions: [rejected, pending] })
  const api = createDfriData(client)
  const state = await api.load(ketua)
  assert.equal(state.role, 'ketua')
  assert.equal(state.auth.user.name, 'Ketua Demo')
  assert.equal(state.proposals[0].contract_number, 'DEMO/003')
  assert.deepEqual(state.proposals[0].budget_items[0], { id: 1, proposal_id: 3, name: 'Anggaran Proposal', amount: '500000' })
  assert.equal(state.transactions[0].proposal_id, 3)
  assert.equal(state.transactions[0].amount, '300000')
  assert.deepEqual(state.transactions[0].review, { reviewer: 'Ketua Demo', note: 'Periksa bukti', timestamp: rejected.verified_at })
  assert.equal(state.transactions[1].review, undefined)
  await assert.rejects(api.load({ id: 'unknown' }), /Profil akun/)
})

test('sends only allowed columns for inserts and verification; the server sets review metadata', async () => {
  const { client, calls } = fakeClient({ profiles, periset, transactions: [pending] })
  const api = createDfriData(client)
  const state = await api.load(operator)
  await api.saveResearcher(state, { researcher_name: 'Baru', title: 'Demo', total_fund: '1000' }, null)
  assert.deepEqual(calls.at(-1).insert, { researcher_name: 'Baru', title: 'Demo', total_fund: '1000', budget_items: [{ id: 1, name: 'Anggaran Proposal', amount: '1000' }] })
  await api.saveTransaction(state, state.proposals[0], input, null, 'PENDING')
  assert.deepEqual(calls.at(-1).insert, { ...input, budget_item_id: 1, description: 'Uji coba', recipient_name: 'Periset Fiktif', status: 'PENDING', periset_id: 3 })
  await assert.rejects(api.reviewTransaction(state, 8, 'APPROVED', ''), /Hanya Ketua Divisi/)
  const { client: writer, calls: updates } = fakeClient({ transactions: { id: 8 } })
  await createDfriData(writer).reviewTransaction({ ...state, role: 'ketua' }, 8, 'REJECTED', ' Periksa bukti ')
  assert.deepEqual(updates[0].update, { status: 'REJECTED', reviewer_note: 'Periksa bukti' })
  assert.deepEqual(updates[0].filters, [['id', 8], ['status', 'PENDING'], ['version', 1]])
})

test('does not review a transaction edited after the reviewer loaded it, even if it is still pending', async () => {
  const { client } = fakeClient({ profiles, periset, transactions: [pending] })
  const seen = await createDfriData(client).load(ketua)
  const current = fakeClient({ transactions: [{ ...pending, id: 8, version: 2, amount: 200000 }] })
  const api = createDfriData(current.client)
  for (const decision of ['APPROVED', 'REJECTED']) {
    await assert.rejects(api.reviewTransaction(seen, 8, decision, 'Periksa bukti'), /Transaksi telah diubah, muat ulang/)
  }
  await api.reviewTransaction({ ...seen, transactions: [{ ...seen.transactions[0], version: 2 }] }, 8, 'APPROVED', '')
})

test('surfaces Supabase errors and zero-row updates instead of assuming success', async () => {
  const { client } = fakeClient({ transactions: null })
  await assert.rejects(createDfriData(client).deleteTransaction(8), /Data sudah berubah/)
  const denied = fakeClient({}, { error: { message: 'permission denied' } })
  await assert.rejects(createDfriData(denied.client).load(operator), /permission denied/)
})
