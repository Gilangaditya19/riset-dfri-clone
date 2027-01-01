import React, { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { CloudUpload, RefreshCw, RotateCcw, Save } from 'lucide-react'
import KwitansiFields from './KwitansiFields.jsx'
import { hasFullAccess } from './demo.mjs'
import { kwitansiSettingsValues } from './kwitansi-export.mjs'

// Pengaturan Kwitansi: data tetap kwitansi dan rekap pembelian, diisi sekali oleh pengelola.
export default function KwitansiSettings({ state, api, write, saving }) {
  const settings = state.kwitansiSettings
  const saved = kwitansiSettingsValues(settings?.value)
  return <>
    <header className="page-heading"><div><h1>Pengaturan Kwitansi</h1>
      <p>Data tetap untuk Kwitansi Pembelian dan Rekap Pembelian yang diunduh dari Rekap Pembelian: penanda tangan, kota, kode output, kode akun, dan format nomor bukti. Isian ini dapat diubah lagi sebelum mengunduh.</p></div></header>
    {!settings?.available
      ? <p className="card error" role="alert">Pengaturan Kwitansi belum tersedia. Administrator perlu menerapkan migrasi supabase/migrations/202612310001_purchase_payments.sql, lalu muat ulang halaman.</p>
      : <KwitansiSettingsForm key={settings.version} saved={saved} state={state} write={write} saving={saving} />}
    {api && hasFullAccess(state.role) && <DriveStorageCard state={state} api={api} write={write} />}
  </>
}

// Status Google Drive (penyimpanan invoice, tanda terima, dan kwitansi) serta pemindahan file lama dari Supabase.
function DriveStorageCard({ state, api, write }) {
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const [generation, setGeneration] = useState(0)
  const [migrating, setMigrating] = useState(null)
  useEffect(() => {
    let active = true
    api.driveStatus(state)
      .then(value => { if (active) { setStatus(value); setError('') } })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [api, state.role, generation]) // eslint-disable-line react-hooks/exhaustive-deps
  const reload = () => { setStatus(null); setGeneration(value => value + 1) }

  async function migrate() {
    if (migrating) return
    let after = 0, moved = 0, failed = 0, pending = status?.pending ?? 0
    setMigrating({ moved, failed, pending })
    try {
      for (;;) {
        const result = await api.migrateDriveDocuments(state, after)
        moved += result.moved
        failed += result.failed
        pending = result.pending
        after = result.last_id ?? after
        setMigrating({ moved, failed, pending })
        if (result.done) break
      }
      if (failed) toast.error(moved + ' dokumen dipindahkan, ' + failed + ' gagal. Coba lagi untuk dokumen yang tersisa.')
      else toast.success(moved + ' dokumen lama dipindahkan ke Google Drive.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setMigrating(null)
      // Muat ulang data agar dokumen yang sudah pindah tampil dengan tautan Drive.
      await write(() => {}).catch(() => {})
      reload()
    }
  }

  return <section className="card drive-storage-card" aria-labelledby="drive-storage-title">
    <div className="drive-storage-head">
      <div><h2 id="drive-storage-title">Google Drive</h2>
        <p>Invoice, tanda terima, serta Kwitansi &amp; Rekap Pembelian disimpan di Google Drive dengan susunan folder TA › Pusat Riset › Periset › RPD › Barang. Kwitansi yang diunduh pengelola otomatis tersimpan di folder Kwitansi &amp; Rekap milik RPD-nya.</p></div>
      <button type="button" className="button" disabled={!status || !!migrating} onClick={reload}><RefreshCw size={15} /> Periksa Lagi</button>
    </div>
    {error ? <p className="error" role="alert">{error}</p>
      : !status ? <p className="drive-storage-note">Memeriksa koneksi Google Drive…</p>
      : <DriveStatusDetail status={status} migrating={migrating} onMigrate={migrate} />}
  </section>
}

const gigabytes = bytes => (bytes / 1024 ** 3).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' GB'

function DriveStatusDetail({ status, migrating, onMigrate }) {
  if (!status.deployed) return <p className="purchase-cancel-note" role="note">Fungsi drive-storage belum terpasang di Supabase. Dokumen baru tetap disimpan di Supabase Storage sampai fungsi dipasang dan secret Google Drive diisi.</p>
  if (!status.configured) return <p className="purchase-cancel-note" role="note">Google Drive belum dihubungkan. Isi secret GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, dan GOOGLE_OAUTH_REFRESH_TOKEN (akun Gmail) atau GOOGLE_SERVICE_ACCOUNT_JSON dan GOOGLE_DRIVE_ROOT_ID (Shared Drive instansi) di Supabase. Sampai saat itu dokumen baru disimpan di Supabase Storage{status.pending ? ' (' + status.pending + ' dokumen menunggu dipindahkan)' : ''}.</p>
  return <>
    <dl className="drive-storage-facts">
      <div><dt>Status</dt><dd>{status.ok ? <span className="status approved">Terhubung</span> : <span className="status rejected">Gagal terhubung</span>}</dd></div>
      {status.root_name && <div><dt>{status.mode === 'service_account' ? 'Shared Drive' : 'Folder Drive'}</dt><dd>{status.root_name}</dd></div>}
      {status.service_account && <div><dt>Akun layanan</dt><dd className="drive-storage-account">{status.service_account}</dd></div>}
      {status.account && <div><dt>Akun Google</dt><dd className="drive-storage-account">{status.account}</dd></div>}
      {status.quota && <div><dt>Penyimpanan akun</dt><dd>{gigabytes(status.quota.usage)}{status.quota.limit ? ' dari ' + gigabytes(status.quota.limit) : ''}</dd></div>}
      <div><dt>Dokumen lama di Supabase</dt><dd>{migrating ? migrating.pending : status.pending ?? 0}</dd></div>
    </dl>
    {!status.ok && status.error && <p className="error" role="alert">{status.error}</p>}
    {status.ok && (status.pending > 0 || migrating) && <div className="form-actions">
      {migrating && <span className="drive-storage-note" role="status">{migrating.moved} dipindahkan{migrating.failed ? ', ' + migrating.failed + ' gagal' : ''}…</span>}
      <button type="button" className="button primary" disabled={!!migrating} onClick={onMigrate}><CloudUpload size={15} /> {migrating ? 'Memindahkan…' : 'Pindahkan File Lama ke Drive'}</button>
    </div>}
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
