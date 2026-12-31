import React, { useState } from 'react'
import toast from 'react-hot-toast'
import { RotateCcw, Save } from 'lucide-react'
import KwitansiFields from './KwitansiFields.jsx'
import { kwitansiSettingsValues } from './kwitansi-export.mjs'

// Pengaturan Kwitansi: data tetap kwitansi dan rekap pembelian, diisi sekali oleh pengelola.
export default function KwitansiSettings({ state, write, saving }) {
  const settings = state.kwitansiSettings
  const saved = kwitansiSettingsValues(settings?.value)
  return <>
    <header className="page-heading"><div><h1>Pengaturan Kwitansi</h1>
      <p>Data tetap untuk Kwitansi Pembelian dan Rekap Pembelian yang diunduh dari Rekap Pembelian: penanda tangan, kota, kode output, kode akun, dan format nomor bukti. Isian ini dapat diubah lagi sebelum mengunduh.</p></div></header>
    {!settings?.available
      ? <p className="card error" role="alert">Pengaturan Kwitansi belum tersedia. Administrator perlu menerapkan migrasi supabase/migrations/202612310001_purchase_payments.sql, lalu muat ulang halaman.</p>
      : <KwitansiSettingsForm key={settings.version} saved={saved} state={state} write={write} saving={saving} />}
  </>
}

function KwitansiSettingsForm({ saved, state, write, saving }) {
  const [values, setValues] = useState(saved)
  const [pending, setPending] = useState(false)
  const changed = JSON.stringify(values) !== JSON.stringify(saved)
  async function submit(event) {
    event.preventDefault()
    if (pending || saving) return
    setPending(true)
    try {
      await write(client => client.saveKwitansiSettings(state, values))
      toast.success('Pengaturan Kwitansi disimpan.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPending(false)
    }
  }
  return <form className="card kwitansi-settings" onSubmit={submit}>
    {!state.kwitansiSettings.version && <p className="purchase-cancel-note" role="note">Pengaturan belum pernah disimpan. Isian di bawah adalah nilai bawaan; lengkapi nama dan NIP penanda tangan lalu simpan.</p>}
    <KwitansiFields values={values} onChange={setValues} disabled={pending || saving} />
    <div className="form-actions">
      <button type="button" className="button" disabled={!changed || pending || saving} onClick={() => setValues(saved)}><RotateCcw size={15} /> Batalkan Perubahan</button>
      <button type="submit" className="button primary" disabled={(!changed && state.kwitansiSettings.version > 0) || pending || saving}><Save size={15} /> Simpan Pengaturan</button>
    </div>
  </form>
}
