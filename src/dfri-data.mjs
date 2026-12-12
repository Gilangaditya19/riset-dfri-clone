import { organizations, reviewTransaction, saveProposal, saveTransaction, types } from './demo.mjs'

export const proposalStatuses = { DRAFT: 'Draf', ACTIVE: 'Aktif', COMPLETED: 'Selesai' }

function mapProposal(row, linkedCenters) {
  const pusat_riset_id = row.pusat_riset_id == null ? null : Number(row.pusat_riset_id)
  const centerIds = new Set(linkedCenters)
  if (pusat_riset_id !== null) centerIds.add(pusat_riset_id)
  return { ...row, id: Number(row.id), organization_id: organizations[0].id,
    pusat_riset_id, centerIds: [...centerIds], total_fund: String(row.total_fund),
    budget_items: row.budget_items.map(item => ({ id: Number(item.id), proposal_id: Number(row.id), name: item.name, amount: String(item.amount) })) }
}

export function mapTransaction(row, profiles) {
  const { periset_id, reviewer_note, verified_at, verified_by, ...transaction } = row
  return { ...transaction, id: Number(row.id), proposal_id: Number(periset_id), budget_item_id: row.budget_item_id == null ? null : Number(row.budget_item_id), amount: String(row.amount),
    ...(verified_at && { review: { reviewer: profiles.find(profile => profile.id === verified_by)?.display_name ?? 'Ketua Divisi', note: reviewer_note ?? '', timestamp: verified_at } }) }
}

async function result(request) {
  const { data, error } = await request
  if (error) throw Object.assign(new Error(error.message), { code: error.code })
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

function proposalPayload(state, input, id) {
  const { proposals } = saveProposal(state, input, id, state.role)
  const { researcher_name, title, total_fund, budget_items } = id ? proposals.find(p => p.id === id) : proposals.at(-1)
  return { researcher_name, title, total_fund, budget_items: budget_items.map(({ id, name, amount }) => ({ id, name, amount })) }
}

function requireOperator(state) {
  if (state.role !== 'operator') throw new Error('Hanya operator yang dapat mengubah data periset, proposal, dan pusat riset.')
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
      const [proposals, transactions, centers, researcherRows] = await Promise.all([
        allRows(client, 'periset', true), allRows(client, 'transactions', false), allRows(client, 'pusat_riset', true), allRows(client, 'researchers', true),
      ])
      const researchers = researcherRows.map(row => ({ ...row, id: Number(row.id), proposal_id: Number(row.proposal_id),
        pusat_riset_id: row.pusat_riset_id == null ? null : Number(row.pusat_riset_id) }))
      const proposalCenters = new Map()
      for (const row of researchers) {
        if (row.pusat_riset_id === null) continue
        if (!proposalCenters.has(row.proposal_id)) proposalCenters.set(row.proposal_id, new Set())
        proposalCenters.get(row.proposal_id).add(row.pusat_riset_id)
      }
      return { role: profile.role === 'ketua_divisi' ? 'ketua' : 'operator',
        auth: { user: { id: user.id, email: user.email, name: profile.display_name, organization: organizations[0] } },
        researchers, proposals: proposals.map(row => mapProposal(row, proposalCenters.get(Number(row.id)))),
        transactions: transactions.map(row => mapTransaction(row, profiles)),
        centers: centers.map(row => ({ ...row, id: Number(row.id) })).sort((a, b) => a.name.localeCompare(b.name, 'id')) }
    },
    async saveResearcher(state, input, id) {
      requireOperator(state)
      const name = input.name.trim()
      if (!name) throw new Error('Isi nama periset.')
      const pusat_riset_id = Number(input.pusat_riset_id)
      if (!state.centers.some(center => center.id === pusat_riset_id)) throw new Error('Pilih pusat riset yang valid.')
      const proposal_id = Number(input.proposal_id)
      if (!state.proposals.some(proposal => proposal.id === proposal_id)) throw new Error('Pilih proposal yang valid.')
      const row = { name, pusat_riset_id, proposal_id }
      const table = client.from('researchers')
      if (id) {
        const previous = state.researchers.find(researcher => researcher.id === id)
        if (!previous) throw new Error('Data periset tidak ditemukan.')
        const query = table.update(row).eq('id', id).eq('name', previous.name).eq('proposal_id', previous.proposal_id)
        await requireChanged(previous.pusat_riset_id === null
          ? query.is('pusat_riset_id', null)
          : query.eq('pusat_riset_id', previous.pusat_riset_id))
      } else await result(table.insert(row))
    },
    async deleteResearcher(state, id) {
      requireOperator(state)
      await requireChanged(client.from('researchers').delete().eq('id', id))
    },
    async saveProposal(state, input, id) {
      requireOperator(state)
      const contract_number = input.contract_number?.trim()
      const scheme = input.scheme?.trim()
      const period = input.period.trim()
      const { type, proposal_status } = input
      const pusat_riset_id = input.pusat_riset_id === undefined ? undefined : Number(input.pusat_riset_id)
      if (contract_number !== undefined && (!contract_number || contract_number.length > 120)) throw new Error('Isi nomor kontrak (maksimal 120 karakter).')
      if (scheme?.length > 120 || period.length > 80) throw new Error('Skema atau periode terlalu panjang.')
      if (!Object.hasOwn(types, type) || !Object.hasOwn(proposalStatuses, proposal_status)) throw new Error('Pilih jenis dan status proposal yang valid.')
      if (pusat_riset_id !== undefined && !state.centers.some(center => center.id === pusat_riset_id)) throw new Error('Pilih pusat riset yang valid.')
      const row = { ...proposalPayload(state, input, id), period: period || null, type, proposal_status,
        ...(contract_number !== undefined && { contract_number }),
        ...(scheme !== undefined && { scheme: scheme || null }),
        ...(pusat_riset_id !== undefined && { pusat_riset_id }) }
      const table = client.from('periset')
      if (id) {
        const previous = state.proposals.find(p => p.id === id)
        const query = table.update(row).eq('id', id).eq('title', previous.title)
          .eq('researcher_name', previous.researcher_name).eq('total_fund', previous.total_fund)
        await requireChanged(previous.pusat_riset_id === null
          ? query.is('pusat_riset_id', null)
          : query.eq('pusat_riset_id', previous.pusat_riset_id))
      } else await result(table.insert(row))
    },
    async deleteProposal(state, id) {
      requireOperator(state)
      if (state.researchers.some(row => row.proposal_id === id)) throw new Error('Proposal masih digunakan oleh periset dan tidak dapat dihapus.')
      if (state.transactions.some(row => row.proposal_id === id)) throw new Error('Proposal masih memiliki transaksi dan tidak dapat dihapus.')
      try {
        await requireChanged(client.from('periset').delete().eq('id', id))
      } catch (error) {
        if (error.code === '23503') throw new Error('Proposal masih digunakan oleh periset atau transaksi dan tidak dapat dihapus.')
        throw error
      }
    },
    async saveCenter(state, input, id) {
      requireOperator(state)
      const name = input.trim()
      if (!name || name.length > 120) throw new Error('Isi nama pusat riset (maksimal 120 karakter).')
      try {
        if (id) {
          await requireChanged(client.from('pusat_riset').update({ name }).eq('id', id))
          return id
        }
        const row = await result(client.from('pusat_riset').insert({ name }).select('id').single())
        return Number(row.id)
      } catch (error) {
        if (error.code === '23505') throw new Error('Nama pusat riset sudah digunakan.')
        throw error
      }
    },
    async deleteCenter(state, id) {
      requireOperator(state)
      const message = 'Pusat riset masih digunakan oleh periset atau proposal dan tidak dapat dihapus.'
      if (state.researchers.some(row => row.pusat_riset_id === id) || state.proposals.some(row => row.pusat_riset_id === id)) throw new Error(message)
      try {
        await requireChanged(client.from('pusat_riset').delete().eq('id', id))
      } catch (error) {
        if (error.code === '23503') throw new Error(message)
        throw error
      }
    },
    async saveTransaction(state, proposal, input, id, status) {
      const { transactions: [saved] } = saveTransaction(state, proposal, input, id, status, state.role)
      const { budget_item_id, transaction_date, description, amount, recipient_name, spj_link, transaction_number, transaction_kind, procurement_method, proposed_by } = saved
      const row = { budget_item_id, transaction_date, description, amount, recipient_name, spj_link, transaction_number, transaction_kind, procurement_method, proposed_by, status }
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
