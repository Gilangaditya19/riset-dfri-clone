import React, { useState } from 'react'
import toast from 'react-hot-toast'
import { Copy, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { fiscalYearOptions } from './fiscal-year.mjs'
import { fundingTypesForYear, fundingTypeUsage, missingFundingTypes } from './funding-types.mjs'

function Field({ label, help, children }) {
  return <label className="field"><span>{label}</span>{children}{help && <small>{help}</small>}</label>
}

const emptyForm = { kode: '', nama: '' }

// Jenis anggaran riset per Tahun Anggaran: ditambah, diubah namanya, atau dihapus oleh akun berakses penuh.
export default function FundingTypes({ state, write, saving }) {
  const [currentYear] = useState(() => new Date().getFullYear())
  const years = fiscalYearOptions([...(state.fundingTypes ?? []).map(type => type.fiscal_year), ...state.proposals.map(proposal => proposal.fiscal_year)], currentYear - 1)
  const [year, setYear] = useState(currentYear)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState('')
  const installed = Boolean(state.fundingTypes)
  const types = fundingTypesForYear(state, year)
  const editing = installed ? types.find(type => type.id === editingId) : null
  const copyable = installed ? missingFundingTypes(state, year - 1, year) : []

  function edit(type) {
    setEditingId(type?.id ?? null)
    setForm(type ? { kode: type.kode, nama: type.nama } : emptyForm)
    setError('')
  }
  function selectYear(value) { setYear(Number(value)); edit(null) }
  async function change(action, success) {
    setError('')
    try {
      const value = await write(action)
      toast.success(typeof success === 'function' ? success(value) : success)
      return true
    } catch (err) {
      setError(err.message)
      toast.error(err.message)
      return false
    }
  }
  async function submit(event) {
    event.preventDefault()
    const input = { fiscal_year: year, kode: form.kode, nama: form.nama }
    if (await change(api => api.saveFundingType(state, input, editing?.id), editing ? 'Nama jenis anggaran disimpan.' : 'Jenis anggaran ' + form.kode.trim().toUpperCase() + ' ditambahkan ke TA ' + year + '.')) edit(null)
  }
  async function remove(type) {
    if (!window.confirm('Hapus jenis anggaran ' + type.kode + ' dari TA ' + type.fiscal_year + '? Proposal TA ini tidak dapat memilihnya lagi.')) return
    if (await change(api => api.deleteFundingType(state, type.id), 'Jenis anggaran ' + type.kode + ' dihapus dari TA ' + type.fiscal_year + '.') && editingId === type.id) edit(null)
  }
  async function copyPrevious() {
    const codes = copyable.map(type => type.kode).join(', ')
    if (!window.confirm('Salin ' + codes + ' dari TA ' + (year - 1) + ' ke TA ' + year + '?')) return
    await change(api => api.copyFundingTypes(state, year - 1, year), count => count + ' jenis anggaran disalin ke TA ' + year + '.')
  }

  return <>
    <header className="page-heading"><div><h1>Jenis Anggaran</h1><p>Daftar jenis anggaran riset (sumber dana) untuk setiap Tahun Anggaran. Proposal hanya dapat memilih jenis anggaran yang ada di tahunnya.</p></div></header>
    {!installed && <p className="purchase-warning" role="status">Fitur Jenis Anggaran belum dipasang di database. Sementara ini setiap tahun memakai BKU dan RIIM. Jalankan migrasi <code>202612290003_jenis_anggaran.sql</code>.</p>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="researchers-layout">
      <section className="card review-queue" aria-labelledby="funding-form-heading">
        <form onSubmit={submit} aria-busy={saving}>
          <h2 id="funding-form-heading">{editing ? 'Ubah Nama Jenis Anggaran' : 'Tambah Jenis Anggaran'}</h2>
          <Field label="Tahun Anggaran"><select value={year} onChange={event => selectYear(event.target.value)}>{years.map(value => <option key={value} value={value}>TA {value}</option>)}</select></Field>
          <Field label="Kode" help={editing ? 'Kode tidak dapat diubah karena dipakai proposal dan laporan.' : 'Contoh: BKU, RIIM, LPDP. Huruf besar, angka, atau tanda hubung; maksimal 20 karakter.'}>
            <input value={form.kode} maxLength={20} onChange={event => setForm(current => ({ ...current, kode: event.target.value.toUpperCase() }))} readOnly={Boolean(editing)} required disabled={!installed} /></Field>
          <Field label="Nama" help="Opsional. Bila kosong, nama sama dengan kode.">
            <input value={form.nama} maxLength={120} onChange={event => setForm(current => ({ ...current, nama: event.target.value }))} disabled={!installed} /></Field>
          <div className="actions">
            <button type="submit" className="button primary" disabled={saving || !installed}>{editing ? <><Save size={16} /> Simpan Nama</> : <><Plus size={16} /> Tambah ke TA {year}</>}</button>
            {editing && <button type="button" className="button" onClick={() => edit(null)} disabled={saving}><X size={16} /> Batal</button>}
          </div>
        </form>
        {copyable.length > 0 && <div className="funding-copy">
          <p className="account-note">TA {year - 1} memiliki {copyable.length} jenis anggaran yang belum ada di TA {year}: {copyable.map(type => type.kode).join(', ')}.</p>
          <button type="button" className="button" onClick={copyPrevious} disabled={saving}><Copy size={16} /> Salin dari TA {year - 1}</button>
        </div>}
      </section>
      <section className="card review-queue" aria-labelledby="funding-list-heading">
        <h2 id="funding-list-heading">Jenis Anggaran TA {year}</h2>
        <div className="table-scroll"><table>
          <thead><tr><th>Kode</th><th>Nama</th><th>Proposal</th>{installed && <th>Aksi</th>}</tr></thead>
          <tbody>{types.length ? types.map(type => {
            const used = fundingTypeUsage(state, type)
            return <tr key={type.id} className={type.id === editingId ? 'selected' : undefined}>
              <td><code>{type.kode}</code></td><td>{type.nama}</td><td>{used}</td>
              {installed && <td><div className="actions">
                <button type="button" className="button" onClick={() => edit(type)} disabled={saving}><Pencil size={15} /> Ubah Nama</button>
                <button type="button" className="button danger-text" onClick={() => remove(type)} disabled={saving || used > 0} title={used ? 'Masih dipakai ' + used + ' proposal di TA ' + type.fiscal_year + '.' : undefined}><Trash2 size={15} /> Hapus</button>
              </div></td>}
            </tr>
          }) : <tr><td colSpan={installed ? 4 : 3} className="empty">Belum ada jenis anggaran untuk TA {year}. Tambahkan di form ini{copyable.length ? ' atau salin dari TA ' + (year - 1) : ''}.</td></tr>}</tbody>
        </table></div>
      </section>
    </div>
  </>
}
