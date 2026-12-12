import { deleteResearcher, organizations, reviewTransaction, saveResearcher, saveTransaction } from './demo.mjs'

export function mapProposal(row) {
  return { ...row, id: Number(row.id), organization_id: organizations[0].id, total_fund: String(row.total_fund),
    contract_number: row.contract_number ?? 'DEMO/' + String(row.id).padStart(3, '0'),
    budget_items: row.budget_items.map(item => ({ id: Number(item.id), proposal_id: Number(row.id), name: item.name, amount: String(item.amount) })) }
}

export function mapTransaction(row, profiles) {
  const { periset_id, reviewer_note, verified_at, verified_by, ...transaction } = row
  return { ...transaction, id: Number(row.id), proposal_id: Number(periset_id), budget_item_id: Number(row.budget_item_id), amount: String(row.amount),
    ...(verified_at && { review: { reviewer: profiles.find(profile => profile.id === verified_by)?.display_name ?? 'Ketua Divisi', note: reviewer_note ?? '', timestamp: verified_at } }) }
}

async function result(request) {
  const { data, error } = await request
  if (error) throw new Error(error.message)
  return data
}

async function allRows(client, table, ascending) {
  const rows = []
  const limit = 100
  for (let from = 0; ; from += limit) {
    const page = await result(client.from(table).select('*').order('id', { ascending }).range(from, from + limit - 1))
    rows.push(...page)
    if (page.length < limit) return rows
  }
}

async function requireChanged(query, message = 'Data sudah berubah atau Anda tidak memiliki akses. Muat ulang lalu coba lagi.') {
  const row = await result(query.select('id').maybeSingle())
  if (!row) throw new Error(message)
}

export function createDfriData(client) {
  return {
    subscribe(onSession) {
      const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => onSession(session?.user ?? null))
      return () => subscription.unsubscribe()
    },
    signIn(email, password) {
      return result(client.auth.signInWithPassword({ email, password }))
    },
    signOut() {
      return result(client.auth.signOut({ scope: 'local' }))
    },
    async load(user) {
      const profiles = await result(client.from('profiles').select('id,role,display_name'))
      const profile = profiles.find(p => p.id === user.id)
      if (!profile || !['operator', 'ketua_divisi'].includes(profile.role)) throw new Error('Profil akun DFRI belum tersedia.')
      const [proposals, transactions] = await Promise.all([allRows(client, 'periset', true), allRows(client, 'transactions', false)])
      return { role: profile.role === 'ketua_divisi' ? 'ketua' : 'operator',
        auth: { user: { id: user.id, email: user.email, name: profile.display_name, organization: organizations[0] } },
        proposals: proposals.map(mapProposal), transactions: transactions.map(row => mapTransaction(row, profiles)) }
    },
    async saveResearcher(state, input, id) {
      const { proposals } = saveResearcher(state, input, id, state.role)
      const { researcher_name, title, total_fund, budget_items } = id ? proposals.find(p => p.id === id) : proposals.at(-1)
      const row = { researcher_name, title, total_fund, budget_items: budget_items.map(({ id, name, amount }) => ({ id, name, amount })) }
      const table = client.from('periset')
      const previous = state.proposals.find(p => p.id === id)
      if (previous) {
        await requireChanged(table.update(row).eq('id', id).eq('title', previous.title).eq('researcher_name', previous.researcher_name).eq('total_fund', previous.total_fund))
      } else await result(table.insert(row))
    },
    async deleteResearcher(state, id) {
      deleteResearcher(state, id, state.role)
      await requireChanged(client.from('periset').delete().eq('id', id))
    },
    async saveTransaction(state, proposal, input, id, status) {
      const { transactions: [saved] } = saveTransaction(state, proposal, input, id, status, state.role)
      const { budget_item_id, transaction_date, description, amount, recipient_name, spj_link } = saved
      const row = { budget_item_id, transaction_date, description, amount, recipient_name, spj_link, status }
      const table = client.from('transactions')
      if (id) await requireChanged(table.update(row).eq('id', id).eq('status', state.transactions.find(t => t.id === id).status))
      else await result(table.insert({ ...row, periset_id: saved.proposal_id }))
    },
    async deleteTransaction(id) {
      await requireChanged(client.from('transactions').delete().eq('id', id).neq('status', 'APPROVED'))
    },
    async reviewTransaction(state, id, status, note) {
      const { transactions } = reviewTransaction(state, id, status, note, state.role)
      const { review, version } = transactions.find(t => t.id === id)
      const stale = 'Transaksi telah diubah, muat ulang'
      if (version == null) throw new Error(stale)
      await requireChanged(client.from('transactions').update({ status, reviewer_note: review.note })
        .eq('id', id).eq('status', 'PENDING').eq('version', version), stale)
    },
  }
}
