import assert from 'node:assert/strict'
import test from 'node:test'
import { available, budgetItems, canAccessRoute, canManageAccounts, canManagePurchases, canManageResearchData, canManageResearchers, canManageRpd, canManageRpdSignatures, canUploadRpdSignedDocuments, canReviewSppd, canVerifyTransaction, managesResearcher, picManagesResearcher, canManageSppdRekap, canManageTransactions, canReviewTransactions, canViewPurchases, canViewSppd, canViewSppdRekap, hasFullAccess, proposals, reviewTransaction, saveTransaction, seed } from './demo.mjs'
import { budgetSummary, deleteProposal as deleteResearcher, migrateState, proposalBudgetItems, saveProposal as saveResearcher } from './demo.mjs'
import { cashBalance } from './transaction-ledger.mjs'

const proposal = proposals[0]
const input = { budget_item_id: 1, description: ' Uji sampel ', amount: '100000', transaction_date: '2026-01-15', recipient_name: '', spj_link: '', transaction_number: 'TRX/01', transaction_kind: 'KREDIT', procurement_method: 'E-COM', proposed_by: 'Periset' }

test('only approved Debet increases cash and Debet never consumes the proposal budget', () => {
  const initial = seed()
  const debit = { ...input, transaction_kind: 'DEBET', budget_item_id: '', amount: '200000000' }
  const submitted = saveTransaction(initial, proposal, debit, null, 'PENDING')
  const [row] = submitted.transactions
  assert.equal(row.proposal_id, null)
  assert.equal(row.budget_item_id, null)
  assert.equal(row.procurement_method, null)
  assert.equal(cashBalance(submitted.transactions), cashBalance(initial.transactions))
  const approved = reviewTransaction(submitted, row.id, 'APPROVED', '', 'ketua')
  assert.equal(cashBalance(approved.transactions) - cashBalance(initial.transactions), 200000000)
  assert.deepEqual(budgetSummary(proposal, approved.transactions), budgetSummary(proposal, initial.transactions))
  assert.throws(() => saveTransaction(initial, proposal, { ...input, procurement_method: '' }, null, 'DRAFT'), /metode pengadaan/)
})

test('creates a draft with default recipient and edits it without duplicating it', () => {
  const state = seed()
  const created = saveTransaction(state, proposal, input, null, 'DRAFT')
  const row = created.transactions[0]
  assert.equal(row.description, 'Uji sampel')
  assert.equal(row.recipient_name, proposal.researcher_name)
  assert.equal(row.status, 'DRAFT')
  const updated = saveTransaction(created, proposal, { ...input, amount: '250000' }, row.id, 'PENDING')
  assert.equal(updated.transactions.length, state.transactions.length + 1)
  assert.equal(updated.transactions[0].amount, '250000')
  assert.equal(updated.transactions[0].status, 'PENDING')
  assert.equal(available(budgetItems[0], updated.transactions, row.id), available(budgetItems[0], state.transactions))
})

test('rejects invalid amounts, unassigned budget items and approved transaction edits', () => {
  const state = seed()
  assert.throws(() => saveTransaction(state, proposal, { ...input, amount: '0' }, null, 'DRAFT'), /nominal/)
  assert.throws(() => saveTransaction(state, proposal, { ...input, amount: '999999999' }, null, 'DRAFT'), /melebihi/)
  assert.throws(() => saveTransaction(state, proposal, { ...input, budget_item_id: 3 }, null, 'DRAFT'), /pos anggaran/)
  assert.throws(() => saveTransaction(state, proposal, input, 1, 'PENDING'), /tidak dapat diedit/)
})

test('admin, operator, Ketua Divisi, and Tim Keuangan share full access', () => {
  const full = ['admin', 'operator', 'ketua', 'finance']
  const paths = ['/dashboard', '/verifikasi/2', '/periset', '/periset/1', '/proposals/1/transactions/create', '/rpd', '/sppd',
    '/transactions/approvals', '/transactions/rpd', '/transactions/sppd', '/purchases', '/reports/charts', '/reports/realization', '/accounts']
  for (const role of full) {
    assert.equal(hasFullAccess(role), true)
    for (const path of paths) assert.equal(canAccessRoute(role, path), true, role + ' ' + path)
    for (const can of [canManageResearchData, canManagePurchases, canViewPurchases, canViewSppd, canViewSppdRekap, canManageSppdRekap, canManageTransactions, canReviewTransactions, canManageAccounts]) {
      assert.equal(can(role), true, role + ' ' + can.name)
    }
  }
  assert.equal(hasFullAccess('ketua_divisi'), true)
})

test('Tim Program and Periset keep their limited access', () => {
  assert.equal(canAccessRoute('program', '/proposals/1'), true)
  assert.equal(canAccessRoute('program', '/reports/charts'), true)
  for (const path of ['/dashboard', '/sppd', '/transactions/sppd', '/reports/realization', '/accounts', '/periset']) assert.equal(canAccessRoute('program', path), false, path)
  for (const path of ['/dashboard', '/proposals', '/proposals/2', '/rpd', '/sppd', '/settings/profile', '/settings/password', '/settings/appearance', '/user-guide', '/transactions/rpd']) assert.equal(canAccessRoute('researcher', path), true, path)
  for (const path of ['/proposals/2/transactions', '/transactions/approvals', '/purchases', '/transactions/sppd', '/reports/realization', '/accounts']) assert.equal(canAccessRoute('researcher', path), false, path)
  for (const role of ['program', 'researcher', null, undefined]) {
    assert.equal(hasFullAccess(role), false)
    for (const can of [canManageResearchData, canManageRpd, canManagePurchases, canViewPurchases, canViewSppdRekap, canManageSppdRekap, canManageTransactions, canReviewTransactions, canManageAccounts]) {
      assert.equal(can(role), false, role + ' ' + can.name)
    }
  }
  assert.equal(canViewSppd('researcher'), true)
  assert.equal(canUploadRpdSignedDocuments('researcher'), true)
  assert.equal(canManageRpdSignatures('researcher'), false)
  for (const role of ['program', 'pic', null]) assert.equal(canUploadRpdSignedDocuments(role), false, role)
  for (const role of ['admin', 'operator', 'ketua', 'finance']) assert.equal(canUploadRpdSignedDocuments(role), true, role)
  assert.equal(canViewSppd('program'), false)
  assert.equal(canManageRpd('operator'), true)
  assert.equal(canAccessRoute(null, '/reports/charts'), false)
  const state = seed()
  assert.throws(() => reviewTransaction(state, 2, 'APPROVED', '', 'program'), /Peran ini tidak dapat/)
  assert.throws(() => saveTransaction(state, proposal, input, null, 'PENDING', 'program'), /Peran ini hanya/)
  assert.throws(() => saveTransaction(state, proposal, input, null, 'APPROVED', 'operator'), /Peran ini hanya/)
})

test('every full-access role can process transactions and review decisions', () => {
  const state = seed()
  const reviewers = { operator: 'Operator Demo', ketua: 'Ketua Divisi Demo', finance: 'Tim Keuangan Demo', admin: 'Administrator Demo' }
  for (const role of Object.keys(reviewers)) {
    const submitted = saveTransaction(state, proposal, input, null, 'PENDING', role)
    const row = submitted.transactions[0]
    assert.equal(row.status, 'PENDING')
    const approved = reviewTransaction(submitted, row.id, 'APPROVED', '', role)
    assert.equal(approved.transactions[0].review.reviewer, reviewers[role])
  }
})

test('only pending transactions can be approved and rejection requires a note', () => {
  const state = seed()
  assert.throws(() => reviewTransaction(state, 2, 'REJECTED', '  ', 'ketua'), /wajib diisi/)
  const approved = reviewTransaction(state, 2, 'APPROVED', '', 'ketua')
  assert.equal(approved.transactions.find(t => t.id === 2).status, 'APPROVED')
  assert.throws(() => reviewTransaction(approved, 2, 'APPROVED', '', 'ketua'), /menunggu verifikasi/)
})

test('Ketua Divisi can reject an approved transaction once with a new review note', () => {
  const state = seed()
  const approved = reviewTransaction(state, 2, 'APPROVED', '', 'ketua')
  assert.throws(() => reviewTransaction(approved, 2, 'REJECTED', 'Ubah data', 'program'), /Peran ini tidak dapat/)
  assert.throws(() => reviewTransaction(approved, 2, 'REJECTED', '  ', 'ketua'), /wajib diisi/)
  const now = new Date('2026-01-20T12:00:00Z')
  const rejected = reviewTransaction(approved, 2, 'REJECTED', ' Ubah data ', 'ketua', now)
  const row = rejected.transactions.find(t => t.id === 2)
  assert.equal(row.status, 'REJECTED')
  assert.deepEqual(row.review, { reviewer: 'Ketua Divisi Demo', timestamp: now.toISOString(), note: 'Ubah data' })
  assert.throws(() => reviewTransaction(rejected, 2, 'REJECTED', 'Ubah data', 'ketua'), /menunggu verifikasi/)
})

test('stores the reviewer, timestamp and note, then clears the decision on resubmission', () => {
  const now = new Date('2026-01-20T12:00:00Z')
  const rejected = reviewTransaction(seed(), 2, 'REJECTED', ' Lengkapi bukti ', 'ketua', now)
  const persisted = JSON.parse(JSON.stringify(rejected))
  const row = persisted.transactions.find(t => t.id === 2)
  assert.equal(row.status, 'REJECTED')
  assert.deepEqual(row.review, { reviewer: 'Ketua Divisi Demo', timestamp: now.toISOString(), note: 'Lengkapi bukti' })
  assert.throws(() => saveTransaction(persisted, proposal, input, 2, 'DRAFT'), /diajukan ulang/)
  const resubmitted = saveTransaction(persisted, proposal, input, 2, 'PENDING')
  assert.equal(resubmitted.transactions[0].id, 2)
  assert.equal(resubmitted.transactions[0].status, 'PENDING')
  assert.equal(resubmitted.transactions[0].review, undefined)
})

const researcher = { researcher_name: ' Periset Fiktif ', title: ' Proposal Demo ', total_fund: '500000' }

test('adds and edits a researcher, preserves legacy transactions, and protects linked data', () => {
  const { proposals: _proposals, ...legacy } = seed()
  const migrated = migrateState(legacy)
  assert.equal(migrated.transactions, legacy.transactions)
  assert.equal(migrated.proposals.length, 2)
  assert.equal(migrateState({ ...migrated, proposals: [] }).proposals.length, 0)
  assert.throws(() => saveResearcher(migrated, { ...researcher, total_fund: 0 }, null, 'operator'), /lebih dari nol/)
  assert.throws(() => saveResearcher(migrated, researcher, null, 'program'), /Peran ini tidak dapat/)
  assert.equal(canAccessRoute('program', '/periset'), false)
  const state = saveResearcher(migrated, researcher, null, 'operator')
  const row = state.proposals.at(-1)
  assert.equal(row.researcher_name, 'Periset Fiktif')
  const edited = saveResearcher(state, { ...researcher, title: 'Revisi', total_fund: '600000' }, row.id, 'operator')
  assert.equal(edited.proposals.at(-1).title, 'Revisi')
  assert.equal(proposalBudgetItems(edited.proposals.at(-1))[0].amount, '600000')
  assert.throws(() => deleteResearcher(edited, 1, 'operator'), /memiliki transaksi/)
  assert.throws(() => deleteResearcher(edited, row.id, 'program'), /Peran ini tidak dapat/)
  assert.equal(deleteResearcher(edited, row.id, 'operator').proposals.length, 2)
})

test('stores annual project references and prevents duplicate program IDs within a fiscal year', () => {
  const firstYear = saveResearcher(seed(), {
    ...researcher,
    fiscal_year: '2027',
    program_project_id: ' PROGRAM-01 ',
  }, null, 'operator')
  const saved = firstYear.proposals.at(-1)
  assert.equal(saved.fiscal_year, 2027)
  assert.equal(saved.program_project_id, 'PROGRAM-01')
  assert.throws(() => saveResearcher(firstYear, {
    ...researcher,
    fiscal_year: '2027',
    program_project_id: 'PROGRAM-01',
  }, null, 'operator'), /sudah digunakan pada tahun anggaran ini/)

  const nextYear = saveResearcher(firstYear, {
    ...researcher,
    fiscal_year: '2028',
    program_project_id: 'PROGRAM-01',
  }, null, 'operator')
  assert.equal(nextYear.proposals.at(-1).program_project_id, 'PROGRAM-01')
  assert.throws(() => saveResearcher(seed(), { ...researcher, fiscal_year: '1999' }, null, 'operator'), /antara 2000 dan 2100/)
})

test('creates an itemized RAB and requires its lines to match the total proposal ceiling', () => {
  const items = [
    { id: 1, name: 'Bahan Penelitian', amount: '300000' },
    { id: 2, name: 'Perjalanan Dinas', amount: '200000' },
  ]
  const saved = saveResearcher(seed(), { ...researcher, budget_items: items }, null, 'operator')
  assert.equal(saved.proposals.at(-1).total_fund, '500000')
  assert.deepEqual(proposalBudgetItems(saved.proposals.at(-1)).map(({ id, name, amount }) => [id, name, amount]), [
    [1, 'Bahan Penelitian', '300000'],
    [2, 'Perjalanan Dinas', '200000'],
  ])
  assert.throws(() => saveResearcher(seed(), { ...researcher, budget_items: [{ ...items[0], amount: '300001' }, items[1]] }, null, 'operator'), /jumlah seluruh pos RAB/)
  assert.throws(() => saveResearcher(seed(), { ...researcher, budget_items: [items[0], { ...items[1], id: 1 }] }, null, 'operator'), /ID unik/)
  assert.throws(() => saveResearcher(seed(), { ...researcher, budget_items: [{ ...items[0], name: ' ' }, items[1]] }, null, 'operator'), /Nama pos RAB/)
})

test('itemized RAB edits preserve transaction-linked budget lines and committed amounts', () => {
  const state = seed()
  const items = [
    { id: 1, name: 'Bahan Penelitian', amount: '53700000' },
    { id: 2, name: 'Pengujian Laboratorium', amount: '96300000' },
  ]
  const edited = saveResearcher(state, { ...proposal, budget_items: items }, proposal.id, 'operator')
  assert.deepEqual(proposalBudgetItems(edited.proposals[0]).map(item => item.amount), items.map(item => item.amount))
  assert.throws(() => saveResearcher(state, {
    ...proposal, budget_items: [{ id: 2, name: 'Gabungan', amount: '150000000' }],
  }, proposal.id, 'operator'), /sudah dipakai transaksi/)
  assert.throws(() => saveResearcher(state, {
    ...proposal, budget_items: [{ ...items[0], amount: '53699999' }, { ...items[1], amount: '96300001' }],
  }, proposal.id, 'operator'), /Pagu pos RAB/)
})

test('reserves pending transactions separately and changes remaining only on approval', () => {
  const initial = saveResearcher(seed(), researcher, null, 'operator')
  const row = initial.proposals.at(-1)
  const draft = saveTransaction(initial, row, { ...input, amount: '500000' }, null, 'DRAFT')
  const submitted = saveTransaction(draft, row, { ...input, amount: '300000' }, null, 'PENDING')
  const id = submitted.transactions[0].id
  assert.deepEqual(budgetSummary(row, submitted.transactions), { ceiling: 500000, realized: 0, pending: 300000, remaining: 500000 })
  assert.throws(() => saveTransaction(submitted, row, { ...input, amount: '200001' }, null, 'PENDING'), /melebihi sisa/)
  assert.throws(() => saveResearcher(submitted, { ...researcher, total_fund: '299999' }, row.id, 'operator'), /Pagu tidak boleh kurang/)
  const approved = reviewTransaction(submitted, id, 'APPROVED', '', 'ketua')
  assert.deepEqual(budgetSummary(row, approved.transactions), { ceiling: 500000, realized: 300000, pending: 0, remaining: 200000 })
  const rejected = reviewTransaction(submitted, id, 'REJECTED', 'Revisi', 'ketua')
  assert.deepEqual(budgetSummary(row, rejected.transactions), { ceiling: 500000, realized: 0, pending: 0, remaining: 500000 })
})

test('restores the original RAB split after lowering and restoring the proposal ceiling', () => {
  const state = seed()
  const lowered = saveResearcher(state, { ...proposal, total_fund: '60700001' }, proposal.id, 'operator')
  const lines = proposalBudgetItems(lowered.proposals[0])
  assert.deepEqual(lines.map(item => item.amount), ['53700000', '7000001'])
  const restored = saveResearcher(lowered, proposal, proposal.id, 'operator')
  assert.deepEqual(proposalBudgetItems(restored.proposals[0]).map(item => item.amount), ['65000000', '85000000'])
  const submitted = saveTransaction(restored, proposal, input, null, 'PENDING')
  assert.equal(submitted.transactions[0].budget_item_id, lines[0].id)
  assert.equal(submitted.transactions[0].status, 'PENDING')
})

test('PIC manages its center and only views the rest', () => {
  for (const path of ['/dashboard', '/proposals', '/proposals/3', '/periset', '/rpd', '/sppd', '/purchases', '/transactions/approvals', '/verifikasi/12', '/user-guide', '/settings/profile', '/settings/password', '/settings/appearance']) assert.equal(canAccessRoute('pic', path), true, path)
  for (const path of ['/accounts', '/transactions', '/transactions/create', '/proposals/3/transactions', '/transactions/rpd', '/transactions/sppd', '/reports/budget-card', '/reports/charts', '/kwitanku', '/verifikasi/x']) assert.equal(canAccessRoute('pic', path), false, path)
  assert.equal(hasFullAccess('pic'), false)
  for (const can of [canManageRpd, canManageResearchers, canManagePurchases, canViewPurchases, canViewSppd, canReviewSppd, canReviewTransactions]) assert.equal(can('pic'), true, can.name)
  for (const can of [canManageResearchData, canViewSppdRekap, canManageSppdRekap, canManageTransactions, canManageAccounts]) assert.equal(can('pic'), false, can.name)

  const researchers = [{ id: 1, pusat_riset_id: 7 }, { id: 2, pusat_riset_id: 8 }]
  const pic = { role: 'pic', picCenterId: 7, researchers, auth: { user: { id: 'pic' } } }
  assert.equal(managesResearcher(pic, researchers[0]), true)
  assert.equal(managesResearcher(pic, researchers[1]), false)
  assert.equal(managesResearcher({ ...pic, picCenterId: null }, researchers[0]), false)
  assert.equal(picManagesResearcher(pic, 1), true)
  assert.equal(picManagesResearcher(pic, 2), false)
  assert.equal(canVerifyTransaction(pic, { researcher_id: 1, created_by: 'op' }), true)
  assert.equal(canVerifyTransaction(pic, { researcher_id: 2, created_by: 'op' }), false)
  assert.equal(canVerifyTransaction(pic, { researcher_id: null, created_by: 'op' }), false)
  const operator = { ...pic, role: 'operator' }
  assert.equal(managesResearcher(operator, researchers[1]), true)
  assert.equal(canVerifyTransaction(operator, { researcher_id: 2, created_by: 'op' }), true)
  assert.equal(canVerifyTransaction({ ...operator, auth: { user: { id: 'op' } } }, { researcher_id: 2, created_by: 'op' }), false)
})
