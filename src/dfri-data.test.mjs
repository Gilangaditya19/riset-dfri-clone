import assert from 'node:assert/strict'
import test from 'node:test'
import { createDfriData, researcherBudget, researcherNamesById } from './dfri-data.mjs'

const operator = { id: 'op', email: 'operator-fixture@example.test' }
const ketua = { id: 'head', email: 'ketua-fixture@example.test' }
const finance = { id: 'finance', email: 'finance-fixture@example.test' }
const researcherUser = { id: 'researcher', email: 'researcher-fixture@example.test' }
const program = { id: 'program', email: 'program-fixture@example.test' }
const profiles = [
  { id: operator.id, role: 'operator', display_name: 'Operator Demo' },
  { id: ketua.id, role: 'ketua_divisi', display_name: 'Ketua Demo' },
  { id: finance.id, role: 'finance', display_name: 'Tim Keuangan Demo' },
  { id: researcherUser.id, role: 'researcher', display_name: 'Periset Demo' },
  { id: 'program', role: 'program', display_name: 'Tim Program Demo' },
  { id: 'admin', role: 'admin', display_name: 'Administrator Demo' },
]
const periset = [{ id: '3', pusat_riset_id: '5', researcher_name: 'Periset Fiktif', title: 'Studi Demo', total_fund: 500000, contract_number: 'DEMO/003', fiscal_year: '2027', program_project_id: 'PROGRAM-03',
  budget_items: [{ id: 1, name: 'Anggaran Proposal', amount: 500000 }] }]
const pending = { id: '8', periset_id: '3', budget_item_id: 1, amount: 300000, status: 'PENDING', version: 1 }
const rejected = { ...pending, status: 'REJECTED', reviewer_note: 'Periksa bukti', verified_by: ketua.id, verified_at: '2026-01-20T12:00:00Z' }
const input = { budget_item_id: '1', description: ' Uji coba ', amount: '200000', transaction_date: '2026-01-25', recipient_name: '', spj_link: '', transaction_number: 'TRX/01', transaction_kind: 'KREDIT', procurement_method: 'SWAKELOLA', proposed_by: 'Periset' }
const pusat_riset = [{ id: '5', name: 'Pusat Demo' }]
const researchers = [{ id: '2', name: 'Nama Periset', pusat_riset_id: '5', proposal_id: '3', pagu: 250000 }]
const rpdItems = [{ item_id: 'item-1', item_name: 'Kabel', image_path: null, technical_specification: '40 PIN',
  brand_type: 'CNC', justification: 'Komponen prototipe', quantity: 2, unit: 'meter', estimated_unit_price: 32000, origin: 'domestic',
  estimated_total: 64000, receiving_location: 'Pusat Riset', reference_url: null }]

function fakeClient(rows, failure) {
  const calls = []
  const client = {
    functions: {
      invoke(name, options) {
        calls.push({ invoke: name, options })
        // drive-storage dianggap belum dipasang kecuali data uji memberi __drive.
        if (name === 'drive-storage') return Promise.resolve(rows.__drive ?? { data: null, error: { context: { status: 503, json: async () => ({ code: 'DRIVE_NOT_CONFIGURED' }) } } })
        return Promise.resolve(rows.__invoke ?? { data: null, error: null })
      },
    },
    storage: {
      from(bucket) {
        return {
          upload(path, file, options) { calls.push({ bucket, upload: path, options }); return { data: { path } } },
          remove(paths) { calls.push({ bucket, remove: paths }); return {} },
          createSignedUrl(path, expires) { calls.push({ bucket, sign: path, expires }); return { data: { signedUrl: 'https://signed.example.test/' + path } } },
        }
      },
    },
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
        is(field, value) { query.filters.push([field, value, 'is']); return builder },
        neq(field, value) { query.filters.push([field, value, 'neq']); return builder },
        single() { query.single = true; return builder },
        maybeSingle() { query.single = true; return builder },
        then(resolve) {
          if (failure) return resolve(failure)
          if (rows[table]?.error) return resolve(rows[table])
          // Tanpa data uji jenis anggaran, tabelnya dianggap belum dipasang (BKU/RIIM tetap berlaku).
          if (table === 'jenis_anggaran' && !Object.hasOwn(rows, table)) return resolve({ data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.jenis_anggaran' in the schema cache" } })
          const data = Object.hasOwn(rows, table) ? rows[table] : { pusat_riset, researchers, rpd_requests: [], purchase_items: [], purchase_documents: [], purchase_cancellations: [], rpd_admin_fees: [], purchase_payments: [], purchase_payment_items: [], kwitansi_settings: [], purchase_kwitansi_files: [], rpd_signature_status: [], rpd_signed_documents: [], sppd_requests: [], sppd_realizations: [], sppd_documents: [], tim_program_people: [] }[table]
          if (query.single && Array.isArray(data)) {
            const row = data.find(row => query.filters.every(([column, value, operator]) =>
              operator === 'is' ? row[column] === value : value !== null && row[column] === value))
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
  assert.deepEqual(await api.signIn(operator.email, 'fixture-password'), { user: operator })
  emit('SIGNED_IN', { user: operator })
  await api.signOut()
  emit('SIGNED_OUT', null)
  unsubscribe()
  assert.deepEqual(users, [null, operator, null])
  assert.deepEqual(calls, [{ email: operator.email, password: 'fixture-password' }, { scope: 'local' }, 'unsubscribe'])
})

test('refreshes on transaction events and successful subscriptions and removes the channel', () => {
  let change
  let status
  const channel = {
    on(type, filter, callback) {
      assert.equal(type, 'postgres_changes')
      assert.deepEqual(filter, { event: '*', schema: 'public', table: 'transactions' })
      change = callback
      return channel
    },
    subscribe(callback) { status = callback; return channel },
  }
  const removed = []
  const api = createDfriData({
    channel(name) { assert.match(name, /^dfri-transactions:\d+$/); return channel },
    removeChannel(target) { removed.push(target) },
  })
  let refreshes = 0
  const unsubscribe = api.subscribeToTransactions(() => { refreshes++ })
  status('SUBSCRIBED')
  change({ eventType: 'UPDATE' })
  status('TIMED_OUT')
  status('SUBSCRIBED')
  assert.equal(refreshes, 3)
  unsubscribe()
  assert.deepEqual(removed, [channel])
})

test('refreshes only transaction notification data without reloading edit snapshots', async () => {
  const rows = { profiles, periset, transactions: [pending] }
  const { client, calls } = fakeClient(rows)
  const api = createDfriData(client)
  const editing = await api.load(ketua)
  calls.length = 0
  rows.transactions = [rejected, { ...pending, id: '9', periset_id: null }]

  const notices = await api.loadNotificationTransactions()
  assert.deepEqual(calls.map(({ table, columns }) => [table, columns]), [
    ['transactions', 'id,periset_id,researcher_id,version,status,description,created_by,transaction_date,verified_at'],
  ])
  assert.deepEqual(notices.map(({ id, proposal_id, status, review }) => [id, proposal_id, status, review?.timestamp]), [
    [8, 3, 'REJECTED', rejected.verified_at],
    [9, null, 'PENDING', undefined],
  ])
  assert.equal(editing.transactions[0].status, 'PENDING')
})

test('loads linked researcher contact and RPD requests with the user workspace', async () => {
  const request = { id: '12', researcher_id: '2', proposal_id: '3', items: rpdItems, status: 'PENDING', created_by: researcherUser.id, version: 1 }
  const { client } = fakeClient({
    profiles, periset, transactions: [], researchers: [{ ...researchers[0], profile_id: researcherUser.id, phone: '08123456789' }],
    rpd_requests: [request],
  })
  const state = await createDfriData(client).load(researcherUser)
  assert.equal(state.auth.user.phone, '08123456789')
  assert.deepEqual(state.rpdRequests, [{ ...request, id: 12, researcher_id: 2, proposal_id: 3 }])
})

test('loads RPD notification rows independently from transaction notifications', async () => {
  const request = { id: '12', researcher_id: '2', proposal_id: '3', status: 'PENDING', created_by: researcherUser.id, version: 1, updated_at: '2026-12-17T10:00:00Z' }
  const { client, calls } = fakeClient({ rpd_requests: [request] })
  const rows = await createDfriData(client).loadNotificationRpdRequests()
  assert.deepEqual(calls.map(({ table, columns }) => [table, columns]), [
    ['rpd_requests', 'id,researcher_id,proposal_id,status,reviewer_note,created_by,version,updated_at,reviewed_at'],
  ])
  assert.deepEqual(rows, [{ ...request, id: 12, researcher_id: 2, proposal_id: 3 }])
})

test('researchers can save an RPD draft or submission only for their linked proposal', async () => {
  const linked = { ...researchers[0], id: 2, proposal_id: 3, profile_id: researcherUser.id }
  const { client, calls } = fakeClient({ researchers: [linked], rpd_requests: [] })
  const api = createDfriData(client)
  const state = { role: 'researcher', auth: { user: { id: researcherUser.id } }, researchers: [linked],
    proposals: [{ id: 3 }], rpdRequests: [] }
  await api.saveRpdRequest(state, { status: 'PENDING', items: rpdItems }, null)
  const insert = calls.find(call => call.table === 'rpd_requests' && call.insert)
  assert.equal(insert.insert.researcher_id, 2)
  assert.equal(insert.insert.proposal_id, 3)
  assert.equal(insert.insert.status, 'PENDING')
  assert.equal(insert.insert.items[0].estimated_total, 64000)
  assert.equal(Object.hasOwn(insert.insert, 'reviewer_note'), false)
  await api.saveRpdRequest(state, { status: 'DRAFT', items: rpdItems }, null)
  assert.equal(calls.filter(call => call.table === 'rpd_requests' && call.insert)[1].insert.status, 'DRAFT')
  await assert.rejects(api.saveRpdRequest({ ...state, researchers: [] }, { status: 'DRAFT', items: rpdItems }, null), /belum ditautkan/)
})

test('editing a reviewed RPD request resubmits it with optimistic status and version checks', async () => {
  const request = { id: 12, researcher_id: 2, proposal_id: 3, items: rpdItems, status: 'APPROVED', version: 5 }
  const linked = { ...researchers[0], id: 2, proposal_id: 3, profile_id: researcherUser.id }
  const { client, calls } = fakeClient({ rpd_requests: [request] })
  await createDfriData(client).saveRpdRequest({
    role: 'researcher', auth: { user: { id: researcherUser.id } }, researchers: [linked],
    proposals: [{ id: 3 }], rpdRequests: [request],
  }, { status: 'DRAFT', items: rpdItems }, request.id)
  assert.deepEqual(calls[0].update, { researcher_id: 2, proposal_id: 3, items: rpdItems, status: 'PENDING' })
  assert.deepEqual(calls[0].filters, [['id', 12], ['status', 'APPROVED'], ['version', 5]])
})

test('operators can create and edit RPD requests for a selected researcher', async () => {
  const researcher = { ...researchers[0], id: 2, proposal_id: 3 }
  const otherResearcher = { ...researcher, id: 4, name: 'Periset Lain' }
  const request = { id: 12, researcher_id: 2, proposal_id: 3, items: rpdItems, status: 'APPROVED', version: 5 }
  const { client, calls } = fakeClient({ rpd_requests: [] })
  const api = createDfriData(client)
  const state = {
    role: 'operator', auth: { user: { id: operator.id } }, researchers: [researcher, otherResearcher],
    proposals: [{ id: 3 }], rpdRequests: [],
  }
  await api.saveRpdRequest(state, { researcher_id: 2, status: 'PENDING', items: rpdItems }, null)
  assert.deepEqual(calls[0].insert, {
    researcher_id: 2, proposal_id: 3, status: 'PENDING', items: rpdItems,
  })

  const { client: editClient, calls: editCalls } = fakeClient({ rpd_requests: [request] })
  await createDfriData(editClient).saveRpdRequest({ ...state, rpdRequests: [request] },
    { researcher_id: 2, status: 'PENDING', items: rpdItems }, request.id)
  assert.deepEqual(editCalls[0].update, {
    researcher_id: 2, proposal_id: 3, status: 'PENDING', items: rpdItems,
  })
  await assert.rejects(api.saveRpdRequest({ ...state, rpdRequests: [request] },
    { researcher_id: 4, status: 'PENDING', items: rpdItems }, request.id), /tidak ditemukan/)
})

test('RPD contact updates are limited to the linked researcher record', async () => {
  const linked = { ...researchers[0], profile_id: researcherUser.id }
  const { client, calls } = fakeClient({ researchers: [linked] })
  const api = createDfriData(client)
  await api.updateRpdContact({ role: 'researcher', auth: { user: { id: researcherUser.id } }, researchers: [linked] }, '08123456789')
  assert.deepEqual(calls[0].update, { phone: '08123456789' })
  await assert.rejects(api.updateRpdContact({ role: 'operator', auth: { user: { id: operator.id } }, researchers: [] }, '08123456789'), /Hanya periset/)
})

test('only operators/admins can review pending RPD and rejection requires a note', async () => {
  const request = { id: 12, proposal_id: 3, researcher_id: 2, status: 'PENDING', version: 4 }
  const { client, calls } = fakeClient({ rpd_requests: [request] })
  const api = createDfriData(client)
  const state = { role: 'operator', rpdRequests: [request] }
  await assert.rejects(api.reviewRpdRequest(state, 12, 'REJECTED', '  '), /Isi catatan/)
  await api.reviewRpdRequest(state, 12, 'APPROVED', '')
  assert.deepEqual(calls[0].update, { status: 'APPROVED', reviewer_note: '' })
  await assert.rejects(api.reviewRpdRequest({ ...state, role: 'program' }, 12, 'APPROVED', ''), /operator, admin, PIC, atau Kepala Pusat Riset/)
})

test('RPD review saves item marks and needs one purchasable item to approve', async () => {
  const items = [{ item_id: 'a', item_name: 'A' }, { item_id: 'b', item_name: 'B', category: 'bahan' }]
  const request = { id: 12, proposal_id: 3, researcher_id: 2, status: 'PENDING', version: 4, items }
  const { client, calls } = fakeClient({ rpd_requests: [request] })
  const api = createDfriData(client)
  const state = { role: 'pic', rpdRequests: [request] }
  await assert.rejects(api.reviewRpdRequest(state, 12, 'APPROVED', '', { a: { purchasable: false }, b: { purchasable: false } }), /minimal satu barang/)
  assert.equal(calls.length, 0)
  await api.reviewRpdRequest(state, 12, 'APPROVED', '', { a: { purchasable: false, category: 'modal' } })
  assert.deepEqual(calls[0].update, { status: 'APPROVED', reviewer_note: '', items: [
    { item_id: 'a', item_name: 'A', purchasable: false, category: 'modal' },
    { item_id: 'b', item_name: 'B', purchasable: true, category: 'bahan' },
  ] })
  await api.saveRpdItemMarks(state, 12, { b: { category: 'modal' } })
  assert.deepEqual(calls[1].update, { items: [{ item_id: 'a', item_name: 'A', purchasable: true }, { item_id: 'b', item_name: 'B', purchasable: true, category: 'modal' }] })
  await assert.rejects(api.saveRpdItemMarks({ ...state, role: 'researcher' }, 12, {}), /menandai barang/)
})

test('loads purchase recap rows and documents for finance and admin', async () => {
  const purchase = { id: '20', rpd_request_id: '12', researcher_id: '2', proposal_id: '3', rpd_item_id: 'item-1', item_snapshot: rpdItems[0], status: 'BELUM_DIBELI', version: 1 }
  const document = { id: '30', purchase_item_id: '20', document_type: 'INVOICE', storage_path: 'operator/file.pdf', original_name: 'invoice.pdf', mime_type: 'application/pdf', size_bytes: 1024 }
  const cancelled = { id: '31', purchase_item_id: '20', cancellation_id: '5', document_type: 'INVOICE', storage_path: 'operator/batal.pdf', original_name: 'batal.pdf', mime_type: 'application/pdf', size_bytes: 10 }
  const cancellation = { id: '5', purchase_item_id: '20', note: 'Stok habis', cancelled_by: 'op', cancelled_at: '2026-12-29T03:00:00Z' }
  const { client, calls } = fakeClient({
    profiles, periset, transactions: [], purchase_items: [purchase], purchase_documents: [document, cancelled], purchase_cancellations: [cancellation],
    rpd_requests: [{ id: '12', researcher_id: '2', proposal_id: '3', items: rpdItems, status: 'APPROVED' }],
  })
  const state = await createDfriData(client).load(finance)
  assert.deepEqual(state.purchaseItems, [{ ...purchase, id: 20, rpd_request_id: 12, researcher_id: 2, proposal_id: 3 }])
  assert.deepEqual(state.purchaseDocuments, [{ ...document, id: 30, purchase_item_id: 20, cancellation_id: null }, { ...cancelled, id: 31, purchase_item_id: 20, cancellation_id: 5 }])
  assert.equal(state.purchaseCancellationsAvailable, true)
  assert.deepEqual(state.purchaseCancellations, [{ ...cancellation, id: 5, purchase_item_id: 20, payment_id: null, refund_amount: null, cancelled_by_name: 'Operator Demo' }])
  assert.ok(calls.some(call => call.table === 'purchase_items'))
  assert.ok(calls.some(call => call.table === 'purchase_documents'))

  const researcherState = await createDfriData(client).load(researcherUser)
  assert.deepEqual(researcherState.purchaseItems, [])
  assert.deepEqual(researcherState.purchaseDocuments, [])
  assert.deepEqual(researcherState.purchaseCancellations, [])
})

test('keeps Rekap Pembelian working before the seller-cancellation table exists', async () => {
  const { client } = fakeClient({ profiles, periset, transactions: [],
    purchase_cancellations: { error: { code: 'PGRST205', message: 'Could not find public.purchase_cancellations' } } })
  const state = await createDfriData(client).load(operator)
  assert.equal(state.purchaseAvailable, true)
  assert.equal(state.purchaseCancellationsAvailable, false)
  assert.deepEqual(state.purchaseCancellations, [])
})

test('seller cancellation goes through the database function with the loaded version', async () => {
  const calls = []
  const api = createDfriData({ rpc(name, params) { calls.push([name, params]); return { data: '9', error: null } } })
  const bought = { id: 20, status: 'SUDAH_DIBELI', version: 3 }
  const state = { role: 'pic', purchaseItems: [bought, { id: 21, status: 'BELUM_DIBELI', version: 1 }] }
  assert.equal(await api.cancelPurchaseBySeller(state, '20', '  Stok habis '), 9)
  assert.equal(await api.cancelPurchaseBySeller(state, 20, '   '), 9)
  assert.deepEqual(calls, [
    ['cancel_purchase_by_seller', { p_purchase_item_id: 20, p_version: 3, p_note: 'Stok habis' }],
    ['cancel_purchase_by_seller', { p_purchase_item_id: 20, p_version: 3, p_note: null }],
  ])
  await assert.rejects(api.cancelPurchaseBySeller(state, 21, ''), /sudah dibeli/)
  await assert.rejects(api.cancelPurchaseBySeller(state, 20, 'x'.repeat(501)), /500 karakter/)
  await assert.rejects(api.cancelPurchaseBySeller({ ...state, role: 'kapus' }, 20, ''), /operator, admin, atau PIC/)
  assert.equal(calls.length, 2)
})

test('an optional invoice can be attached to a seller cancellation of the same item', async () => {
  const { client, calls } = fakeClient({ purchase_documents: [] })
  const api = createDfriData(client)
  const state = { role: 'operator', auth: { user: { id: 'operator-id' } }, purchaseItems: [{ id: 20 }, { id: 21 }],
    purchaseCancellations: [{ id: 5, purchase_item_id: 20 }] }
  const file = new File(['%PDF'], 'batal.pdf', { type: 'application/pdf' })
  await api.uploadPurchaseDocument(state, 20, 'INVOICE', file, 5)
  assert.equal(calls.find(call => call.insert).insert.cancellation_id, 5)
  await assert.rejects(api.uploadPurchaseDocument(state, 21, 'INVOICE', file, 5), /Pembatalan barang tidak ditemukan/)
  await assert.rejects(api.uploadPurchaseDocument(state, 20, 'TANDA_TERIMA', file, 5), /Pembatalan barang tidak ditemukan/)
  await api.uploadPurchaseDocument(state, 21, 'TANDA_TERIMA', file)
  assert.equal(Object.hasOwn(calls.filter(call => call.insert).at(-1).insert, 'cancellation_id'), false)
})

test('keeps the workspace usable when either purchase table is missing', async () => {
  for (const table of ['purchase_items', 'purchase_documents']) {
    for (const code of ['PGRST205', '42P01']) {
      const { client } = fakeClient({ profiles, periset, transactions: [],
        [table]: { error: { code, message: `Could not find public.${table}` } } })
      const state = await createDfriData(client).load(operator)
      assert.equal(state.purchaseAvailable, false)
      assert.deepEqual(state.purchaseItems, [])
      assert.deepEqual(state.purchaseDocuments, [])
      assert.equal(state.proposals.length, 1)
    }
  }
})

test('does not hide purchase permission or unrelated schema errors', async () => {
  for (const error of [
    { code: '42501', message: 'permission denied for purchase_items' },
    { code: 'PGRST205', message: 'Could not find public.unrelated_table' },
  ]) {
    const { client } = fakeClient({ profiles, periset, transactions: [], purchase_items: { error } })
    await assert.rejects(createDfriData(client).load(operator), { code: error.code })
  }
})

test('loads RPD admin fees for every role and keeps working without the table', async () => {
  const { client } = fakeClient({ profiles, periset, transactions: [], rpd_admin_fees: [{ rpd_request_id: '12', amount: '6500', updated_by: 'op' }] })
  const state = await createDfriData(client).load(researcherUser)
  assert.equal(state.rpdAdminFeesAvailable, true)
  assert.deepEqual(state.rpdAdminFees, [{ rpd_request_id: 12, amount: 6500, updated_by: 'op' }])
  const missing = fakeClient({ profiles, periset, transactions: [], rpd_admin_fees: { error: { code: '42P01', message: 'relation "public.rpd_admin_fees" does not exist' } } })
  const fallback = await createDfriData(missing.client).load(operator)
  assert.equal(fallback.rpdAdminFeesAvailable, false)
  assert.deepEqual(fallback.rpdAdminFees, [])
})

test('saves or clears the admin fee of an approved RPD through the database function', async () => {
  const calls = []
  const api = createDfriData({ rpc(name, params) { calls.push([name, params]); return { data: params.p_amount == null ? null : String(params.p_amount), error: null } } })
  const state = { role: 'pic', rpdRequests: [{ id: 7, status: 'APPROVED' }, { id: 8, status: 'PENDING' }] }
  assert.equal(await api.setRpdAdminFee(state, '7', '6500'), 6500)
  assert.equal(await api.setRpdAdminFee(state, 7, ''), null)
  assert.equal(await api.setRpdAdminFee(state, 7, '0'), null)
  assert.deepEqual(calls, [
    ['set_rpd_admin_fee', { p_request_id: 7, p_amount: 6500 }],
    ['set_rpd_admin_fee', { p_request_id: 7, p_amount: null }],
    ['set_rpd_admin_fee', { p_request_id: 7, p_amount: null }],
  ])
  await assert.rejects(api.setRpdAdminFee(state, 8, '100'), /disetujui/)
  await assert.rejects(api.setRpdAdminFee(state, 7, '1000000000001'), /maksimal/)
  await assert.rejects(api.setRpdAdminFee({ ...state, role: 'kapus' }, 7, '100'), /operator, admin, atau PIC/)
  await assert.rejects(api.setRpdAdminFee({ ...state, role: 'researcher' }, 7, '100'), /operator, admin, atau PIC/)
  assert.equal(calls.length, 3)
})

test('syncs the items of one approved RPD request through the atomic database function', async () => {
  const calls = []
  const api = createDfriData({ rpc(name, params) { calls.push([name, params]); return { data: '2', error: null } } })
  const state = { role: 'operator', rpdRequests: [{ id: 7, status: 'APPROVED' }, { id: 8, status: 'PENDING' }] }
  assert.equal(await api.syncPurchaseItemsFromRpdRequest(state, '7'), 2)
  assert.deepEqual(calls, [['sync_purchase_items_for_request', { p_request_id: 7 }]])
  await assert.rejects(api.syncPurchaseItemsFromRpdRequest(state, ''), /sudah disetujui/)
  await assert.rejects(api.syncPurchaseItemsFromRpdRequest(state, 8), /sudah disetujui/)
  await assert.rejects(api.syncPurchaseItemsFromRpdRequest(state, 9), /sudah disetujui/)
  await assert.rejects(api.syncPurchaseItemsFromRpdRequest({ ...state, role: 'program' }, 7), /operator, admin, atau PIC/)
  assert.equal(calls.length, 1)
  // Sementara Tim Keuangan memiliki akses operator.
  assert.equal(await api.syncPurchaseItemsFromRpdRequest({ ...state, role: 'finance' }, 7), 2)
})

test('updates purchase status with optimistic status and version checks', async () => {
  const purchase = { id: 20, rpd_request_id: 12, researcher_id: 2, proposal_id: 3, rpd_item_id: 'item-1', item_snapshot: rpdItems[0], status: 'BELUM_DIBELI', version: 2 }
  const { client, calls } = fakeClient({ purchase_items: [{ ...purchase, status: 'BELUM_DIBELI', version: 2 }] })
  const api = createDfriData(client)
  await api.updatePurchaseStatus({ role: 'operator', purchaseItems: [purchase] }, 20, 'SUDAH_DIBELI')
  assert.deepEqual(calls[0].update, { status: 'SUDAH_DIBELI' })
  assert.deepEqual(calls[0].filters, [['id', 20], ['status', 'BELUM_DIBELI'], ['version', 2]])
  await api.updatePurchaseStatus({ role: 'operator', purchaseItems: [purchase] }, 20, 'DIBATALKAN')
  assert.deepEqual(calls[1].update, { status: 'DIBATALKAN' })
  assert.deepEqual(calls[1].filters, [['id', 20], ['status', 'BELUM_DIBELI'], ['version', 2]])
  // Dibatalkan penjual sekarang lewat cancelPurchaseBySeller, bukan status barang.
  await assert.rejects(api.updatePurchaseStatus({ role: 'operator', purchaseItems: [purchase] }, 20, 'DIBATALKAN_PENJUAL'), /tidak valid/)
  await assert.rejects(api.updatePurchaseStatus({ role: 'program', purchaseItems: [purchase] }, 20, 'DIBATALKAN'), /operator, admin, atau PIC/)
  await assert.rejects(api.updatePurchaseStatus({ role: 'researcher', purchaseItems: [purchase] }, 20, 'SUDAH_DIBELI'), /operator, admin, atau PIC/)
  await assert.rejects(api.updatePurchaseStatus({ role: 'operator', purchaseItems: [] }, 20, 'SUDAH_DIBELI'), /tidak ditemukan/)
})

test('changes the signed-in user’s password through Supabase Auth', async () => {
  const calls = []
  const api = createDfriData({ auth: {
    updateUser(payload) { calls.push(payload); return { data: { user: operator } } },
  } })
  const password = ' fixture-password '
  await api.changePassword(password, password)
  assert.deepEqual(calls, [{ password }])
})

test('rejects empty, short, and mismatched passwords before calling Supabase', async () => {
  const api = createDfriData({ auth: {
    updateUser() { assert.fail('Supabase should not receive invalid passwords') },
  } })
  await assert.rejects(api.changePassword('', ''), /Isi kata sandi/)
  await assert.rejects(api.changePassword('fixture-password', ''), /Isi kata sandi/)
  await assert.rejects(api.changePassword('     ', '     '), /Isi kata sandi/)
  await assert.rejects(api.changePassword('short', 'short'), /minimal 6 karakter/)
  await assert.rejects(api.changePassword('fixture-password', 'fixture-typo'), /tidak cocok/)
})

test('reports rejected password changes without exposing Supabase error details', async () => {
  for (const [code, message] of [
    ['reauthentication_needed', /masuk kembali/],
    ['reauth_nonce_missing', /masuk kembali/],
    ['session_expired', /masuk kembali/],
    ['session_not_found', /masuk kembali/],
    ['same_password', /harus berbeda/],
    ['weak_password', /terlalu lemah/],
    ['unexpected_failure', /gagal diubah/],
  ]) {
    const api = createDfriData({ auth: {
      updateUser() { return { error: { code, message: 'Untranslated auth error' } } },
    } })
    await assert.rejects(api.changePassword('fixture-password', 'fixture-password'), message)
  }
})

test('loads Supabase rows and derives the UI role from the authenticated profile', async () => {
  const { client } = fakeClient({ profiles, periset, transactions: [rejected, pending] })
  const api = createDfriData(client)
  const state = await api.load(ketua)
  assert.equal(state.role, 'ketua')
  assert.equal(state.auth.user.name, 'Ketua Demo')
  assert.equal(state.proposals[0].contract_number, 'DEMO/003')
  assert.equal(state.proposals[0].fiscal_year, 2027)
  assert.equal(state.proposals[0].program_project_id, 'PROGRAM-03')
  assert.equal(state.proposals[0].pusat_riset_id, 5)
  assert.equal(state.proposals[0].researcher_name, 'Periset Fiktif')
  assert.deepEqual(state.centers, [{ id: 5, name: 'Pusat Demo', head_profile_id: null, head_account_name: null }])
  assert.deepEqual(state.proposals[0].budget_items[0], { id: 1, proposal_id: 3, name: 'Anggaran Proposal', amount: '500000' })
  assert.equal(state.transactions[0].proposal_id, 3)
  assert.equal(state.transactions[0].amount, '300000')
  assert.deepEqual(state.transactions[0].review, { reviewer: 'Ketua Demo', note: 'Periksa bukti', timestamp: rejected.verified_at })
  assert.equal(state.transactions[1].review, undefined)
  await assert.rejects(api.load({ id: 'unknown' }), /belum diberi role/)
  for (const [user, role] of [[finance, 'finance'], [researcherUser, 'researcher'], [{ id: 'program' }, 'program'], [{ id: 'admin' }, 'admin']]) {
    assert.equal((await api.load(user)).role, role)
  }
})

test('sends only allowed columns for inserts and verification; the server sets review metadata', async () => {
  const { client, calls } = fakeClient({ profiles, periset, transactions: [pending] })
  const api = createDfriData(client)
  const state = await api.load(operator)
  await api.saveResearcher(state, { name: ' Baru ', pusat_riset_id: '5', proposal_id: '3', pagu: '100000' }, null)
  assert.equal(calls.at(-1).table, 'researchers')
  assert.deepEqual(calls.at(-1).insert, { name: 'Baru', pusat_riset_id: 5, proposal_id: 3, pagu: 100000 })
  await assert.rejects(api.saveTransaction(state, input, null, 'PENDING'), /Pilih periset/)
  await api.saveTransaction(state, { ...input, researcher_id: '2' }, null, 'PENDING')
  assert.deepEqual(calls.at(-1).insert, { ...input, budget_item_id: 1, description: 'Uji coba', recipient_name: 'Periset Fiktif', status: 'PENDING', periset_id: 3, researcher_id: 2 })
  await assert.rejects(api.reviewTransaction({ ...state, role: 'program' }, 8, 'APPROVED', ''), /Peran ini tidak dapat/)
  const { client: writer, calls: updates } = fakeClient({ transactions: { id: 8 } })
  await createDfriData(writer).reviewTransaction({ ...state, role: 'ketua' }, 8, 'REJECTED', ' Periksa bukti ')
  assert.deepEqual(updates[0].update, { status: 'REJECTED', reviewer_note: 'Periksa bukti' })
  assert.deepEqual(updates[0].filters, [['id', 8], ['status', 'PENDING'], ['version', 1]])
  const financeState = { ...state, role: 'finance' }
  await createDfriData(writer).reviewTransaction(financeState, 8, 'APPROVED', '')
  assert.deepEqual(updates[1].update, { status: 'APPROVED', reviewer_note: '' })

  // PIC: hanya periset dan transaksi periset di pusat risetnya.
  const picState = { ...state, role: 'pic', picCenterId: 5, auth: { user: { id: 'pic' } },
    researchers: state.researchers.map(row => ({ ...row, pusat_riset_id: row.id === 2 ? 5 : 6 })) }
  await assert.rejects(api.saveResearcher({ ...picState, picCenterId: 6 }, { name: 'Pic', pusat_riset_id: '5', proposal_id: '3', pagu: '1' }, null), /pusat risetnya/)
  await api.saveResearcher(picState, { name: 'Pic', pusat_riset_id: '5', proposal_id: '3', pagu: '1' }, null)
  assert.deepEqual(calls.at(-1).insert, { name: 'Pic', pusat_riset_id: 5, proposal_id: 3, pagu: 1 })
  await assert.rejects(api.deleteResearcher({ ...picState, picCenterId: 6 }, 2), /pusat risetnya/)
  const own = { ...picState, transactions: state.transactions.map(t => ({ ...t, researcher_id: 2 })) }
  await assert.rejects(api.reviewTransaction({ ...own, picCenterId: 6 }, 8, 'APPROVED', ''), /tidak dapat diverifikasi/)
  const { client: picWriter, calls: picUpdates } = fakeClient({ transactions: { id: 8 } })
  await createDfriData(picWriter).reviewTransaction(own, 8, 'APPROVED', '')
  assert.deepEqual(picUpdates[0].update, { status: 'APPROVED', reviewer_note: '' })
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

test('rejects an approved transaction only if its status and version still match', async () => {
  const approved = { ...pending, id: 8, status: 'APPROVED', version: 2 }
  const seen = await createDfriData(fakeClient({ profiles, periset, transactions: [approved] }).client).load(ketua)
  for (const row of [{ ...approved, status: 'REJECTED' }, { ...approved, version: 3 }]) {
    const api = createDfriData(fakeClient({ transactions: [row] }).client)
    await assert.rejects(api.reviewTransaction(seen, 8, 'REJECTED', 'Periksa bukti'), /Transaksi telah diubah, muat ulang/)
  }
  const { client, calls } = fakeClient({ transactions: [approved] })
  await createDfriData(client).reviewTransaction(seen, 8, 'REJECTED', ' Periksa bukti ')
  assert.deepEqual(calls[0].update, { status: 'REJECTED', reviewer_note: 'Periksa bukti' })
  assert.deepEqual(calls[0].filters, [['id', 8], ['status', 'APPROVED'], ['version', 2]])
})

test('can reassign an edited or rejected transaction to a researcher on the same proposal', async () => {
  const alternatives = [...researchers, { ...researchers[0], id: '4' }, { ...researchers[0], id: '6', proposal_id: '7' }]
  for (const row of [pending, rejected, { ...pending, status: 'DRAFT' }]) {
    const state = await createDfriData(fakeClient({ profiles, periset, researchers: alternatives, transactions: [
      { ...row, researcher_id: '2' },
    ] }).client).load(operator)
    const writer = fakeClient({ transactions: { id: 8 } })
    const api = createDfriData(writer.client)
    await assert.rejects(api.saveTransaction(state, { ...input, researcher_id: '6' }, 8, 'PENDING'), /periset dari proposal/)
    await api.saveTransaction(state, { ...input, researcher_id: '4' }, 8, 'PENDING')
    assert.equal(writer.calls[0].update.researcher_id, 4)
    assert.equal(Object.hasOwn(writer.calls[0].update, 'periset_id'), false)
  }
  const state = await createDfriData(fakeClient({ profiles, periset, transactions: [pending] }).client).load(operator)
  const writer = fakeClient({ transactions: { id: 8 } })
  await createDfriData(writer.client).saveTransaction(state, { ...input, researcher_id: '' }, 8, 'PENDING')
  assert.equal(writer.calls[0].update.researcher_id, null)
})

test('saves and converts Debet as a cash entry without a proposal or researcher', async () => {
  const state = await createDfriData(fakeClient({ profiles, periset, transactions: [
    { ...pending, researcher_id: 2 },
    { ...pending, id: 9, periset_id: null, researcher_id: null, transaction_kind: 'DEBET' },
  ] }).client).load(operator)
  assert.equal(state.transactions[1].proposal_id, null)
  const writer = fakeClient({ transactions: { id: 8 } })
  const api = createDfriData(writer.client)
  const debit = { ...input, researcher_id: 2, transaction_kind: 'DEBET' }
  await api.saveTransaction(state, debit, null, 'PENDING')
  for (const column of ['periset_id', 'researcher_id', 'budget_item_id']) assert.equal(writer.calls[0].insert[column], null)
  await api.saveTransaction(state, debit, 8, 'PENDING')
  assert.equal(writer.calls[1].update.periset_id, null)
  assert.equal(writer.calls[1].update.researcher_id, null)
  await api.saveTransaction(state, { ...input, researcher_id: 2 }, 9, 'PENDING')
  assert.equal(writer.calls[2].update.periset_id, 3)
  assert.equal(writer.calls[2].update.researcher_id, 2)
})

test('surfaces Supabase errors and zero-row updates instead of assuming success', async () => {
  const { client } = fakeClient({ transactions: null })
  await assert.rejects(createDfriData(client).deleteTransaction(8), /Data sudah berubah/)
  const denied = fakeClient({}, { error: { message: 'permission denied' } })
  await assert.rejects(createDfriData(denied.client).load(operator), /permission denied/)
})

test('rejects draft edits after a researcher is assigned or reassigned without a status change', async () => {
  const alternatives = [...researchers, { ...researchers[0], id: '4' }]
  for (const seenId of [null, 2]) {
    const draft = { ...pending, id: 8, status: 'DRAFT', researcher_id: seenId }
    const state = await createDfriData(fakeClient({ profiles, periset, researchers: alternatives, transactions: [draft] }).client).load(operator)
    const values = { ...input, researcher_id: seenId ?? '' }
    const reassigned = fakeClient({ transactions: [{ ...draft, researcher_id: 4 }] })
    await assert.rejects(createDfriData(reassigned.client).saveTransaction(state, values, 8, 'DRAFT'), /Data sudah berubah/)
    const unchanged = fakeClient({ transactions: [draft] })
    await createDfriData(unchanged.client).saveTransaction(state, values, 8, 'DRAFT')
    assert.deepEqual(unchanged.calls[0].filters.at(-1), seenId === null
      ? ['researcher_id', null, 'is']
      : ['researcher_id', seenId])
  }
})

test('writes proposal metadata to the same records used by budgets and transactions', async () => {
  const { client } = fakeClient({ profiles, periset, transactions: [pending] })
  const state = await createDfriData(client).load(operator)
  const writer = fakeClient({ periset: { id: 3 }, pusat_riset: { id: 6 } })
  const api = createDfriData(writer.client)
  const values = { title: 'Studi Baru', researcher_name: 'Periset Demo', total_fund: '600000', contract_number: ' DEMO/003 ', type: 'MODEL', proposal_status: 'ACTIVE', scheme: ' Skema Demo ', period: '2026', pusat_riset_id: '5', fiscal_year: '2027', program_project_id: ' PROGRAM-04 ' }
  await api.saveProposal(state, values, null)
  assert.deepEqual(writer.calls.at(-1).insert, { ...values, contract_number: 'DEMO/003', scheme: 'Skema Demo', pusat_riset_id: 5, pusat_riset_ids: [5], program_project_id: 'PROGRAM-04', fiscal_year: 2027, funding_source: 'BKU', budget_items: [{ id: 1, name: 'Anggaran Proposal', amount: '600000' }] })
  await api.saveProposal(state, { ...values, funding_source: 'RIIM', program_project_id: 'PROGRAM-03' }, 3)
  assert.equal(writer.calls.at(-1).update.funding_source, 'RIIM')
  await assert.rejects(api.saveProposal(state, { ...values, funding_source: 'INVALID' }, null), /jenis anggaran yang tersedia di TA 2027/)
  assert.deepEqual(writer.calls.at(-1).filters[0], ['id', 3])
  assert.equal(writer.calls.at(-1).update.total_fund, '600000')
  assert.equal(writer.calls.at(-1).update.pusat_riset_id, 5)
  const yearly = { ...state, fundingTypes: [{ id: 1, fiscal_year: 2027, kode: 'LPDP', nama: 'Hibah LPDP' }] }
  await api.saveProposal(yearly, { ...values, funding_source: 'LPDP', program_project_id: 'PROGRAM-05' }, null)
  assert.equal(writer.calls.at(-1).insert.funding_source, 'LPDP')
  await assert.rejects(api.saveProposal(yearly, { ...values, funding_source: 'BKU' }, null), /tersedia di TA 2027/)
  await assert.rejects(api.saveProposal(state, { ...values, program_project_id: 'PROGRAM-03', pusat_riset_id: '7' }, 3), /Pilih pusat riset/)
  await assert.rejects(api.deleteProposal({ ...state, researchers: [] }, 3), /masih memiliki transaksi/)
  await assert.rejects(api.saveProposal({ ...state, role: 'program' }, values), /Peran ini tidak dapat/)
  await api.deleteProposal({ ...state, transactions: [], researchers: [] }, 3)
  assert.equal(writer.calls.at(-1).delete, true)
})

test('saves proposals without removed fields and leaves existing metadata untouched on edit', async () => {
  const { client } = fakeClient({ profiles, periset, transactions: [] })
  const state = await createDfriData(client).load(operator)
  const writer = fakeClient({ periset: { id: 3 } })
  const api = createDfriData(writer.client)
  const values = { title: 'Studi Baru', researcher_name: 'Pelaksana Demo', total_fund: '500000', type: 'MODEL', proposal_status: 'ACTIVE', period: '', fiscal_year: '2027' }
  for (const [id, action] of [[null, 'insert'], [3, 'update']]) {
    await api.saveProposal(state, values, id)
    assert.deepEqual(writer.calls.at(-1)[action], { ...values, period: null, fiscal_year: 2027, funding_source: 'BKU', program_project_id: null, budget_items: [{ id: 1, name: 'Anggaran Proposal', amount: '500000' }] })
  }

  const emptyMetadata = [{ ...periset[0], contract_number: null, scheme: null, pusat_riset_id: null }]
  const loaded = await createDfriData(fakeClient({ profiles, periset: emptyMetadata, researchers: [{ ...researchers[0], pusat_riset_id: null }], transactions: [] }).client).load(operator)
  assert.deepEqual(loaded.proposals.map(p => [p.contract_number, p.scheme, p.pusat_riset_id]), [[null, null, null]])
})

test('persists itemized RAB lines as the proposal budget items', async () => {
  const state = await createDfriData(fakeClient({ profiles, periset, transactions: [] }).client).load(operator)
  const writer = fakeClient({ periset: { id: 4 } })
  const api = createDfriData(writer.client)
  const budget_items = [
    { id: 1, name: 'Bahan Penelitian', amount: '300000' },
    { id: 2, name: 'Perjalanan Dinas', amount: '200000' },
  ]
  await api.saveProposal(state, {
    title: 'RAB Berinci', researcher_name: 'Periset Demo', total_fund: '500000',
    type: 'MODEL', proposal_status: 'ACTIVE', period: '', fiscal_year: '2027', budget_items,
  }, null)
  assert.deepEqual(writer.calls[0].insert.budget_items, budget_items)
  assert.equal(writer.calls[0].insert.total_fund, '500000')
})

test('requires an existing proposal and research center when creating or editing a researcher', async () => {
  const { client } = fakeClient({ profiles, periset, transactions: [] })
  const state = await createDfriData(client).load(operator)
  const writer = fakeClient({ researchers: { id: 2 } })
  const api = createDfriData(writer.client)
  const values = { name: 'Periset' }
  await assert.rejects(api.saveResearcher(state, values), /Pilih pusat riset/)
  await assert.rejects(api.saveResearcher(state, { ...values, pusat_riset_id: '7' }, 2), /Pilih pusat riset/)
  await assert.rejects(api.saveResearcher(state, { ...values, pusat_riset_id: '5' }), /Pilih proposal/)
  await assert.rejects(api.saveResearcher({ ...state, role: 'program' }, { ...values, pusat_riset_id: '5' }), /Peran ini tidak dapat/)
  assert.equal(writer.calls.length, 0)
  await api.saveResearcher(state, { ...values, pusat_riset_id: '5', proposal_id: '3', pagu: '0' }, 2)
  assert.deepEqual(writer.calls.at(-1).update, { name: 'Periset', pusat_riset_id: 5, proposal_id: 3, pagu: 0 })
  await api.saveResearcher(state, { ...values, pusat_riset_id: '5', proposal_id: '3', pagu: '0', kode: ' cfc.2.7 ' }, 2)
  assert.equal(writer.calls.at(-1).update.kode, 'CFC.2.7')
  await api.saveResearcher(state, { ...values, pusat_riset_id: '5', proposal_id: '3', pagu: '0', kode: '' }, 2)
  assert.equal(writer.calls.at(-1).update.kode, null)
  await assert.rejects(api.saveResearcher(state, { ...values, pusat_riset_id: '5', proposal_id: '3', pagu: '0', kode: 'CFC 2' }, 2), /Kode periset hanya boleh/)
})

test('researcher allocations cannot exceed the proposal after accounting for other researchers', async () => {
  const state = await createDfriData(fakeClient({ profiles, periset, transactions: [] }).client).load(operator)
  const writer = fakeClient({ researchers: { id: 2 } })
  const api = createDfriData(writer.client)
  const values = { name: 'Periset', pusat_riset_id: '5', proposal_id: '3' }
  await assert.rejects(api.saveResearcher(state, values), /Isi pagu/)
  await assert.rejects(api.saveResearcher(state, { ...values, pagu: '250001' }), /melebihi sisa pagu proposal/)
  await api.saveResearcher(state, { ...values, pagu: '250000' })
  await api.saveResearcher(state, { ...values, pagu: '500000' }, 2)
  assert.equal(writer.calls.at(-1).update.pagu, 500000)
})

test('only approved credits linked to the researcher reduce their remaining pagu', async () => {
  const linked = { ...pending, researcher_id: '2', transaction_kind: 'KREDIT', amount: 10000 }
  const state = await createDfriData(fakeClient({ profiles, periset, transactions: [
    linked, { ...linked, status: 'APPROVED' }, { ...linked, status: 'APPROVED', transaction_kind: 'DEBET' },
    { ...linked, status: 'APPROVED', researcher_id: null }, { ...linked, status: 'REJECTED' },
  ] }).client).load(operator)
  assert.equal(state.transactions[0].researcherName, 'Nama Periset')
  assert.equal(state.transactions[3].researcher_id, null)
  assert.deepEqual(researcherBudget(state.researchers[0], state.transactions), { remaining: 240000, pending: 10000 })
})

test('disambiguates equal names on the same proposal in lists and transactions', async () => {
  const duplicates = [...researchers, { ...researchers[0], id: '4' }, { ...researchers[0], id: '6', proposal_id: '7' }]
  const state = await createDfriData(fakeClient({ profiles, periset, researchers: duplicates, transactions: [
    { ...pending, researcher_id: '4' }, { ...pending, researcher_id: null },
  ] }).client).load(operator)
  assert.deepEqual([...researcherNamesById(state.researchers)], [
    [2, 'Nama Periset (#2)'], [4, 'Nama Periset (#4)'], [6, 'Nama Periset'],
  ])
  assert.equal(state.transactions[0].researcherName, 'Nama Periset (#4)')
  assert.equal(state.transactions[1].researcherName, undefined)
})

test('rejects stale researcher edits after a center assignment changes', async () => {
  for (const previousCenter of [null, 5]) {
    const seenRow = { ...researchers[0], id: 2, pusat_riset_id: previousCenter }
    const seen = await createDfriData(fakeClient({ profiles, periset, researchers: [seenRow], transactions: [] }).client).load(operator)
    const currentRow = { ...seenRow, proposal_id: 3, pusat_riset_id: 6 }
    const api = createDfriData(fakeClient({ researchers: [currentRow] }).client)
    const values = { name: 'Nama Baru', pusat_riset_id: '5', proposal_id: '3', pagu: '250000' }
    await assert.rejects(api.saveResearcher(seen, values, 2), /Data sudah berubah/)
    await assert.rejects(createDfriData(fakeClient({ researchers: [{ ...currentRow, pusat_riset_id: previousCenter, proposal_id: 4 }] }).client)
      .saveResearcher(seen, values, 2), /Data sudah berubah/)

    const unchanged = fakeClient({ researchers: [{ ...currentRow, pusat_riset_id: previousCenter }] })
    await createDfriData(unchanged.client).saveResearcher(seen, values, 2)
    assert.deepEqual(unchanged.calls[0].filters.at(-1), previousCenter === null
      ? ['pusat_riset_id', null, 'is']
      : ['pusat_riset_id', previousCenter])
  }
})

test('deduplicates linked centers and protects proposals and centers in use', async () => {
  const state = await createDfriData(fakeClient({ profiles, periset, transactions: [],
    researchers: [...researchers, { ...researchers[0], id: '4', pusat_riset_id: '6' }, { ...researchers[0], id: '5' }],
  }).client).load(operator)
  assert.deepEqual(state.proposals[0].centerIds, [5])
  assert.equal(state.proposals[0].researcher_name, 'Periset Fiktif')
  const writer = fakeClient({ researchers: { id: 2 } })
  const api = createDfriData(writer.client)
  await assert.rejects(api.deleteCenter(state, 5), /masih digunakan oleh periset/)
  await assert.rejects(api.deleteProposal(state, 3), /masih digunakan oleh periset/)
  await assert.rejects(api.deleteResearcher({ ...state, role: 'program' }, 2), /Peran ini tidak dapat/)
  await assert.rejects(createDfriData(fakeClient({}, { error: { code: '23503' } }).client)
    .deleteProposal({ ...state, researchers: [] }, 3), /masih digunakan oleh periset atau transaksi/)
  assert.equal(writer.calls.length, 0)
  await api.deleteResearcher(state, 2)
  assert.equal(writer.calls[0].table, 'researchers')
  assert.equal(writer.calls[0].delete, true)
})

test('explains which linked records keep a researcher from being deleted', async () => {
  const researcher = { id: 2, name: 'Nama Periset', proposal_id: 3, pusat_riset_id: 5 }
  const state = { role: 'operator', researchers: [researcher], proposals: [], transactions: [{ researcher_id: 2 }],
    rpdRequests: [{ researcher_id: 2 }, { researcher_id: 2 }], sppdRequests: [], purchaseItems: [] }
  const blocked = fakeClient({ researchers: [{ id: 2 }] })
  await assert.rejects(createDfriData(blocked.client).deleteResearcher(state, 2),
    { message: 'Periset Nama Periset tidak dapat dihapus karena masih memiliki 1 transaksi dan 2 ajuan RPD. Gunakan Edit jika hanya ingin memindahkan proposal atau pusat riset.' })
  assert.equal(blocked.calls.length, 0)
  const hidden = fakeClient({}, { error: { code: '23503' } })
  await assert.rejects(createDfriData(hidden.client).deleteResearcher({ ...state, transactions: [], rpdRequests: [] }, 2),
    /Nama Periset tidak dapat dihapus karena masih dirujuk oleh transaksi, ajuan RPD\/SPPD, rekap pembelian, atau proposal/)
})

test('proposal centers are authoritative; researcher centers only fill in when a proposal has none', async () => {
  const writer = fakeClient({ pusat_riset: { id: 5 } })
  const api = createDfriData(writer.client)
  // A researcher still in an old center must not make the proposal appear in two centers.
  for (const [linkedCenter, expected] of [[6, [5]], [null, [5]], [undefined, [5]]]) {
    const state = await createDfriData(fakeClient({ profiles, periset, transactions: [],
      researchers: linkedCenter === undefined ? [] : [{ ...researchers[0], pusat_riset_id: linkedCenter }],
    }).client).load(operator)
    assert.deepEqual(state.proposals[0].centerIds, expected)
    await assert.rejects(api.deleteCenter(state, 5), /masih digunakan/)
  }
  const unfunded = await createDfriData(fakeClient({ profiles, periset: [{ ...periset[0], pusat_riset_id: null }], transactions: [],
    researchers: [{ ...researchers[0], pusat_riset_id: 6 }] }).client).load(operator)
  assert.deepEqual(unfunded.proposals[0].centerIds, [6])
  await api.deleteCenter(unfunded, 5)
  assert.equal(writer.calls.length, 1)
})

test('a proposal can fund several centers and researchers must belong to one of them', async () => {
  const centers = [...pusat_riset, { id: '6', name: 'Pusat Kedua' }, { id: '7', name: 'Pusat Ketiga' }]
  const state = await createDfriData(fakeClient({ profiles, pusat_riset: centers, transactions: [],
    periset: [{ ...periset[0], pusat_riset_ids: ['6', '5', '6'] }], researchers }).client).load(operator)
  assert.deepEqual(state.proposals[0].pusat_riset_ids, [6, 5])
  assert.deepEqual(state.proposals[0].centerIds, [6, 5])

  const writer = fakeClient({ periset: { id: 3 }, researchers: { id: 2 } })
  const api = createDfriData(writer.client)
  const values = { title: 'Studi Demo', researcher_name: 'Periset Fiktif', total_fund: '500000', type: 'MODEL', proposal_status: 'ACTIVE', period: '', fiscal_year: '2027', program_project_id: 'PROGRAM-03' }
  await api.saveProposal(state, { ...values, pusat_riset_ids: ['7', '5', '7'] }, 3)
  assert.deepEqual(writer.calls.at(-1).update.pusat_riset_ids, [7, 5])
  assert.equal(writer.calls.at(-1).update.pusat_riset_id, 7)
  await assert.rejects(api.saveProposal(state, { ...values, pusat_riset_ids: [] }, 3), /minimal satu pusat riset/)
  await assert.rejects(api.saveProposal(state, { ...values, pusat_riset_ids: ['5', '99'] }, 3), /Pilih pusat riset yang valid/)

  await assert.rejects(api.saveResearcher(state, { name: 'Periset', pusat_riset_id: '7', proposal_id: '3', pagu: '0' }, 2), /didanai proposal ini/)
  await api.saveResearcher(state, { name: 'Periset', pusat_riset_id: '6', proposal_id: '3', pagu: '0' }, 2)
  assert.equal(writer.calls.at(-1).update.pusat_riset_id, 6)
})

test('manages centers and reports in-use and duplicate constraints clearly', async () => {
  const { client } = fakeClient({ profiles, periset, transactions: [] })
  const state = await createDfriData(client).load(operator)
  const writer = fakeClient({ pusat_riset: { id: '6' } })
  const api = createDfriData(writer.client)
  assert.equal(await api.saveCenter(state, ' Pusat Baru '), 6)
  assert.deepEqual(writer.calls.at(-1).insert, { name: 'Pusat Baru' })
  await api.saveCenter(state, 'Pusat Edit', 6)
  assert.deepEqual(writer.calls.at(-1).update, { name: 'Pusat Edit' })
  await api.deleteCenter(state, 6)
  assert.equal(writer.calls.at(-1).delete, true)
  await assert.rejects(api.deleteCenter(state, 5), /masih digunakan/)
  await assert.rejects(api.saveCenter({ ...state, role: 'program' }, 'Pusat Baru'), /Peran ini tidak dapat/)
  const conflict = code => createDfriData(fakeClient({}, { error: { code, message: 'conflict' } }).client)
  await assert.rejects(conflict('23505').saveCenter(state, 'Pusat Demo'), /sudah digunakan/)
  await api.saveCenter(state, { name: 'Pusat Edit', kode: ' cfc.2 ', head_name: '', head_nip: '', signature_city: '' }, 6)
  assert.equal(writer.calls.at(-1).update.kode, 'CFC.2')
  await assert.rejects(api.saveCenter(state, { name: 'Pusat Edit', kode: '.X' }, 6), /Kode pusat riset hanya boleh/)
  const taken = createDfriData(fakeClient({}, { error: { code: '23505', message: 'duplicate key value violates unique constraint "pusat_riset_kode_unique"' } }).client)
  await assert.rejects(taken.saveCenter(state, { name: 'Pusat Edit', kode: 'ORPA' }, 6), /Kode pusat riset ORPA sudah dipakai/)
  await assert.rejects(conflict('23503').deleteCenter(state, 6), /masih digunakan/)
})

test('RPD signature details: center head, signing city and researcher NIP are saved in their own records', async () => {
  const { client } = fakeClient({ profiles, periset, transactions: [] })
  const state = await createDfriData(client).load(operator)
  const writer = fakeClient({ pusat_riset: { id: '5' }, researchers: { id: 2 } })
  const api = createDfriData(writer.client)
  await api.saveCenter(state, { name: ' Pusat Demo ', head_name: ' Dr. Kepala, M.Sc ', head_nip: '1970 0723 1989 111001', signature_city: ' Rumpin ' }, 5)
  assert.deepEqual(writer.calls.at(-1).update, { name: 'Pusat Demo', head_name: 'Dr. Kepala, M.Sc', head_nip: '197007231989111001', signature_city: 'Rumpin' })
  await api.saveCenter(state, { name: 'Pusat Demo', head_name: '', head_nip: '', signature_city: '' }, 5)
  assert.deepEqual(writer.calls.at(-1).update, { name: 'Pusat Demo', head_name: null, head_nip: null, signature_city: null })
  await assert.rejects(api.saveCenter(state, { name: 'Pusat Demo', head_nip: '12-34' }, 5), /NIP harus/)

  await api.saveResearcher(state, { name: 'Periset', pusat_riset_id: '5', proposal_id: '3', pagu: '0', nip: '19820527200801007' }, 2)
  assert.equal(writer.calls.at(-1).update.nip, '19820527200801007')

  const linked = { ...researchers[0], profile_id: researcherUser.id }
  const own = fakeClient({ researchers: [linked] })
  await createDfriData(own.client).updateRpdContact({ role: 'researcher', auth: { user: { id: researcherUser.id } }, researchers: [linked] }, { phone: '0812', nip: '' })
  assert.deepEqual(own.calls[0].update, { phone: '0812', nip: null })
})

test('loads RPD signature status for operators and researchers and keeps working without the table', async () => {
  const status = { rpd_request_id: '12', head_signed: true, head_signed_at: '2026-12-20T03:00:00Z', leader_signed: false, leader_signed_at: null, version: '2' }
  const { client, calls } = fakeClient({ profiles, periset, transactions: [], rpd_signature_status: [status] })
  const state = await createDfriData(client).load(operator)
  assert.equal(state.rpdSignatureAvailable, true)
  assert.deepEqual(state.rpdSignatureStatuses, [{ ...status, rpd_request_id: 12, version: 2 }])
  assert.deepEqual(calls.find(call => call.table === 'rpd_signature_status').order, { column: 'rpd_request_id', ascending: false })

  const financeState = await createDfriData(fakeClient({ profiles, periset, transactions: [], rpd_signature_status: [status] }).client).load(finance)
  assert.equal(financeState.rpdSignatureAvailable, true)
  assert.deepEqual(financeState.rpdSignatureStatuses, [{ ...status, rpd_request_id: 12, version: 2 }])

  const researcherState = await createDfriData(fakeClient({ profiles, periset, transactions: [], rpd_signature_status: [status] }).client).load(researcherUser)
  assert.equal(researcherState.rpdSignatureAvailable, true)
  assert.deepEqual(researcherState.rpdSignatureStatuses, [{ ...status, rpd_request_id: 12, version: 2 }])

  const programState = await createDfriData(fakeClient({ profiles, periset, transactions: [], rpd_signature_status: [status] }).client).load(program)
  assert.equal(programState.rpdSignatureAvailable, false)
  assert.deepEqual(programState.rpdSignatureStatuses, [])

  const missing = fakeClient({ profiles, periset, transactions: [],
    rpd_signature_status: { error: { code: 'PGRST205', message: 'Could not find public.rpd_signature_status' } } })
  const fallback = await createDfriData(missing.client).load(operator)
  assert.equal(fallback.rpdSignatureAvailable, false)
  assert.equal(fallback.proposals.length, 1)

  const denied = fakeClient({ profiles, periset, transactions: [],
    rpd_signature_status: { error: { code: '42501', message: 'permission denied for rpd_signature_status' } } })
  await assert.rejects(createDfriData(denied.client).load(operator), { code: '42501' })
})

test('records RPD signatures only for approved requests with a version check', async () => {
  const state = { role: 'operator', rpdRequests: [{ id: 12, status: 'APPROVED' }, { id: 13, status: 'PENDING' }],
    rpdSignatureStatuses: [{ rpd_request_id: 12, head_signed: true, leader_signed: false, version: 2 }] }
  const { client, calls } = fakeClient({ rpd_signature_status: [{ id: 'row', rpd_request_id: 12, version: 2 }] })
  const api = createDfriData(client)
  await api.updateRpdSignatureStatus(state, 12, { leader_signed: true })
  assert.deepEqual(calls[0].update, { head_signed: true, leader_signed: true })
  assert.deepEqual(calls[0].filters, [['rpd_request_id', 12], ['version', 2]])

  await api.updateRpdSignatureStatus({ ...state, rpdSignatureStatuses: [] }, 12, { head_signed: true })
  assert.deepEqual(calls[1].insert, { rpd_request_id: 12, head_signed: true, leader_signed: false })

  await assert.rejects(api.updateRpdSignatureStatus(state, 13, { head_signed: true }), /sudah disetujui/)
  await api.updateRpdSignatureStatus({ ...state, role: 'finance' }, 12, { head_signed: false })
  assert.deepEqual(calls[2].update, { head_signed: false, leader_signed: false })
  await assert.rejects(api.updateRpdSignatureStatus({ ...state, role: 'program' }, 12, { head_signed: true }), /Tim Keuangan/)
  await assert.rejects(api.updateRpdSignatureStatus({ ...state, role: 'researcher' }, 12, { head_signed: true }), /Tim Keuangan/)
  const stale = fakeClient({ rpd_signature_status: [] })
  await assert.rejects(createDfriData(stale.client).updateRpdSignatureStatus(state, 12, { head_signed: false }), /sudah berubah/)
})

test('loads signed RPD documents for staff and researchers and keeps working without the table', async () => {
  const document = { id: '5', rpd_request_id: '12', storage_path: 'op/file.pdf', original_name: 'rpd-ttd.pdf', mime_type: 'application/pdf', size_bytes: '2048', created_by: operator.id, created_at: '2026-12-23T03:00:00Z' }
  const state = await createDfriData(fakeClient({ profiles, periset, transactions: [], rpd_signed_documents: [document] }).client).load(finance)
  assert.equal(state.rpdSignedDocumentsAvailable, true)
  assert.deepEqual(state.rpdSignedDocuments, [{ ...document, id: 5, rpd_request_id: 12, size_bytes: 2048 }])

  const researcherState = await createDfriData(fakeClient({ profiles, periset, transactions: [], rpd_signed_documents: [document] }).client).load(researcherUser)
  assert.equal(researcherState.rpdSignedDocumentsAvailable, true)
  assert.deepEqual(researcherState.rpdSignedDocuments, [{ ...document, id: 5, rpd_request_id: 12, size_bytes: 2048 }])
  const programState = await createDfriData(fakeClient({ profiles, periset, transactions: [], rpd_signed_documents: [document] }).client).load(program)
  assert.equal(programState.rpdSignedDocumentsAvailable, false)
  assert.deepEqual(programState.rpdSignedDocuments, [])

  const missing = await createDfriData(fakeClient({ profiles, periset, transactions: [],
    rpd_signed_documents: { error: { code: 'PGRST205', message: 'Could not find public.rpd_signed_documents' } } }).client).load(operator)
  assert.equal(missing.rpdSignedDocumentsAvailable, false)
  assert.equal(missing.rpdSignatureAvailable, true)
  await assert.rejects(createDfriData(fakeClient({ profiles, periset, transactions: [],
    rpd_signed_documents: { error: { code: '42501', message: 'permission denied for rpd_signed_documents' } } }).client).load(operator), { code: '42501' })
})

test('uploads a signed RPD document to its own folder and removes the file if the row is rejected', async () => {
  const state = { role: 'operator', auth: { user: { id: operator.id } }, rpdRequests: [{ id: 12, status: 'APPROVED' }, { id: 13, status: 'PENDING' }] }
  const file = { name: 'RPD 12 TTD.pdf', type: 'application/pdf', size: 4096 }
  const { client, calls } = fakeClient({ rpd_signed_documents: [] })
  const api = createDfriData(client)
  const path = await api.uploadRpdSignedDocument(state, 12, file)
  assert.match(path, /^op\/[^/]+\.pdf$/)
  assert.equal(calls[0].bucket, 'rpd-signed-documents')
  assert.deepEqual(calls[1].insert, { rpd_request_id: 12, storage_path: path, original_name: 'RPD 12 TTD.pdf', mime_type: 'application/pdf', size_bytes: 4096 })

  await assert.rejects(api.uploadRpdSignedDocument(state, 13, file), /sudah disetujui/)
  await assert.rejects(api.uploadRpdSignedDocument(state, 12, { ...file, type: 'text/plain' }), /PDF, JPG/)
  await assert.rejects(api.uploadRpdSignedDocument(state, 12, { ...file, size: 11 * 1024 * 1024 }), /maksimal 10 MB/)
  await assert.rejects(api.uploadRpdSignedDocument({ ...state, role: 'program' }, 12, file), /pengelola atau periset/)
  await assert.rejects(api.uploadRpdSignedDocument({ ...state, role: 'pic' }, 12, file), /pengelola atau periset/)
  const researcherPath = await api.uploadRpdSignedDocument({ ...state, role: 'researcher', auth: { user: { id: researcherUser.id } } }, 12, file)
  assert.match(researcherPath, /^researcher\/[^/]+\.pdf$/)
  await api.uploadRpdSignedDocument({ ...state, role: 'finance' }, 12, file)

  const rejected = fakeClient({ rpd_signed_documents: { error: { code: '42501', message: 'new row violates row-level security policy' } } })
  await assert.rejects(createDfriData(rejected.client).uploadRpdSignedDocument(state, 12, file), { code: '42501' })
  const uploaded = rejected.calls.find(call => call.upload).upload
  assert.deepEqual(rejected.calls.at(-1), { bucket: 'rpd-signed-documents', remove: [uploaded] })
})

test('removes a signed RPD document row before its file and signs links on demand', async () => {
  const document = { id: 5, rpd_request_id: 12, storage_path: 'op/file.pdf', created_by: operator.id }
  const state = { role: 'operator', rpdSignedDocuments: [document] }
  const { client, calls } = fakeClient({ rpd_signed_documents: [{ id: 5 }] })
  const api = createDfriData(client)
  await api.removeRpdSignedDocument(state, 5)
  assert.equal(calls[0].delete, true)
  assert.deepEqual(calls[0].filters, [['id', 5]])
  assert.deepEqual(calls[1], { bucket: 'rpd-signed-documents', remove: ['op/file.pdf'] })
  assert.equal(await api.getRpdSignedDocumentUrl('op/file.pdf'), 'https://signed.example.test/op/file.pdf')
  assert.equal(calls[2].expires, 3600)

  await assert.rejects(api.removeRpdSignedDocument(state, 6), /tidak ditemukan/)
  await assert.rejects(api.removeRpdSignedDocument({ ...state, role: 'program' }, 5), /pengelola atau periset/)
  await assert.rejects(api.removeRpdSignedDocument({ ...state, role: 'researcher', auth: { user: { id: researcherUser.id } } }, 5), /diunggahnya sendiri/)
  const own = { id: 7, rpd_request_id: 12, storage_path: 'researcher/own.pdf', created_by: researcherUser.id }
  const ownClient = fakeClient({ rpd_signed_documents: [{ id: 7 }] })
  await createDfriData(ownClient.client).removeRpdSignedDocument({ role: 'researcher', auth: { user: { id: researcherUser.id } }, rpdSignedDocuments: [own] }, 7)
  assert.deepEqual(ownClient.calls[1], { bucket: 'rpd-signed-documents', remove: ['researcher/own.pdf'] })
  const denied = fakeClient({ rpd_signed_documents: [] })
  await assert.rejects(createDfriData(denied.client).removeRpdSignedDocument(state, 5), /pengunggah atau admin/)
  assert.equal(denied.calls.some(call => call.remove), false)
})

const sppdInput = { travelers: [{ name: 'Nama Periset', nip: '198001012005011001' }, { name: 'Anggota', nip: '' }], destination: 'Surabaya', purpose: '',
  departure_date: '2027-02-10', return_date: '2027-02-12', transport_type: 'KERETA', transport_detail: 'Argo Bromo Anggrek', departure_time: '08:00', return_time: '',
  lodging: 'Hotel A', daily_allowance_rate: '410000', transport_cost: '1500000', lodging_rate: '600000' }

test('loads SPPD requests for researchers and staff, and keeps working without the table', async () => {
  const row = { id: '4', researcher_id: '2', proposal_id: '3', status: 'PENDING', version: '2', travelers: [{ name: 'A', nip: null }],
    departure_time: '08:00:00', return_time: null, daily_allowance_rate: '410000', transport_cost: '0', lodging_rate: '600000' }
  for (const user of [operator, finance, researcherUser]) {
    const state = await createDfriData(fakeClient({ profiles, periset, transactions: [], sppd_requests: [row] }).client).load(user)
    assert.equal(state.sppdAvailable, true)
    assert.deepEqual(state.sppdRequests, [{ ...row, id: 4, researcher_id: 2, proposal_id: 3, version: 2, departure_time: '08:00',
      return_time: null, daily_allowance_rate: 410000, transport_cost: 0, lodging_rate: 600000 }])
  }
  const program = await createDfriData(fakeClient({ profiles, periset, transactions: [], sppd_requests: [row] }).client).load({ id: 'program' })
  assert.equal(program.sppdAvailable, false)
  assert.deepEqual(program.sppdRequests, [])
  const missing = await createDfriData(fakeClient({ profiles, periset, transactions: [],
    sppd_requests: { error: { code: 'PGRST205', message: 'Could not find public.sppd_requests' } } }).client).load(operator)
  assert.equal(missing.sppdAvailable, false)
  await assert.rejects(createDfriData(fakeClient({ profiles, periset, transactions: [],
    sppd_requests: { error: { code: '42501', message: 'permission denied for sppd_requests' } } }).client).load(operator), { code: '42501' })
})

test('researchers file SPPD for their own proposal; operators file for a selected researcher', async () => {
  const linked = { ...researchers[0], id: 2, proposal_id: 3, profile_id: researcherUser.id }
  const other = { id: 7, name: 'Lain', proposal_id: 3, profile_id: 'someone' }
  const base = { auth: { user: { id: researcherUser.id } }, researchers: [linked, other], proposals: [{ id: 3 }], sppdRequests: [] }
  const { client, calls } = fakeClient({ sppd_requests: [] })
  const api = createDfriData(client)
  await api.saveSppdRequest({ ...base, role: 'researcher' }, { ...sppdInput, status: 'DRAFT', researcher_id: 7 }, null)
  const insert = calls.at(-1).insert
  assert.equal(insert.researcher_id, 2)
  assert.equal(insert.proposal_id, 3)
  assert.equal(insert.status, 'DRAFT')
  assert.deepEqual(insert.travelers, [{ name: 'Nama Periset', nip: '198001012005011001' }, { name: 'Anggota', nip: null }])
  assert.equal(insert.transport_cost, 1500000)

  await api.saveSppdRequest({ ...base, role: 'operator', auth: { user: { id: operator.id } } }, { ...sppdInput, status: 'PENDING', researcher_id: '7' }, null)
  assert.equal(calls.at(-1).insert.researcher_id, 7)
  await assert.rejects(api.saveSppdRequest({ ...base, role: 'operator' }, { ...sppdInput, status: 'PENDING', researcher_id: '' }, null), /Pilih periset/)
  await assert.rejects(api.saveSppdRequest({ ...base, role: 'program' }, { ...sppdInput, status: 'PENDING' }, null), /tidak dapat/)
  await assert.rejects(api.saveSppdRequest({ ...base, role: 'researcher' }, { ...sppdInput, destination: '', status: 'PENDING' }, null), /lokasi tujuan/)
  await assert.rejects(api.saveSppdRequest({ ...base, role: 'researcher' }, { ...sppdInput, status: 'APPROVED' }, null), /Status/)
})

test('editing a submitted SPPD resubmits it with status and version checks', async () => {
  const linked = { ...researchers[0], id: 2, proposal_id: 3, profile_id: researcherUser.id }
  const approved = { id: 9, researcher_id: 2, proposal_id: 3, status: 'APPROVED', version: 4, created_by: researcherUser.id }
  const state = { role: 'researcher', auth: { user: { id: researcherUser.id } }, researchers: [linked], proposals: [{ id: 3 }], sppdRequests: [approved] }
  const { client, calls } = fakeClient({ sppd_requests: [{ id: 9, status: 'APPROVED', version: 4 }] })
  await createDfriData(client).saveSppdRequest(state, { ...sppdInput, status: 'DRAFT' }, 9)
  assert.equal(calls[0].update.status, 'PENDING')
  assert.equal(calls[0].update.researcher_id, undefined)
  assert.deepEqual(calls[0].filters, [['id', 9], ['status', 'APPROVED'], ['version', 4]])
  const stale = fakeClient({ sppd_requests: [] })
  await assert.rejects(createDfriData(stale.client).saveSppdRequest(state, { ...sppdInput, status: 'PENDING' }, 9), /sudah berubah/)
  await assert.rejects(createDfriData(client).saveSppdRequest({ ...state, researchers: [{ ...linked, profile_id: 'other' }] }, { ...sppdInput, status: 'PENDING' }, 9), /bukan milik/)
})

test('deletes only own SPPD drafts and reviews only pending SPPD', async () => {
  const draft = { id: 5, status: 'DRAFT', created_by: researcherUser.id, version: 1 }
  const pendingRequest = { id: 6, status: 'PENDING', created_by: researcherUser.id, version: 3 }
  const state = { role: 'researcher', auth: { user: { id: researcherUser.id } }, sppdRequests: [draft, pendingRequest] }
  const { client, calls } = fakeClient({ sppd_requests: [{ id: 5, status: 'DRAFT' }, { id: 6, status: 'PENDING', version: 3 }] })
  const api = createDfriData(client)
  await api.deleteSppdRequest(state, 5)
  assert.deepEqual(calls[0].filters, [['id', 5], ['status', 'DRAFT']])
  await assert.rejects(api.deleteSppdRequest(state, 6), /draf SPPD/)
  await assert.rejects(api.deleteSppdRequest({ ...state, auth: { user: { id: 'other' } } }, 5), /draf SPPD/)

  await assert.rejects(api.reviewSppdRequest(state, 6, 'APPROVED'), /operator, admin, PIC, atau Kepala Pusat Riset/)
  const picState = { ...state, role: 'pic', picCenterId: 7, sppdRequests: [{ ...pendingRequest, researcher_id: 2 }] }
  await assert.rejects(api.reviewSppdRequest({ ...picState, researchers: [{ id: 2, pusat_riset_id: 8 }] }, 6, 'APPROVED', ''), /pusat risetnya/)
  const before = calls.length
  await api.reviewSppdRequest({ ...picState, researchers: [{ id: 2, pusat_riset_id: 7 }] }, 6, 'APPROVED', '')
  assert.equal(calls.length, before + 1)
  const staff = { ...state, role: 'operator' }
  await api.reviewSppdRequest(staff, 6, 'APPROVED', '')
  assert.deepEqual(calls.at(-1).update, { status: 'APPROVED', reviewer_note: '' })
  assert.deepEqual(calls.at(-1).filters, [['id', 6], ['status', 'PENDING'], ['version', 3]])
  await assert.rejects(api.reviewSppdRequest(staff, 6, 'REJECTED', ' '), /catatan/)
  await assert.rejects(api.reviewSppdRequest(staff, 5, 'APPROVED'), /sudah berubah/)
})

test('loads Rekap SPPD for staff and Ketua Divisi, and keeps working without the tables', async () => {
  const request = { id: '4', researcher_id: '2', proposal_id: '3', status: 'APPROVED', version: '1', travelers: [], daily_allowance_rate: '0', transport_cost: '0', lodging_rate: '0' }
  const realization = { id: '1', sppd_request_id: '4', researcher_id: '2', proposal_id: '3', daily_allowance: '100', transport_cost: '200', lodging_cost: '0', other_cost: '0',
    total: '300', budget_item_id: '1', transaction_id: null, version: '2', status: 'DRAFT' }
  const document = { id: '9', sppd_request_id: '4', document_type: 'KWITANSI', size_bytes: '1000' }
  const rows = { profiles, periset, transactions: [], sppd_requests: [request], sppd_realizations: [realization], sppd_documents: [document] }
  for (const user of [operator, finance, ketua, { id: 'admin' }]) {
    const state = await createDfriData(fakeClient(rows).client).load(user)
    assert.equal(state.sppdRekapAvailable, true)
    assert.equal(state.sppdRequests.length, 1)
    assert.deepEqual(state.sppdRealizations, [{ ...realization, id: 1, sppd_request_id: 4, researcher_id: 2, proposal_id: 3, daily_allowance: 100, transport_cost: 200,
      lodging_cost: 0, other_cost: 0, total: 300, budget_item_id: 1, transaction_id: null, version: 2 }])
    assert.deepEqual(state.sppdDocuments, [{ ...document, id: 9, sppd_request_id: 4, size_bytes: 1000 }])
  }
  const researcher = await createDfriData(fakeClient(rows).client).load(researcherUser)
  assert.equal(researcher.sppdRekapAvailable, false)
  assert.deepEqual(researcher.sppdRealizations, [])
  const missing = await createDfriData(fakeClient({ ...rows, sppd_realizations: { error: { code: 'PGRST205', message: 'Could not find public.sppd_realizations' } } }).client).load(ketua)
  assert.equal(missing.sppdRekapAvailable, false)
  assert.equal(missing.sppdRequests.length, 1)
  await assert.rejects(createDfriData(fakeClient({ ...rows, sppd_documents: { error: { code: '42501', message: 'permission denied for sppd_documents' } } }).client).load(operator), { code: '42501' })
})

test('saves and submits an SPPD realization through the database function', async () => {
  const calls = []
  const api = createDfriData({ rpc(name, params) { calls.push([name, params]); return { data: '1', error: null } } })
  const state = { role: 'operator', sppdRequests: [{ id: 4, status: 'APPROVED' }, { id: 5, status: 'PENDING' }], sppdRealizations: [] }
  const values = { daily_allowance: '1.500.000', transport_cost: '', lodging_cost: '200000', other_cost: '', other_description: '', budget_item_id: '1', realization_date: '2026-12-04', note: ' ok ' }
  await api.saveSppdRealization(state, 4, values)
  assert.deepEqual(calls[0], ['save_sppd_realization', { p_sppd_request_id: 4, p_submit: false, p_version: null, p_values: {
    daily_allowance: '1500000', transport_cost: '0', lodging_cost: '200000', other_cost: '0', other_description: '', note: 'ok', budget_item_id: '1', realization_date: '2026-12-04' } }])
  await api.saveSppdRealization({ ...state, role: 'finance', sppdRealizations: [{ sppd_request_id: 4, status: 'REJECTED', version: 6 }] }, '4', values, true)
  assert.equal(calls[1][1].p_submit, true)
  assert.equal(calls[1][1].p_version, 6)

  await assert.rejects(api.saveSppdRealization({ ...state, role: 'program' }, 4, values), /Hanya operator/)
  await assert.rejects(api.saveSppdRealization({ ...state, role: 'researcher' }, 4, values), /Hanya operator/)
  await assert.rejects(api.saveSppdRealization(state, 5, values), /sudah disetujui/)
  await assert.rejects(api.saveSppdRealization({ ...state, sppdRealizations: [{ sppd_request_id: 4, status: 'PENDING', version: 1 }] }, 4, values), /sedang diverifikasi/)
  await assert.rejects(api.saveSppdRealization(state, 4, { ...values, other_cost: '5000' }), /keterangan/)
  assert.equal(calls.length, 2)

  const failing = createDfriData({ rpc() { return { data: null, error: { code: 'P0001', message: 'Nominal melebihi sisa pagu periset.' } } } })
  await assert.rejects(failing.saveSppdRealization(state, 4, values, true), /sisa pagu periset/)
})

test('withdraws only a pending SPPD realization', async () => {
  const calls = []
  const api = createDfriData({ rpc(name, params) { calls.push([name, params]); return { data: null, error: null } } })
  const state = { role: 'operator', sppdRealizations: [{ sppd_request_id: 4, status: 'PENDING', version: 3 }, { sppd_request_id: 5, status: 'APPROVED', version: 1 }] }
  await api.withdrawSppdRealization(state, 4)
  assert.deepEqual(calls, [['withdraw_sppd_realization', { p_sppd_request_id: 4, p_version: 3 }]])
  await assert.rejects(api.withdrawSppdRealization(state, 5), /menunggu verifikasi/)
  await assert.rejects(api.withdrawSppdRealization({ ...state, role: 'program' }, 4), /Hanya operator/)
})

test('uploads SPPD documents per type and removes the row before the file', async () => {
  const state = { role: 'operator', auth: { user: { id: operator.id } }, sppdRequests: [{ id: 4, status: 'APPROVED' }, { id: 5, status: 'PENDING' }] }
  const file = { name: 'Kwitansi hotel.pdf', type: 'application/pdf', size: 2048 }
  const { client, calls } = fakeClient({ sppd_documents: [] })
  const api = createDfriData(client)
  const path = await api.uploadSppdDocument(state, 4, 'KWITANSI', file)
  assert.match(path, /^op\/[^/]+\.pdf$/)
  assert.equal(calls[0].bucket, 'sppd-documents')
  assert.deepEqual(calls[1].insert, { sppd_request_id: 4, document_type: 'KWITANSI', storage_path: path, original_name: 'Kwitansi hotel.pdf', mime_type: 'application/pdf', size_bytes: 2048 })
  await assert.rejects(api.uploadSppdDocument(state, 5, 'KWITANSI', file), /sudah disetujui/)
  await assert.rejects(api.uploadSppdDocument(state, 4, 'FOTO', file), /jenis dokumen/)
  await assert.rejects(api.uploadSppdDocument(state, 4, 'TIKET', { ...file, type: 'text/plain' }), /PDF, JPG/)
  await assert.rejects(api.uploadSppdDocument({ ...state, role: 'program' }, 4, 'TIKET', file), /Hanya operator/)

  const rejected = fakeClient({ sppd_documents: { error: { code: '42501', message: 'new row violates row-level security policy' } } })
  await assert.rejects(createDfriData(rejected.client).uploadSppdDocument(state, 4, 'TIKET', file), { code: '42501' })
  assert.deepEqual(rejected.calls.at(-1), { bucket: 'sppd-documents', remove: [rejected.calls.find(call => call.upload).upload] })

  const document = { id: 7, sppd_request_id: 4, storage_path: 'op/k.pdf' }
  const removal = fakeClient({ sppd_documents: [{ id: 7 }] })
  const remover = createDfriData(removal.client)
  await remover.removeSppdDocument({ role: 'finance', sppdDocuments: [document] }, 7)
  assert.equal(removal.calls[0].delete, true)
  assert.deepEqual(removal.calls[1], { bucket: 'sppd-documents', remove: ['op/k.pdf'] })
  assert.equal(await remover.getSppdDocumentUrl('op/k.pdf'), 'https://signed.example.test/op/k.pdf')
  const locked = fakeClient({ sppd_documents: [] })
  await assert.rejects(createDfriData(locked.client).removeSppdDocument({ role: 'operator', sppdDocuments: [document] }, 7), /sebelum realisasi diajukan/)
  assert.equal(locked.calls.some(call => call.remove), false)
})

test('compresses photos before validating and uploading them', async () => {
  const MB = 1024 * 1024
  const shrink = file => file.type.startsWith('image/') ? { name: file.name.replace(/\.\w+$/, '.jpg'), type: 'image/jpeg', size: 300 * 1024 } : file
  const prepared = []
  const prepareImage = async file => { prepared.push(file.name); return shrink(file) }
  const photo = { name: 'Kwitansi.png', type: 'image/png', size: 12 * MB }
  const sppdState = { role: 'operator', auth: { user: { id: operator.id } }, sppdRequests: [{ id: 4, status: 'APPROVED' }] }
  const { client, calls } = fakeClient({ sppd_documents: [] })
  const api = createDfriData(client, { prepareImage })
  const path = await api.uploadSppdDocument(sppdState, 4, 'KWITANSI', photo)
  assert.match(path, /^op\/[^/]+\.jpg$/)
  assert.deepEqual(calls[1].insert, { sppd_request_id: 4, document_type: 'KWITANSI', storage_path: path, original_name: 'Kwitansi.jpg', mime_type: 'image/jpeg', size_bytes: 300 * 1024 })
  assert.equal(calls[0].options.contentType, 'image/jpeg')

  const pdf = { name: 'invoice.pdf', type: 'application/pdf', size: 12 * MB }
  await assert.rejects(api.uploadSppdDocument(sppdState, 4, 'INVOICE', pdf), /maksimal 10 MB/)

  const rpdState = { role: 'researcher', auth: { user: { id: researcherUser.id } }, researchers: [{ id: 2, profile_id: researcherUser.id }] }
  const imagePath = await api.uploadRpdImage(rpdState, { name: 'barang.webp', type: 'image/webp', size: 9 * MB })
  assert.match(imagePath, /^researcher\/[^/]+\.jpg$/)
  await assert.rejects(createDfriData(client, { prepareImage: async file => file }).uploadRpdImage(rpdState, { name: 'besar.jpg', type: 'image/jpeg', size: 9 * MB }), /maksimal 5 MB/)
  await assert.rejects(api.uploadRpdImage(rpdState, { name: 'animasi.gif', type: 'image/gif', size: MB }), /JPG, PNG, atau WebP/)
  assert.deepEqual(prepared, ['Kwitansi.png', 'invoice.pdf', 'barang.webp'])

  // PIC mengunggah gambar ke foldernya sendiri, bukan ke folder periset yang dipilih.
  const picState = { role: 'pic', auth: { user: { id: 'pic-user' } }, researchers: [{ id: 2, profile_id: researcherUser.id }] }
  assert.match(await api.uploadRpdImage(picState, { name: 'barang.jpg', type: 'image/jpeg', size: MB }, 2), /^pic-user\/[^/]+\.jpg$/)
  const staffPath = await api.uploadRpdImage({ ...picState, role: 'operator' }, { name: 'barang.jpg', type: 'image/jpeg', size: MB }, 2)
  assert.match(staffPath, /^researcher\/[^/]+\.jpg$/)
})

test('the Tim Program directory loads for staff and is optional until its migration runs', async () => {
  const person = { id: 'tp-1', full_name: 'Nama Periset', nip: '123456789', unit_kerja: 'Pusat Demo', pusat_riset_id: '5', synced_at: '2026-12-28T00:00:00Z' }
  const state = await createDfriData(fakeClient({ profiles, periset, transactions: [], tim_program_people: [person] }).client).load(operator)
  assert.equal(state.timProgramAvailable, true)
  assert.deepEqual(state.timProgramPeople, [{ ...person, pusat_riset_id: 5 }])
  const missing = { error: { code: 'PGRST205', message: "Could not find the table 'public.tim_program_people' in the schema cache" } }
  const without = await createDfriData(fakeClient({ profiles, periset, transactions: [], tim_program_people: missing }).client).load(operator)
  assert.equal(without.timProgramAvailable, false)
  assert.deepEqual(without.timProgramPeople, [])
})

test('saving a researcher links or unlinks it to a Tim Program person', async () => {
  const loaded = await createDfriData(fakeClient({ profiles, periset, transactions: [] }).client).load(operator)
  const state = { ...loaded, timProgramPeople: [{ id: 'tp-1', full_name: 'Nama Periset', nip: null, pusat_riset_id: 5 }] }
  const values = { name: 'Periset', pusat_riset_id: '5', proposal_id: '3', pagu: '1000' }
  const writer = fakeClient({ researchers: { id: 2 } })
  const api = createDfriData(writer.client)
  await api.saveResearcher(state, { ...values, tim_program_id: 'tp-1' }, 2)
  assert.equal(writer.calls.at(-1).update.tim_program_id, 'tp-1')
  await api.saveResearcher(state, { ...values, tim_program_id: '' }, 2)
  assert.equal(writer.calls.at(-1).update.tim_program_id, null)
  await api.saveResearcher(state, values, 2)
  assert.equal(Object.hasOwn(writer.calls.at(-1).update, 'tim_program_id'), false)
  await assert.rejects(api.saveResearcher(state, { ...values, tim_program_id: 'tp-x' }, 2), /tidak ditemukan/)
})

test('syncing Tim Program calls the Edge Function and shows its error message', async () => {
  const state = await createDfriData(fakeClient({ profiles, periset, transactions: [] }).client).load(operator)
  const ok = fakeClient({ __invoke: { data: { people: 3 }, error: null } })
  assert.deepEqual(await createDfriData(ok.client).syncTimProgram(state), { people: 3 })
  assert.deepEqual(ok.calls.at(-1), { invoke: 'sync-tim-program', options: { method: 'POST' } })
  const failed = fakeClient({ __invoke: { data: null, error: { context: { json: async () => ({ error: 'Koneksi belum diatur.' }) } } } })
  await assert.rejects(createDfriData(failed.client).syncTimProgram(state), /Koneksi belum diatur/)
  const missing = fakeClient({ __invoke: { data: null, error: { message: 'Failed to send a request' } } })
  await assert.rejects(createDfriData(missing.client).syncTimProgram(state), /sync-tim-program/)
  await assert.rejects(createDfriData(ok.client).syncTimProgram({ ...state, role: 'program' }), /Peran ini tidak dapat/)
})

test('lists accounts through the database function and explains a missing migration', async () => {
  const rows = [{ id: 'u1', email: 'a@x', display_name: null, role: null, disabled: false, researcher_id: '4' }]
  const api = createDfriData({ rpc(name) { assert.equal(name, 'list_accounts'); return { data: rows, error: null } } })
  const accounts = await api.listAccounts({ role: 'ketua' })
  assert.equal(accounts[0].researcher_id, 4)
  assert.equal(accounts[0].display_name, '')
  const missing = createDfriData({ rpc() { return { data: null, error: { code: 'PGRST202', message: 'not found' } } } })
  await assert.rejects(missing.listAccounts({ role: 'admin' }), /belum dipasang/)
  for (const role of ['program', 'researcher']) await assert.rejects(api.listAccounts({ role }), /tidak dapat mengelola akun/)
})

test('creates an account through the create-account Edge Function', async () => {
  const state = { role: 'operator', auth: { user: { id: 'me' } }, researchers: [{ id: 4, profile_id: null }, { id: 5, profile_id: 'other' }] }
  const ok = fakeClient({ __invoke: { data: { id: 'new', email: 'ani@x.id' }, error: null } })
  const api = createDfriData(ok.client)
  assert.deepEqual(await api.createAccount(state, { email: ' Ani@X.id ', password: 'rahasia1', role: 'researcher', display_name: ' Ani ', researcher_id: '4' }), { id: 'new', email: 'ani@x.id' })
  assert.deepEqual(ok.calls.at(-1), { invoke: 'create-account', options: { method: 'POST', body: {
    email: 'ani@x.id', password: 'rahasia1', role: 'researcher', display_name: 'Ani', researcher_id: 4, pusat_riset_id: null } } })
  const count = ok.calls.length
  await assert.rejects(api.createAccount(state, { email: 'b@x.id', password: 'rahasia1', role: 'researcher', display_name: 'B', researcher_id: '5' }), /akun lain/)
  await assert.rejects(api.createAccount(state, { email: 'b@x.id', password: 'rahasia1', role: 'researcher', display_name: 'B', researcher_id: '9' }), /tidak ditemukan/)
  await assert.rejects(api.createAccount(state, { email: 'b@x.id', password: '123', role: 'admin', display_name: 'B' }), /minimal 6/)
  await assert.rejects(api.createAccount({ ...state, role: 'pic' }, { email: 'b@x.id', password: 'rahasia1', role: 'admin', display_name: 'B' }), /tidak dapat mengelola akun/)
  assert.equal(ok.calls.length, count)
  const taken = fakeClient({ __invoke: { data: null, error: { context: { json: async () => ({ error: 'Email ini sudah terdaftar.' }) } } } })
  await assert.rejects(createDfriData(taken.client).createAccount(state, { email: 'b@x.id', password: 'rahasia1', role: 'admin', display_name: 'B' }), /sudah terdaftar/)
  const missing = fakeClient({ __invoke: { data: null, error: { message: 'Failed to send a request' } } })
  await assert.rejects(createDfriData(missing.client).createAccount(state, { email: 'b@x.id', password: 'rahasia1', role: 'admin', display_name: 'B' }), /create-account/)
})

test('resets another account password through the create-account Edge Function', async () => {
  const state = { role: 'admin', auth: { user: { id: 'me' } }, researchers: [] }
  const ok = fakeClient({ __invoke: { data: { id: 'u1', email: 'ani@x.id' }, error: null } })
  const api = createDfriData(ok.client)
  assert.deepEqual(await api.resetAccountPassword(state, 'u1', 'baru1234'), { id: 'u1', email: 'ani@x.id' })
  assert.deepEqual(ok.calls.at(-1), { invoke: 'create-account', options: { method: 'POST', body: { action: 'reset_password', user_id: 'u1', password: 'baru1234' } } })
  const count = ok.calls.length
  await assert.rejects(api.resetAccountPassword(state, 'me', 'baru1234'), /Pengaturan → Password/)
  await assert.rejects(api.resetAccountPassword(state, 'u1', '123'), /minimal 6/)
  await assert.rejects(api.resetAccountPassword(state, 'u1', 'x'.repeat(73)), /maksimal 72/)
  await assert.rejects(api.resetAccountPassword(state, null, 'baru1234'), /Pilih akun/)
  await assert.rejects(api.resetAccountPassword({ ...state, role: 'researcher' }, 'u1', 'baru1234'), /tidak dapat mengelola akun/)
  assert.equal(ok.calls.length, count)
  const refused = fakeClient({ __invoke: { data: null, error: { context: { json: async () => ({ error: 'Akun ini dinonaktifkan.' }) } } } })
  await assert.rejects(createDfriData(refused.client).resetAccountPassword(state, 'u1', 'baru1234'), /dinonaktifkan/)
  const missing = fakeClient({ __invoke: { data: null, error: { message: 'Failed to send a request' } } })
  await assert.rejects(createDfriData(missing.client).resetAccountPassword(state, 'u1', 'baru1234'), /versi terbaru/)
})

test('disables and enables another account through the create-account Edge Function', async () => {
  const state = { role: 'operator', auth: { user: { id: 'me' } }, researchers: [] }
  const ok = fakeClient({ __invoke: { data: { id: 'u1', disabled: true }, error: null } })
  const api = createDfriData(ok.client)
  await api.setAccountDisabled(state, 'u1', true)
  assert.deepEqual(ok.calls.at(-1), { invoke: 'create-account', options: { method: 'POST', body: { action: 'set_disabled', user_id: 'u1', disabled: true } } })
  await api.setAccountDisabled(state, 'u1', false)
  assert.equal(ok.calls.at(-1).options.body.disabled, false)
  const count = ok.calls.length
  await assert.rejects(api.setAccountDisabled(state, 'me', true), /sendiri tidak dapat dinonaktifkan/)
  await assert.rejects(api.setAccountDisabled(state, '', true), /Pilih akun/)
  await assert.rejects(api.setAccountDisabled({ ...state, role: 'pic' }, 'u1', true), /tidak dapat mengelola akun/)
  assert.equal(ok.calls.length, count)
  const refused = fakeClient({ __invoke: { data: null, error: { context: { json: async () => ({ error: 'Akun demo lama tetap nonaktif.' }) } } } })
  await assert.rejects(createDfriData(refused.client).setAccountDisabled(state, 'u1', false), /demo lama/)
  const missing = fakeClient({ __invoke: { data: null, error: { message: 'Failed to send a request' } } })
  await assert.rejects(createDfriData(missing.client).setAccountDisabled(state, 'u1', true), /versi terbaru/)
})

test('loads funding types and manages them per fiscal year', async () => {
  const types = [{ id: '1', fiscal_year: 2026, kode: 'BKU', nama: 'BKU' }, { id: '2', fiscal_year: 2026, kode: 'RIIM', nama: 'RIIM' }]
  const loaded = fakeClient({ profiles: [{ id: 'u1', role: 'operator', display_name: 'Op' }], jenis_anggaran: types, periset: [], transactions: [] })
  assert.deepEqual((await createDfriData(loaded.client).load({ id: 'u1' })).fundingTypes, [
    { id: 1, fiscal_year: 2026, kode: 'BKU', nama: 'BKU' }, { id: 2, fiscal_year: 2026, kode: 'RIIM', nama: 'RIIM' }])
  const missing = fakeClient({ profiles: [{ id: 'u1', role: 'operator', display_name: 'Op' }], periset: [], transactions: [] })
  assert.equal((await createDfriData(missing.client).load({ id: 'u1' })).fundingTypes, null)

  const state = { role: 'finance', proposals: [{ id: 9, fiscal_year: 2026, funding_source: 'RIIM' }], fundingTypes: types.map(row => ({ ...row, id: Number(row.id) })) }
  const writer = fakeClient({ jenis_anggaran: [{ id: 1 }, { id: 2 }] })
  const api = createDfriData(writer.client)
  await api.saveFundingType(state, { fiscal_year: '2026', kode: ' lpdp ', nama: ' Hibah  LPDP ' })
  assert.deepEqual(writer.calls.at(-1).insert, { fiscal_year: 2026, kode: 'LPDP', nama: 'Hibah LPDP' })
  await api.saveFundingType(state, { fiscal_year: 2026, kode: 'BKU', nama: 'Buku Kas Umum' }, 1)
  assert.deepEqual(writer.calls.at(-1).update, { nama: 'Buku Kas Umum' })
  await assert.rejects(api.saveFundingType(state, { fiscal_year: 2026, kode: 'BKX', nama: 'X' }, 1), /tidak dapat diubah/)
  await assert.rejects(api.saveFundingType(state, { fiscal_year: 2026, kode: 'bku' }), /sudah ada di TA 2026/)
  await assert.rejects(api.saveFundingType(state, { fiscal_year: 2026, kode: 'A B' }), /huruf, angka, atau tanda hubung/)
  await assert.rejects(api.saveFundingType({ ...state, role: 'pic' }, { fiscal_year: 2026, kode: 'X' }), /tidak dapat mengubah/)
  await assert.rejects(api.saveFundingType({ ...state, fundingTypes: null }, { fiscal_year: 2026, kode: 'X' }), /202612290003/)
  await api.deleteFundingType(state, 1)
  assert.deepEqual(writer.calls.at(-1).filters, [['id', 1]])
  await assert.rejects(api.deleteFundingType(state, 2), /masih dipakai 1 proposal di TA 2026/)
  assert.equal(await api.copyFundingTypes(state, 2026, 2027), 2)
  assert.deepEqual(writer.calls.at(-1).insert, [{ fiscal_year: 2027, kode: 'BKU', nama: 'BKU' }, { fiscal_year: 2027, kode: 'RIIM', nama: 'RIIM' }])
  await assert.rejects(api.copyFundingTypes(state, 2026, 2026), /sudah ada di TA 2026/)
})

test('explains a proposal whose funding type is missing in its fiscal year', async () => {
  const failing = createDfriData({ from() { return { insert() { return Promise.resolve({ data: null, error: { code: '23503', message: 'insert or update on table "periset" violates foreign key constraint "periset_jenis_anggaran_fkey"' } }) } } } })
  const state = { role: 'admin', proposals: [], centers: [{ id: 5, name: 'Pusat' }], researchers: [], transactions: [], fundingTypes: null }
  await assert.rejects(failing.saveProposal(state, { researcher_name: 'A', title: 'B', total_fund: '1000', fiscal_year: '2026', funding_source: 'RIIM',
    period: '', type: 'UNCLASSIFIED', proposal_status: 'ACTIVE', contract_number: 'K-1', pusat_riset_ids: [5],
    budget_items: [{ id: 1, name: 'Belanja Bahan Riset', amount: '1000' }] }, null), /RIIM tidak tersedia di TA 2026/)
})

test('saves an account role and researcher link with set_account_role', async () => {
  const calls = []
  const api = createDfriData({ rpc(name, params) { calls.push([name, params]); return { data: null, error: null } } })
  const state = { role: 'finance', auth: { user: { id: 'me' } }, researchers: [{ id: 4, profile_id: null }, { id: 5, profile_id: 'other' }] }
  await api.saveAccount(state, 'u1', { role: 'researcher', display_name: ' Ani ', researcher_id: '4' })
  assert.deepEqual(calls[0], ['set_account_role', { p_user: 'u1', p_role: 'researcher', p_display_name: 'Ani', p_researcher_id: 4, p_pusat_riset_id: null }])
  await api.saveAccount(state, 'u1', { role: 'operator', display_name: 'Ani', researcher_id: '4' })
  assert.equal(calls[1][1].p_researcher_id, null)
  await assert.rejects(api.saveAccount(state, 'u1', { role: 'researcher', display_name: 'Ani', researcher_id: '5' }), /akun lain/)
  await assert.rejects(api.saveAccount(state, 'u1', { role: 'researcher', display_name: 'Ani', researcher_id: '9' }), /tidak ditemukan/)
  await assert.rejects(api.saveAccount(state, 'me', { role: 'admin', display_name: 'Saya' }), /akun Anda sendiri/)
  await assert.rejects(api.saveAccount({ ...state, role: 'program' }, 'u1', { role: 'admin', display_name: 'X' }), /tidak dapat mengelola akun/)
  const failing = createDfriData({ rpc() { return { data: null, error: { code: 'P0001', message: 'Akun tidak ditemukan atau sudah dinonaktifkan.' } } } })
  await assert.rejects(failing.saveAccount(state, 'u1', { role: 'admin', display_name: 'X' }), /dinonaktifkan/)
  assert.equal(calls.length, 2)
})

test('signs in with a Tim Program token through login-tim-program and verifyOtp', async () => {
  const calls = []
  const client = answer => ({
    functions: { invoke(name, options) { calls.push(['invoke', name, options]); return Promise.resolve(answer) } },
    auth: { verifyOtp(params) { calls.push(['verifyOtp', params]); return Promise.resolve({ data: {}, error: null }) } },
  })
  await createDfriData(client({ data: { token_hash: 'hash-1' }, error: null })).signInWithTimProgram('tim-token')
  assert.deepEqual(calls, [['invoke', 'login-tim-program', { method: 'POST', body: { token: 'tim-token' } }], ['verifyOtp', { token_hash: 'hash-1', type: 'magiclink' }]])
  const refused = { data: null, error: { context: { json: async () => ({ error: 'Akun Tim Program Anda belum terdaftar di Data Periset Web Keuangan. Hubungi admin keuangan.' }) } } }
  await assert.rejects(createDfriData(client(refused)).signInWithTimProgram('tim-token'), /belum terdaftar/)
  await assert.rejects(createDfriData(client({ data: null, error: {} })).signInWithTimProgram('tim-token'), /login-tim-program sudah dipasang/)
  await assert.rejects(createDfriData(client({ data: {}, error: null })).signInWithTimProgram('tim-token'), /Coba lagi dari Web Program/)
  await assert.rejects(createDfriData(client({ data: null, error: null })).signInWithTimProgram(''), /tidak ditemukan/)
  assert.equal(calls.filter(call => call[0] === 'verifyOtp').length, 1)
})

test('loads the Kepala Pusat Riset center from the head account of pusat_riset', async () => {
  const kapus = { id: 'kapus-user', email: 'kapus@example.test' }
  const { client } = fakeClient({ profiles: [...profiles, { id: kapus.id, role: 'kapus', display_name: 'Kapus Demo' }],
    periset, transactions: [], pusat_riset: [{ id: '5', name: 'Pusat Demo', head_profile_id: kapus.id }, { id: '6', name: 'Pusat Lain', head_profile_id: null }] })
  const state = await createDfriData(client).load(kapus)
  assert.equal(state.role, 'kapus')
  assert.equal(state.picCenterId, 5)
  assert.deepEqual(state.kapusAccounts, [{ id: kapus.id, name: 'Kapus Demo' }])
  assert.equal(state.rpdSignatureAvailable, true)
  assert.equal(state.purchaseAvailable, true)
  assert.equal(state.sppdAvailable, true)
  const unlinked = await createDfriData(fakeClient({ profiles: [{ id: kapus.id, role: 'kapus', display_name: 'Kapus Demo' }], periset, transactions: [] }).client).load(kapus)
  assert.equal(unlinked.picCenterId, null)
})

test('loads payments, payment items and kwitansi settings, and keeps working without the tables', async () => {
  const { client } = fakeClient({ profiles, periset, transactions: [],
    purchase_payments: [{ id: '4', rpd_request_id: '12', paid_on: '2026-11-05', admin_fee: '2500', admin_fee_label: 'Biaya Admin Tokopedia', version: '2' }],
    purchase_payment_items: [{ purchase_item_id: '20', payment_id: '4', amount: '950' }],
    kwitansi_settings: [{ value: { kotaRekap: 'Serpong' }, version: '3', updated_at: '2026-12-31T01:00:00Z' }] })
  const state = await createDfriData(client).load(finance)
  assert.equal(state.purchasePaymentsAvailable, true)
  assert.deepEqual(state.purchasePayments, [{ id: 4, rpd_request_id: 12, paid_on: '2026-11-05', admin_fee: 2500, admin_fee_label: 'Biaya Admin Tokopedia', version: 2 }])
  assert.deepEqual(state.purchasePaymentItems, [{ purchase_item_id: 20, payment_id: 4, amount: 950 }])
  assert.deepEqual(state.kwitansiSettings, { available: true, value: { kotaRekap: 'Serpong' }, version: 3, updated_at: '2026-12-31T01:00:00Z' })
  const researcherState = await createDfriData(client).load(researcherUser)
  assert.equal(researcherState.purchasePayments.length, 1)
  assert.deepEqual(researcherState.purchasePaymentItems, [])

  const missing = fakeClient({ profiles, periset, transactions: [],
    purchase_payments: { error: { code: 'PGRST205', message: "Could not find the table 'public.purchase_payments' in the schema cache" } },
    kwitansi_settings: { error: { code: '42P01', message: 'relation "public.kwitansi_settings" does not exist' } } })
  const fallback = await createDfriData(missing.client).load(operator)
  assert.equal(fallback.purchasePaymentsAvailable, false)
  assert.deepEqual([fallback.purchasePayments, fallback.purchasePaymentItems], [[], []])
  assert.deepEqual(fallback.kwitansiSettings, { available: false, value: null, version: 0, updated_at: null })
})

test('saves and deletes purchase payments and kwitansi settings through database functions', async () => {
  const calls = []
  const api = createDfriData({ rpc(name, params) { calls.push([name, params]); return { data: name === 'delete_purchase_payment' ? null : '4', error: null } } })
  const state = { role: 'pic', rpdRequests: [{ id: 7, status: 'APPROVED' }, { id: 8, status: 'PENDING' }],
    purchaseItems: [{ id: 1, rpd_request_id: 7 }, { id: 2, rpd_request_id: 8 }],
    purchasePayments: [{ id: 4, rpd_request_id: 7, version: 3 }], kwitansiSettings: { available: true, version: 2 } }
  const input = { requestId: 7, paidOn: '2026-11-05', adminFee: '2500', adminFeeLabel: 'Biaya Admin', items: [{ id: 1, amount: '950' }] }
  assert.equal(await api.savePurchasePayment(state, input), 4)
  assert.equal(await api.savePurchasePayment(state, { ...input, paymentId: 4 }), 4)
  await api.deletePurchasePayment(state, 4)
  assert.deepEqual(calls.slice(0, 3), [
    ['save_purchase_payment', { p_payment_id: null, p_request_id: 7, p_version: null, p_paid_on: '2026-11-05', p_admin_fee: 2500, p_admin_fee_label: 'Biaya Admin', p_items: [{ id: 1, amount: 950 }] }],
    ['save_purchase_payment', { p_payment_id: 4, p_request_id: 7, p_version: 3, p_paid_on: '2026-11-05', p_admin_fee: 2500, p_admin_fee_label: 'Biaya Admin', p_items: [{ id: 1, amount: 950 }] }],
    ['delete_purchase_payment', { p_payment_id: 4, p_version: 3 }],
  ])
  await assert.rejects(api.savePurchasePayment(state, { ...input, items: [{ id: 2, amount: '1' }] }), /ajuan RPD ini/)
  await assert.rejects(api.savePurchasePayment(state, { ...input, requestId: 8 }), /disetujui/)
  await assert.rejects(api.savePurchasePayment({ ...state, role: 'kapus' }, input), /operator, admin, atau PIC/)
  await assert.rejects(api.deletePurchasePayment(state, 99), /tidak ditemukan/)
  await assert.rejects(api.saveKwitansiSettings(state, {}), /pengelola/)
  assert.equal(await api.saveKwitansiSettings({ ...state, role: 'finance' }, { kotaRekap: ' Serpong ' }), 4)
  const [name, params] = calls.at(-1)
  assert.equal(name, 'save_kwitansi_settings')
  assert.equal(params.p_version, 2)
  assert.equal(params.p_value.kotaRekap, 'Serpong')
  assert.equal(params.p_value.tte, true)
  assert.equal(calls.length, 4)
})

test('uploads purchase documents to Google Drive when the drive-storage function is configured', async () => {
  const { client, calls } = fakeClient({ purchase_documents: [], __drive: { data: { id: 41, drive_url: 'https://drive.google.com/file/d/x/view' }, error: null } })
  const api = createDfriData(client)
  const state = { role: 'pic', auth: { user: { id: 'pic-id' } }, purchaseItems: [{ id: 20 }], purchaseCancellations: [{ id: 5, purchase_item_id: 20 }] }
  const file = new File(['%PDF'], 'inv.pdf', { type: 'application/pdf' })
  assert.equal(await api.uploadPurchaseDocument(state, 20, 'INVOICE', file, 5), 'https://drive.google.com/file/d/x/view')
  const call = calls.find(entry => entry.invoke === 'drive-storage')
  const form = call.options.body
  assert.deepEqual([form.get('action'), form.get('purchase_item_id'), form.get('document_type'), form.get('cancellation_id'), form.get('file').name],
    ['upload', '20', 'INVOICE', '5', 'inv.pdf'])
  // Tidak ada upload ke Supabase Storage maupun insert langsung.
  assert.equal(calls.some(entry => entry.upload || entry.insert), false)

  const refused = fakeClient({ __drive: { data: null, error: { context: { status: 403, json: async () => ({ error: 'Barang pembelian tidak dapat dikelola akun ini.' }) } } } })
  await assert.rejects(createDfriData(refused.client).uploadPurchaseDocument(state, 20, 'INVOICE', file), /tidak dapat dikelola/)
  const notDeployed = fakeClient({ purchase_documents: [], __drive: { data: null, error: { context: { status: 404, json: async () => ({ code: 'NOT_FOUND', message: 'Requested function was not found' }) } } } })
  await createDfriData(notDeployed.client).uploadPurchaseDocument(state, 20, 'INVOICE', file)
  assert.ok(notDeployed.calls.some(entry => entry.upload))
})

test('opens, removes and archives Drive documents through drive-storage', async () => {
  const pdf = new Blob(['%PDF'])
  const { client, calls } = fakeClient({ __drive: { data: pdf, error: null } })
  const api = createDfriData(client)
  const document = { id: 7, storage_provider: 'drive', mime_type: 'application/pdf', storage_path: null }
  const state = { role: 'operator', purchaseDocuments: [document] }
  const blob = await api.downloadPurchaseDocument(document)
  assert.equal(blob.type, 'application/pdf')
  await api.removePurchaseDocument(state, 7)
  assert.deepEqual(calls.filter(entry => entry.invoke).map(entry => entry.options.body), [{ action: 'download', document_id: 7 }, { action: 'remove', document_id: 7 }])
  assert.equal(calls.some(entry => entry.remove || entry.delete), false)

  const saved = fakeClient({ __drive: { data: { drive_url: 'https://drive.google.com/file/d/k/view' }, error: null } })
  const savedApi = createDfriData(saved.client)
  assert.equal(await savedApi.saveKwitansiToDrive({ role: 'pic' }, 7, 'Pembelian 1 - 05-11-2026.xlsx', new Blob(['PK'])), 'https://drive.google.com/file/d/k/view')
  const form = saved.calls.find(entry => entry.invoke).options.body
  assert.deepEqual([form.get('action'), form.get('rpd_request_id'), form.get('file_name'), form.get('file').type],
    ['save_kwitansi', '7', 'Pembelian 1 - 05-11-2026.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
  assert.equal(await savedApi.saveKwitansiToDrive({ role: 'kapus' }, 7, 'x.xlsx', new Blob(['PK'])), null)

  const unconfigured = createDfriData(fakeClient({}).client)
  assert.equal(await unconfigured.saveKwitansiToDrive({ role: 'operator' }, 7, 'x.xlsx', new Blob(['PK'])), null)
  assert.deepEqual(await unconfigured.driveStatus({ role: 'finance' }), { deployed: false, configured: false })
  await assert.rejects(unconfigured.driveStatus({ role: 'pic' }), /berakses penuh/)
  await assert.rejects(unconfigured.migrateDriveDocuments({ role: 'admin' }), /belum dipasang/)
  await assert.rejects(unconfigured.removePurchaseDocument(state, 7), /belum dapat dihapus/)
})
