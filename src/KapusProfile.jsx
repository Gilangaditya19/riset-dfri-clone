import React, { useState } from 'react'
import toast from 'react-hot-toast'

function Field({ label, help, children }) { return <label className="field"><span>{label}</span>{children}{help && <small>{help}</small>}</label> }

// Ketua Divisi = Kepala Pusat Riset: data ini menjadi blok "Menyetujui" di RPD pusat riset yang dipimpinnya.
export default function KapusProfile({ state, write, saving }) {
  const userId = state.auth.user.id
  const ownCenter = state.centers.find(center => center.head_profile_id === userId)
  const [centerId, setCenterId] = useState(ownCenter ? String(ownCenter.id) : '')
  const center = state.centers.find(row => row.id === Number(centerId))
  const [pending, setPending] = useState(false)
  async function submit(e) {
    e.preventDefault()
    if (pending || saving) return
    const data = new FormData(e.currentTarget)
    setPending(true)
    try {
      await write(client => client.saveKapusProfile(state, Object.fromEntries(data)))
      toast.success('Profil Kepala Pusat Riset disimpan. Data ini dipakai di blok TTD RPD ' + center.name + '.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPending(false)
    }
  }
  return <section className="kapus-profile">
    <h2>Profil Kepala Pusat Riset</h2>
    <p>Pilih pusat riset yang Anda pimpin. Nama, jabatan, pangkat, dan NIP di bawah dipakai pada blok <strong>Menyetujui</strong> di dokumen RPD (cetak PDF dan Excel) pusat riset tersebut.</p>
    <form key={centerId} onSubmit={submit}>
      <Field label="Kepala Pusat Riset dari">
        <select name="center_id" value={centerId} required onChange={e => setCenterId(e.target.value)} disabled={pending}>
          <option value="">Pilih pusat riset</option>
          {state.centers.map(row => {
            const takenByOther = row.head_profile_id && row.head_profile_id !== userId
            return <option key={row.id} value={row.id} disabled={takenByOther}>{row.name}{takenByOther ? ' — sudah dipimpin ' + (row.head_account_name || 'akun lain') : ''}</option>
          })}
        </select>
      </Field>
      {center && <>
        <div className="proposal-fields">
          <Field label="Nama lengkap beserta gelar" help="Tercetak di bawah ruang tanda tangan."><input name="head_name" required maxLength={150} defaultValue={center.head_name ?? state.auth.user.name ?? ''} placeholder="Dr. Nama Kepala, M.Sc." /></Field>
          <Field label="NIP"><input name="head_nip" required inputMode="numeric" pattern="[0-9 ]{8,40}" maxLength={40} defaultValue={center.head_nip ?? ''} /></Field>
          <Field label="Jabatan lengkap" help={'Kosongkan untuk memakai "Kepala ' + center.name + '".'}><input name="head_title" maxLength={200} defaultValue={center.head_title ?? ''} placeholder={'Kepala ' + center.name} /></Field>
          <Field label="Pangkat / golongan (opsional)" help="Tercetak di antara nama dan NIP."><input name="head_rank" maxLength={100} defaultValue={center.head_rank ?? ''} placeholder="Pembina Utama Muda (IV/c)" /></Field>
          <Field label="Kota tanda tangan" help="Contoh: Rumpin"><input name="signature_city" maxLength={80} defaultValue={center.signature_city ?? ''} /></Field>
          <Field label="No. HP (opsional)" help="Hanya terlihat oleh Anda dan pengelola, tidak tercetak."><input name="phone" type="tel" maxLength={40} defaultValue={state.auth.user.contactPhone ?? ''} /></Field>
          <Field label="Surel (opsional)" help="Hanya terlihat oleh Anda dan pengelola, tidak tercetak."><input name="contact_email" type="email" maxLength={150} defaultValue={state.auth.user.contactEmail ?? ''} /></Field>
        </div>
        <div className="form-actions"><button className="button primary" disabled={pending || saving}>{pending ? 'Menyimpan…' : 'Simpan Profil Kepala'}</button></div>
      </>}
    </form>
  </section>
}
