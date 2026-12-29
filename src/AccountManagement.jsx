import React, { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { RefreshCcw, Save, UserCog, X } from 'lucide-react'
import { accountLabel, accountRoles, accountSummary, filterAccounts, linkableResearchers, roleLabel } from './accounts.mjs'
import { researcherOptionLabels } from './researcher-filter.mjs'

const emptyForm = { display_name: '', role: '', researcher_id: '', pusat_riset_id: '' }
const dateTime = value => value ? new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : 'Belum pernah'

function Field({ label, help, children }) {
  return <label className="field"><span>{label}</span>{children}{help && <small>{help}</small>}</label>
}

export default function AccountManagement({ state, api, write, saving }) {
  const role = state.role
  const userId = state.auth.user.id
  const [accounts, setAccounts] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)
  const [generation, setGeneration] = useState(0)
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api.listAccounts({ role })
      .then(rows => { if (active) { setAccounts(rows); setLoadError('') } })
      .catch(err => { if (active) setLoadError(err.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api, role, generation])
  const reloadAccounts = () => { setLoading(true); setGeneration(value => value + 1) }

  const researcherLabels = researcherOptionLabels(state.researchers, state.centers ?? [])
  const editing = accounts?.find(account => account.id === editingId)
  const researcherOptions = linkableResearchers(state.researchers, editingId)
    .slice().sort((a, b) => researcherLabels.get(a.id).localeCompare(researcherLabels.get(b.id), 'id'))
  const listed = accounts ? filterAccounts(accounts, { query, role: roleFilter }) : []
  const summary = accounts && accountSummary(accounts)
  const centerNames = new Map((state.centers ?? []).map(center => [center.id, center.name]))

  function edit(account) {
    setEditingId(account?.id ?? null)
    setForm(account ? { display_name: account.display_name, role: account.role ?? '', researcher_id: account.researcher_id ? String(account.researcher_id) : '',
      pusat_riset_id: account.pic_pusat_riset_id ? String(account.pic_pusat_riset_id) : '' } : emptyForm)
    setError('')
  }
  function change(field, value) {
    setForm(current => {
      const next = { ...current, [field]: value }
      if (field === 'role' && value !== 'researcher') next.researcher_id = ''
      if (field === 'role' && value !== 'pic') next.pusat_riset_id = ''
      if (field === 'researcher_id' && value && !current.display_name.trim()) {
        next.display_name = state.researchers.find(row => String(row.id) === value)?.name ?? ''
      }
      return next
    })
  }
  async function submit(event) {
    event.preventDefault()
    setError('')
    try {
      await write(dfri => dfri.saveAccount(state, editingId, form))
      toast.success('Akun ' + accountLabel(editing) + ' disimpan.')
      edit(null)
      reloadAccounts()
    } catch (err) {
      setError(err.message)
      toast.error(err.message)
    }
  }

  return <>
    <header className="page-heading"><div><h1>Kelola Akun</h1><p>Atur role setiap akun, tautkan akun periset ke data periset, dan pilih pusat riset untuk PIC.</p></div></header>
    {loadError && <p className="error" role="alert">{loadError}</p>}
    <div className="researchers-layout">
      <section className="card review-queue" aria-labelledby="account-form-heading">
        {editing ? <form onSubmit={submit} aria-busy={saving}>
          <h2 id="account-form-heading">Atur Akun</h2>
          <p className="account-email">{editing.email || 'Akun tanpa email'}</p>
          {error && <p className="error" role="alert">{error}</p>}
          <Field label="Nama Tampilan" help="Ditampilkan di menu akun dan riwayat verifikasi."><input value={form.display_name} maxLength={120} onChange={event => change('display_name', event.target.value)} required /></Field>
          <Field label="Role"><select value={form.role} onChange={event => change('role', event.target.value)} required>
            <option value="">Pilih role</option>
            {accountRoles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></Field>
          {form.role === 'researcher' && <Field label="Data Periset" help={researcherOptions.length ? 'Akun periset hanya melihat proposal, RPD, dan SPPD dari data periset ini.' : 'Semua data periset sudah ditautkan ke akun lain. Tambahkan periset di Data Periset.'}>
            <select value={form.researcher_id} onChange={event => change('researcher_id', event.target.value)}>
              <option value="">Belum ditautkan</option>
              {researcherOptions.map(row => <option key={row.id} value={row.id}>{researcherLabels.get(row.id)}</option>)}
            </select></Field>}
          {form.role === 'researcher' && !form.researcher_id && <p className="purchase-warning" role="status">Tanpa tautan, akun periset belum dapat melihat proposal atau membuat ajuan.</p>}
          {form.role === 'pic' && <Field label="Pusat Riset" help="PIC mengelola periset pusat riset ini, memverifikasi transaksi, RPD, dan SPPD-nya, serta mengelola pembeliannya. Dashboard seluruh pusat riset hanya dapat dilihat. Satu pusat riset boleh memiliki lebih dari satu PIC.">
            <select value={form.pusat_riset_id} onChange={event => change('pusat_riset_id', event.target.value)} required>
              <option value="">Pilih pusat riset</option>
              {(state.centers ?? []).map(center => <option key={center.id} value={center.id}>{center.name}</option>)}
            </select></Field>}
          <div className="actions">
            <button type="submit" className="button primary" disabled={saving}><Save size={16} /> Simpan Akun</button>
            <button type="button" className="button" onClick={() => edit(null)} disabled={saving}><X size={16} /> Batal</button>
          </div>
        </form> : <>
          <h2 id="account-form-heading">Menambah Akun</h2>
          <ol className="account-steps">
            <li>Buat akun di Supabase Dashboard: <strong>Authentication → Users → Add user</strong>, isi email dan kata sandi awal.</li>
            <li>Muat ulang daftar ini. Akun baru muncul paling atas dengan status <strong>Belum ada role</strong>.</li>
            <li>Pilih <strong>Atur</strong>, isi nama tampilan, pilih role, lalu pilih data periset yang ditautkan (periset) atau pusat riset yang dipegang (PIC).</li>
          </ol>
          <p className="account-note">Administrator, Operator, Ketua Divisi, dan Tim Keuangan memiliki akses penuh yang sama. Role akun Anda sendiri hanya dapat diubah oleh akun berakses penuh lain.</p>
        </>}
      </section>
      <section className="card review-queue" aria-labelledby="account-list-heading">
        <h2 id="account-list-heading">Daftar Akun</h2>
        <div className="researcher-filters">
          <Field label="Cari akun"><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Nama atau email" /></Field>
          <Field label="Role"><select value={roleFilter} onChange={event => setRoleFilter(event.target.value)}>
            <option value="">Semua role</option>
            <option value="none">Belum ada role</option>
            {accountRoles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></Field>
          <button type="button" className="button" onClick={reloadAccounts} disabled={loading}><RefreshCcw size={16} /> Muat Ulang</button>
        </div>
        {summary && <p className="researcher-filter-summary" role="status">
          <strong>{summary.total}</strong> akun aktif · <strong>{summary.withoutRole}</strong> belum ada role · <strong>{summary.researchersWithoutLink}</strong> akun periset belum ditautkan · <strong>{summary.pics}</strong> PIC pusat riset
        </p>}
        <div className="table-scroll"><table className="account-table">
          <thead><tr><th>Akun</th><th>Role</th><th>Periset / Pusat Riset</th><th>Terakhir Masuk</th><th>Aksi</th></tr></thead>
          <tbody>{loading && !accounts ? <tr><td colSpan="5" className="empty">Memuat daftar akun…</td></tr>
            : listed.length ? listed.map(account => <tr key={account.id} className={account.id === editingId ? 'selected' : undefined}>
              <td><strong>{account.display_name || '—'}</strong><small>{account.email || 'Akun tanpa email'}</small></td>
              <td><span className={'status' + (account.role ? '' : ' pending')}>{roleLabel(account.role)}</span></td>
              <td>{account.role === 'pic' ? centerNames.get(account.pic_pusat_riset_id) ?? 'Pusat riset #' + account.pic_pusat_riset_id
                : account.role !== 'researcher' ? '—'
                : account.researcher_id ? researcherLabels.get(account.researcher_id) ?? 'Periset #' + account.researcher_id
                : <span className="status rejected">Belum ditautkan</span>}</td>
              <td>{dateTime(account.last_sign_in_at)}</td>
              <td>{account.disabled ? <span className="status">Nonaktif</span>
                : account.id === userId ? <span className="status">Akun Anda</span>
                : <button type="button" className="button" onClick={() => edit(account)} disabled={saving}><UserCog size={16} /> Atur</button>}</td>
            </tr>)
            : <tr><td colSpan="5" className="empty">{accounts?.length ? 'Tidak ada akun yang cocok dengan filter.' : 'Belum ada akun.'}</td></tr>}</tbody>
        </table></div>
      </section>
    </div>
  </>
}
