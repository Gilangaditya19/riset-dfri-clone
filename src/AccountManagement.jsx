import React, { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Copy, KeyRound, RefreshCcw, Save, UserCheck, UserCog, UserPlus, UserX, X } from 'lucide-react'
import { accountLabel, accountRoles, accountSummary, canChangeAccountStatus, filterAccounts, generatePassword, linkableResearchers, roleLabel } from './accounts.mjs'
import { researcherOptionLabels } from './researcher-filter.mjs'

const emptyForm = { display_name: '', role: '', researcher_id: '', pusat_riset_id: '' }
const emptyNewForm = { email: '', password: '', ...emptyForm }
const dateTime = value => value ? new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : 'Belum pernah'

function Field({ label, help, children }) {
  return <label className="field"><span>{label}</span>{children}{help && <small>{help}</small>}</label>
}

// Perubahan satu field form akun; role baru melepas tautan periset atau pusat riset yang tidak berlaku lagi.
function applyChange(current, field, value, researchers) {
  const next = { ...current, [field]: value }
  if (field === 'role' && value !== 'researcher') next.researcher_id = ''
  if (field === 'role' && !['pic', 'kapus'].includes(value)) next.pusat_riset_id = ''
  if (field === 'researcher_id' && value && !current.display_name.trim()) {
    next.display_name = researchers.find(row => String(row.id) === value)?.name ?? ''
  }
  return next
}

// Nama tampilan, role, dan tautan periset atau pusat riset: sama untuk Tambah Akun dan Atur Akun.
function RoleFields({ form, change, researcherOptions, researcherLabels, centers, accountId = null }) {
  return <>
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
        {centers.map(center => <option key={center.id} value={center.id}>{center.name}</option>)}
      </select></Field>}
    {form.role === 'kapus' && <Field label="Pusat Riset yang Dipimpin" help="Kepala Pusat Riset hanya melihat dashboard, proposal, periset, transaksi, RPD, pembelian, dan SPPD pusat riset ini, serta memverifikasi transaksi, RPD, dan SPPD-nya. Satu pusat riset hanya punya satu akun Kepala Pusat Riset.">
      <select value={form.pusat_riset_id} onChange={event => change('pusat_riset_id', event.target.value)} required>
        <option value="">Pilih pusat riset</option>
        {centers.map(center => {
          const taken = center.head_profile_id && center.head_profile_id !== accountId
          return <option key={center.id} value={center.id} disabled={Boolean(taken)}>{center.name}{taken ? ' — dipimpin ' + (center.head_account_name || 'akun lain') : ''}</option>
        })}
      </select></Field>}
  </>
}

// Data masuk yang baru dibuat atau diatur ulang; kata sandinya hanya tampil sekali di sini.
function CredentialsBox({ credentials, onClose }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText('Email: ' + credentials.email + '\nKata sandi: ' + credentials.password)
      toast.success('Data masuk disalin.')
    } catch {
      toast.error('Gagal menyalin. Salin manual dari kotak ini.')
    }
  }
  return <div className="account-created" role="status">
    <p><strong>{credentials.title}</strong> Berikan data masuk ini kepada pemiliknya, lalu minta ia mengganti kata sandi di Pengaturan → Password. Kata sandi tidak dapat dilihat lagi setelah kotak ini ditutup.</p>
    <dl><dt>Email</dt><dd>{credentials.email || 'Akun tanpa email'}</dd><dt>Kata sandi</dt><dd><code>{credentials.password}</code></dd></dl>
    <div className="actions">
      <button type="button" className="button" onClick={copy}><Copy size={16} /> Salin</button>
      <button type="button" className="button" onClick={onClose}><X size={16} /> Tutup</button>
    </div>
  </div>
}

function PasswordInput({ value, onChange, help, label }) {
  return <Field label={label} help={help}>
    <div className="account-password">
      <input type="text" value={value} minLength={6} maxLength={72} autoComplete="new-password" spellCheck={false} onChange={event => onChange(event.target.value)} required />
      <button type="button" className="button" onClick={() => onChange(generatePassword())}><KeyRound size={16} /> Buat Acak</button>
    </div></Field>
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
  const [newForm, setNewForm] = useState(emptyNewForm)
  const [newError, setNewError] = useState('')
  const [created, setCreated] = useState(null)
  const [newPassword, setNewPassword] = useState('')
  const [resetError, setResetError] = useState('')
  const [statusError, setStatusError] = useState('')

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
  const sortResearchers = rows => rows.slice().sort((a, b) => researcherLabels.get(a.id).localeCompare(researcherLabels.get(b.id), 'id'))
  const researcherOptions = sortResearchers(linkableResearchers(state.researchers, editingId))
  const freeResearchers = sortResearchers(linkableResearchers(state.researchers, null))
  const listed = accounts ? filterAccounts(accounts, { query, role: roleFilter }) : []
  const summary = accounts && accountSummary(accounts)
  const centerNames = new Map((state.centers ?? []).map(center => [center.id, center.name]))
  const kapusCenter = accountId => (state.centers ?? []).find(center => center.head_profile_id === accountId)

  function edit(account) {
    setEditingId(account?.id ?? null)
    setForm(account ? { display_name: account.display_name, role: account.role ?? '', researcher_id: account.researcher_id ? String(account.researcher_id) : '',
      pusat_riset_id: account.role === 'kapus' ? String(kapusCenter(account.id)?.id ?? '')
        : account.pic_pusat_riset_id ? String(account.pic_pusat_riset_id) : '' } : emptyForm)
    setError('')
    setNewPassword('')
    setResetError('')
    setStatusError('')
  }
  const change = (field, value) => setForm(current => applyChange(current, field, value, state.researchers))
  const changeNew = (field, value) => setNewForm(current => applyChange(current, field, value, state.researchers))
  async function create(event) {
    event.preventDefault()
    setNewError('')
    try {
      await write(dfri => dfri.createAccount(state, newForm))
      setCreated({ title: 'Akun ' + newForm.display_name.trim() + ' dibuat.', email: newForm.email.trim().toLowerCase(), password: newForm.password })
      toast.success('Akun ' + newForm.display_name.trim() + ' dibuat.')
      setNewForm(emptyNewForm)
      reloadAccounts()
    } catch (err) {
      setNewError(err.message)
      toast.error(err.message)
    }
  }
  async function resetPassword(event) {
    event.preventDefault()
    setResetError('')
    if (!window.confirm('Ganti kata sandi akun ' + accountLabel(editing) + '? Kata sandi lamanya tidak berlaku lagi.')) return
    try {
      await write(dfri => dfri.resetAccountPassword(state, editingId, newPassword))
      setCreated({ title: 'Kata sandi akun ' + accountLabel(editing) + ' diatur ulang.', email: editing.email, password: newPassword })
      toast.success('Kata sandi ' + accountLabel(editing) + ' diatur ulang.')
      edit(null)
    } catch (err) {
      setResetError(err.message)
      toast.error(err.message)
    }
  }
  async function changeStatus(account, disabled) {
    const label = accountLabel(account)
    const question = disabled
      ? 'Nonaktifkan akun ' + label + '? Akun ini tidak dapat masuk lagi sampai diaktifkan. Sesi yang sedang terbuka berakhir paling lama 1 jam lagi. Data dan riwayatnya tetap disimpan.'
      : 'Aktifkan lagi akun ' + label + '? Akun ini dapat masuk lagi dengan role dan kata sandi sebelumnya.'
    if (!window.confirm(question)) return
    setStatusError('')
    try {
      await write(dfri => dfri.setAccountDisabled(state, account.id, disabled))
      toast.success('Akun ' + label + (disabled ? ' dinonaktifkan.' : ' diaktifkan lagi.'))
      if (disabled) edit(null)
      reloadAccounts()
    } catch (err) {
      if (disabled) setStatusError(err.message)
      toast.error(err.message)
    }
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
    <header className="page-heading"><div><h1>Kelola Akun</h1><p>Tambah akun, atur role setiap akun, tautkan akun periset ke data periset, dan pilih pusat riset untuk PIC.</p></div></header>
    {loadError && <p className="error" role="alert">{loadError}</p>}
    <div className="researchers-layout">
      <section className="card review-queue" aria-labelledby="account-form-heading">
        {editing ? <><form onSubmit={submit} aria-busy={saving}>
          <h2 id="account-form-heading">Atur Akun</h2>
          <p className="account-email">{editing.email || 'Akun tanpa email'}</p>
          {error && <p className="error" role="alert">{error}</p>}
          <RoleFields form={form} change={change} researcherOptions={researcherOptions} researcherLabels={researcherLabels} centers={state.centers ?? []} accountId={editingId} />
          <div className="actions">
            <button type="submit" className="button primary" disabled={saving}><Save size={16} /> Simpan Akun</button>
            <button type="button" className="button" onClick={() => edit(null)} disabled={saving}><X size={16} /> Batal</button>
          </div>
        </form>
        <form className="account-reset" onSubmit={resetPassword} aria-busy={saving} aria-labelledby="account-reset-heading">
          <h3 id="account-reset-heading">Atur Ulang Kata Sandi</h3>
          <p className="account-note">Untuk pemilik akun yang lupa kata sandinya. Kata sandi lama langsung tidak berlaku. Akun yang masuk lewat Tim Program juga dapat masuk dengan kata sandi ini.</p>
          {resetError && <p className="error" role="alert">{resetError}</p>}
          <PasswordInput label="Kata Sandi Baru" value={newPassword} onChange={setNewPassword} help="Minimal 6 karakter." />
          <div className="actions">
            <button type="submit" className="button" disabled={saving}><KeyRound size={16} /> Atur Ulang Kata Sandi</button>
          </div>
        </form>
        {canChangeAccountStatus(editing, userId) && <section className="account-reset" aria-labelledby="account-disable-heading">
          <h3 id="account-disable-heading">Nonaktifkan Akun</h3>
          <p className="account-note">Untuk akun yang tidak dipakai lagi, misalnya pemiliknya pindah tugas. Akun nonaktif tidak dapat masuk, termasuk lewat Tim Program. Role, tautan periset, dan riwayatnya tetap disimpan, dan akun dapat diaktifkan lagi dari Daftar Akun.</p>
          {statusError && <p className="error" role="alert">{statusError}</p>}
          <div className="actions">
            <button type="button" className="button danger" onClick={() => changeStatus(editing, true)} disabled={saving}><UserX size={16} /> Nonaktifkan Akun</button>
          </div>
        </section>}</> : <form onSubmit={create} aria-busy={saving}>
          <h2 id="account-form-heading">Tambah Akun</h2>
          {created && <CredentialsBox credentials={created} onClose={() => setCreated(null)} />}
          {newError && <p className="error" role="alert">{newError}</p>}
          <Field label="Email" help="Dipakai untuk masuk. Email yang sama dengan akun Web Program juga bisa masuk lewat tombol Tim Program.">
            <input type="email" value={newForm.email} maxLength={254} autoComplete="off" onChange={event => changeNew('email', event.target.value)} required /></Field>
          <PasswordInput label="Kata Sandi Awal" value={newForm.password} onChange={value => changeNew('password', value)} help="Minimal 6 karakter. Pemilik akun dapat menggantinya setelah masuk." />
          <RoleFields form={newForm} change={changeNew} researcherOptions={freeResearchers} researcherLabels={researcherLabels} centers={state.centers ?? []} />
          <div className="actions">
            <button type="submit" className="button primary" disabled={saving}><UserPlus size={16} /> Tambah Akun</button>
            <button type="button" className="button" onClick={() => { setNewForm(emptyNewForm); setNewError('') }} disabled={saving}><X size={16} /> Kosongkan</button>
          </div>
          <p className="account-note">Administrator, Operator, Ketua Divisi, dan Tim Keuangan memiliki akses penuh yang sama. Untuk mengubah akun yang sudah ada, pilih <strong>Atur</strong> di Daftar Akun. Role akun Anda sendiri hanya dapat diubah oleh akun berakses penuh lain.</p>
        </form>}
      </section>
      <section className="card review-queue" aria-labelledby="account-list-heading">
        <h2 id="account-list-heading">Daftar Akun</h2>
        <div className="researcher-filters">
          <Field label="Cari akun"><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Nama atau email" /></Field>
          <Field label="Role"><select value={roleFilter} onChange={event => setRoleFilter(event.target.value)}>
            <option value="">Semua role</option>
            <option value="none">Belum ada role</option>
            <option value="disabled">Nonaktif</option>
            {accountRoles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></Field>
          <button type="button" className="button" onClick={reloadAccounts} disabled={loading}><RefreshCcw size={16} /> Muat Ulang</button>
        </div>
        {summary && <p className="researcher-filter-summary" role="status">
          <strong>{summary.total}</strong> akun aktif · <strong>{summary.withoutRole}</strong> belum ada role · <strong>{summary.researchersWithoutLink}</strong> akun periset belum ditautkan · <strong>{summary.pics}</strong> PIC pusat riset · <strong>{summary.disabled}</strong> nonaktif
        </p>}
        <div className="table-scroll"><table className="account-table">
          <thead><tr><th>Akun</th><th>Role</th><th>Periset / Pusat Riset</th><th>Terakhir Masuk</th><th>Aksi</th></tr></thead>
          <tbody>{loading && !accounts ? <tr><td colSpan="5" className="empty">Memuat daftar akun…</td></tr>
            : listed.length ? listed.map(account => <tr key={account.id} className={account.id === editingId ? 'selected' : undefined}>
              <td><strong>{account.display_name || '—'}</strong><small>{account.email || 'Akun tanpa email'}</small></td>
              <td><span className={'status' + (account.role ? '' : ' pending')}>{roleLabel(account.role)}</span></td>
              <td>{account.role === 'pic' ? centerNames.get(account.pic_pusat_riset_id) ?? 'Pusat riset #' + account.pic_pusat_riset_id
                : account.role === 'kapus' ? kapusCenter(account.id)?.name ?? <span className="status rejected">Belum ditautkan</span>
                : account.role !== 'researcher' ? '—'
                : account.researcher_id ? researcherLabels.get(account.researcher_id) ?? 'Periset #' + account.researcher_id
                : <span className="status rejected">Belum ditautkan</span>}</td>
              <td>{dateTime(account.last_sign_in_at)}</td>
              <td>{account.disabled ? <div className="account-actions"><span className="status">Nonaktif</span>
                  {canChangeAccountStatus(account, userId) && <button type="button" className="button" onClick={() => changeStatus(account, false)} disabled={saving}><UserCheck size={16} /> Aktifkan</button>}</div>
                : account.id === userId ? <span className="status">Akun Anda</span>
                : <button type="button" className="button" onClick={() => edit(account)} disabled={saving}><UserCog size={16} /> Atur</button>}</td>
            </tr>)
            : <tr><td colSpan="5" className="empty">{accounts?.length ? 'Tidak ada akun yang cocok dengan filter.' : 'Belum ada akun.'}</td></tr>}</tbody>
        </table></div>
      </section>
    </div>
  </>
}
