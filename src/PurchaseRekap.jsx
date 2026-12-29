import React, { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { CheckCircle2, ExternalLink, FileText, PackageCheck, Plus, RefreshCcw, Trash2, Upload } from 'lucide-react'
import { canManagePurchases, isPic, managesResearcher, rupiah } from './demo.mjs'
import {
  PURCHASE_DOCUMENT_TYPES, PURCHASE_STATUSES, isCancelledPurchase, purchaseDocumentAccept,
  purchaseReferenceUrl, purchaseRows, purchaseSummary, rpdPurchaseGroups,
} from './purchase-rekap.mjs'
import { researcherCenterOptions, researcherOptionLabels, researchersInCenter } from './researcher-filter.mjs'

const dateTime = value => value ? new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '—'

function PurchaseImage({ api, path, name }) {
  const [result, setResult] = useState(null)
  useEffect(() => {
    let active = true
    if (path) api.getRpdImageUrl(path).then(url => {
      if (active) setResult({ path, url })
    }).catch(() => {
      if (active) setResult({ path, error: true })
    })
    return () => { active = false }
  }, [api, path])
  if (!path) return <small>Gambar barang tidak tersedia.</small>
  if (result?.path !== path) return <small>Memuat gambar barang…</small>
  if (result.error) return <small role="status">Gambar barang tidak dapat dimuat. Gambar mungkin telah dihapus atau akses belum tersedia.</small>
  return <a href={result.url} target="_blank" rel="noreferrer"><img className="purchase-item-image" src={result.url} alt={'Gambar ' + name} onError={event => { event.currentTarget.hidden = true; setResult({ path, error: true }) }} /></a>
}

function PurchaseDocumentLink({ api, document }) {
  const [result, setResult] = useState(null)
  useEffect(() => {
    let active = true
    api.getPurchaseDocumentUrl(document.storage_path).then(url => {
      if (active) setResult({ id: document.id, url })
    }).catch(err => {
      if (active) setResult({ id: document.id, error: err.message })
    })
    return () => { active = false }
  }, [api, document.id, document.storage_path])
  if (result?.id !== document.id) return <span>Memuat dokumen…</span>
  if (result.error) return <span className="error" role="alert">{result.error}</span>
  return <a className="text-link purchase-document-link" href={result.url} target="_blank" rel="noreferrer">
    <ExternalLink size={13} aria-hidden="true" /> {document.original_name}
  </a>
}

function DocumentGroup({ type, documents, api, canManage, canDelete, pendingUpload, onUpload, onDelete }) {
  const [file, setFile] = useState(null)
  const rows = documents.filter(document => document.document_type === type)
  async function upload(event) {
    event.preventDefault()
    if (!file || pendingUpload) return
    await onUpload(type, file)
    setFile(null)
    event.target.reset()
  }
  return <div className="purchase-documents">
    <strong><FileText size={14} aria-hidden="true" /> {PURCHASE_DOCUMENT_TYPES[type]}</strong>
    {rows.length ? <ul>{rows.map(document => <li key={document.id}>
      <PurchaseDocumentLink api={api} document={document} />
      {canDelete(document) && <button type="button" className="button danger-text purchase-document-delete" onClick={() => onDelete(document)} aria-label={'Hapus ' + document.original_name}>Hapus</button>}
    </li>)}</ul> : <small>Belum ada dokumen.</small>}
    {canManage && <form className="purchase-upload" onSubmit={upload}>
      <input type="file" accept={purchaseDocumentAccept} onChange={event => setFile(event.target.files?.[0] ?? null)} />
      <button className="button" type="submit" disabled={!file || pendingUpload}><Upload size={14} /> Unggah</button>
    </form>}
  </div>
}

function PurchaseCard({ row, state, documents, api, write, saving, canManage }) {
  const [pending, setPending] = useState(false)
  // PIC hanya dapat menghapus dokumen yang diunggahnya sendiri (purchase_documents_pic_delete).
  const canDelete = document => canManage && (!isPic(state.role) || document.created_by === state.auth.user.id)
  const item = row.item_snapshot
  const purchased = row.status === 'SUDAH_DIBELI'
  const cancelled = isCancelledPurchase(row.status)
  async function updateStatus(status) {
    if (pending || saving) return
    setPending(true)
    try {
      await write(client => client.updatePurchaseStatus(state, row.id, status))
      toast.success(status === 'SUDAH_DIBELI' ? 'Barang ditandai sudah dibeli.' : status === 'DIBATALKAN_PENJUAL' ? 'Barang ditandai dibatalkan penjual.' : status === 'DIBATALKAN' ? 'Barang dibatalkan oleh operator dan dikeluarkan dari ringkasan aktif.' : 'Barang dikembalikan ke daftar akan dibeli.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPending(false)
    }
  }
  async function upload(type, file) {
    setPending(true)
    try {
      await write(client => client.uploadPurchaseDocument(state, row.id, type, file))
      toast.success(PURCHASE_DOCUMENT_TYPES[type] + ' berhasil diunggah.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPending(false)
    }
  }
  async function remove(document) {
    if (!window.confirm('Hapus dokumen "' + document.original_name + '"?') || pending || saving) return
    setPending(true)
    try {
      await write(client => client.removePurchaseDocument(state, document.id))
      toast.success('Dokumen pembelian dihapus.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPending(false)
    }
  }
  return <section className="card purchase-card">
    <div className="purchase-card-heading">
      <div>
        <h2>{item.item_name}</h2>
        <p>{row.researcher?.name ?? 'Periset'} · {row.proposal?.title ?? 'Proposal'}</p>
        {row.requestChanged && <p className="purchase-warning">Ajuan RPD sumber telah berubah setelah snapshot ini dibuat. Periksa ulang sebelum pengadaan.</p>}
      </div>
      <span className={'status purchase-status ' + row.status.toLowerCase()}>{PURCHASE_STATUSES[row.status]}</span>
    </div>
    <div><PurchaseImage api={api} path={item.image_path} name={item.item_name} /></div>
    <dl className="purchase-item-data">
      <div><dt>Jumlah</dt><dd>{item.quantity} {item.unit}</dd></div>
      <div><dt>Merek/Tipe</dt><dd>{item.brand_type || '—'}</dd></div>
      <div><dt>Estimasi Harga</dt><dd>{rupiah(item.estimated_total)}</dd></div>
      <div><dt>Lokasi Penerimaan</dt><dd>{item.receiving_location || '—'}</dd></div>
      <div><dt>Spesifikasi</dt><dd>{item.technical_specification || '—'}</dd></div>
      <div><dt>Dibeli</dt><dd>{dateTime(row.purchased_at)}</dd></div>
    </dl>
    <div>{purchaseReferenceUrl(item.reference_url)
      ? <a className="button" href={purchaseReferenceUrl(item.reference_url)} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /> Buka Link Pembelian</a>
      : <small>Link pembelian tidak tersedia.</small>}</div>
    <div className="purchase-documents-grid">
      <DocumentGroup type="INVOICE" documents={documents} api={api} canManage={canManage} canDelete={canDelete} pendingUpload={pending || saving} onUpload={upload} onDelete={remove} />
      <DocumentGroup type="TANDA_TERIMA" documents={documents} api={api} canManage={canManage} canDelete={canDelete} pendingUpload={pending || saving} onUpload={upload} onDelete={remove} />
    </div>
    {canManage && <div className="form-actions">
      {!cancelled && <>
        <button type="button" className="button danger-text" disabled={pending || saving} onClick={() => {
          if (window.confirm('Hapus / batalkan pembelian "' + item.item_name + '" oleh operator? Barang dikeluarkan dari ringkasan aktif, tetapi dokumen tetap tersimpan dan barang dapat dipulihkan.')) void updateStatus('DIBATALKAN')
        }}><Trash2 size={15} /> Hapus / Batalkan Barang</button>
        <button type="button" className="button" disabled={pending || saving} onClick={() => {
          if (window.confirm('Tandai pembelian "' + item.item_name + '" dibatalkan oleh penjual? Barang dikeluarkan dari ringkasan aktif, tetapi dokumen tetap tersimpan dan barang dapat dipulihkan.')) void updateStatus('DIBATALKAN_PENJUAL')
        }}>Dibatalkan Penjual</button>
      </>}
      <button type="button" className={purchased || cancelled ? 'button' : 'button primary'} disabled={pending || saving} onClick={() => updateStatus(purchased || cancelled ? 'BELUM_DIBELI' : 'SUDAH_DIBELI')}>
        <PackageCheck size={15} /> {cancelled ? 'Pulihkan Barang' : purchased ? 'Kembalikan ke Akan Dibeli' : 'Tandai Sudah Dibeli'}
      </button>
    </div>}
  </section>
}

export default function PurchaseRekap({ state, api, write, saving }) {
  const canManage = canManagePurchases(state.role)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [centerId, setCenterId] = useState('')
  const [researcherId, setResearcherId] = useState('')
  const [requestId, setRequestId] = useState('')
  const [syncing, setSyncing] = useState(false)
  // PIC membaca semua periset untuk dashboard, tetapi rekap pembeliannya hanya untuk periset pusat risetnya.
  const researchers = isPic(state.role) ? state.researchers.filter(row => managesResearcher(state, row)) : state.researchers
  const centerOptions = researcherCenterOptions(researchers, state.centers ?? [])
  const centerResearchers = researchersInCenter(researchers, centerId)
  const researcherLabels = researcherOptionLabels(state.researchers, state.centers ?? [])
  const selectedResearcher = state.researchers.find(row => String(row.id) === researcherId)
  const groups = useMemo(() => researcherId ? rpdPurchaseGroups(state.rpdRequests, state.purchaseItems, researcherId) : [],
    [state.rpdRequests, state.purchaseItems, researcherId])
  const selectedGroup = groups.find(group => String(group.request.id) === requestId)
  const rows = useMemo(() => purchaseRows(state.purchaseItems, state.rpdRequests, state.researchers, state.proposals)
    .filter(row => selectedGroup && row.rpd_request_id === selectedGroup.request.id), [state.purchaseItems, state.rpdRequests, state.researchers, state.proposals, selectedGroup])
  const missing = selectedGroup?.missing ?? 0
  const summary = purchaseSummary(rows)
  const filtered = rows.filter(row => {
    if (statusFilter ? row.status !== statusFilter : isCancelledPurchase(row.status)) return false
    if (!query.trim()) return true
    const searchable = [row.item_snapshot.item_name, row.item_snapshot.brand_type, row.item_snapshot.technical_specification,
      row.item_snapshot.justification, row.researcher?.name, row.proposal?.title, row.proposal?.contract_number].filter(Boolean).join(' ')
    return searchable.toLocaleLowerCase('id-ID').includes(query.trim().toLocaleLowerCase('id-ID'))
  })
  const documentsFor = purchaseId => state.purchaseDocuments.filter(document => document.purchase_item_id === purchaseId)

  async function syncApproved() {
    if (syncing || saving || !canManage || !selectedGroup) return
    setSyncing(true)
    try {
      const total = await write(client => client.syncPurchaseItemsFromRpdRequest(state, selectedGroup.request.id))
      toast.success(total ? total + ' barang dari RPD #' + selectedGroup.request.id + ' masuk ke rekap pembelian.' : 'Semua barang RPD #' + selectedGroup.request.id + ' sudah ada di rekap.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setSyncing(false)
    }
  }

  if (!state.purchaseAvailable) return <div className="purchase-page">
    <header className="page-heading"><div><h1>Rekap Pembelian</h1></div></header>
    <p className="error" role="alert">Rekap Pembelian belum tersedia karena tabel database belum dibuat. Administrator perlu menerapkan migrasi supabase/migrations/202612220001_purchase_rekap.sql pada project Supabase yang terhubung, lalu muat ulang halaman. Fitur lain tetap dapat digunakan.</p>
  </div>

  return <div className="purchase-page">
    <header className="page-heading">
      <div><h1>Rekap Pembelian</h1><p>Daftar barang dari RPD yang disetujui, status pembelian, invoice, dan tanda terima barang.</p></div>
      {canManage && <button type="button" className="button primary" onClick={syncApproved} disabled={syncing || saving || !selectedGroup || !missing}>
        {syncing ? <RefreshCcw size={16} /> : <Plus size={16} />} {selectedGroup ? 'Ambil Barang RPD #' + selectedGroup.request.id : 'Ambil Barang RPD'} {missing ? `(${missing})` : ''}
      </button>}
    </header>
    <section className="card purchase-filters purchase-pickers">
      <label className="field"><span>Pusat riset</span><select value={centerId} disabled={syncing || saving} onChange={event => {
        const next = event.target.value
        setCenterId(next)
        if (selectedResearcher && !researchersInCenter([selectedResearcher], next).length) { setResearcherId(''); setRequestId('') }
      }}>
        <option value="">Semua pusat riset ({researchers.length} periset)</option>
        {centerOptions.map(option => <option key={option.key} value={option.key}>{option.name} ({option.count} periset)</option>)}
      </select></label>
      <label className="field"><span>Pilih periset</span><select value={researcherId} disabled={syncing || saving} onChange={event => { setResearcherId(event.target.value); setRequestId('') }}>
        <option value="">{centerResearchers.length ? 'Pilih periset untuk melihat rekap pembelian' : 'Tidak ada periset di pusat riset ini'}</option>
        {[...centerResearchers].sort((a, b) => a.name.localeCompare(b.name, 'id')).map(researcher =>
          <option key={researcher.id} value={researcher.id}>{researcherLabels.get(researcher.id)}</option>)}
      </select></label>
    </section>
    {selectedResearcher && <section className="card purchase-groups" aria-labelledby="purchase-groups-heading">
      <div><h2 id="purchase-groups-heading">Pilih Kelompok RPD</h2><p>Belanja disiapkan per ajuan RPD. Barang dari ajuan lain tidak ikut digabung.</p></div>
      {groups.length ? <div className="purchase-group-list" role="group" aria-label="Kelompok RPD">
        {groups.map(group => {
          const active = group === selectedGroup
          const date = group.request.submitted_at ?? group.request.updated_at
          return <button key={group.request.id} type="button" className={'purchase-group' + (active ? ' selected' : '')} aria-pressed={active} disabled={syncing || saving} onClick={() => setRequestId(active ? '' : String(group.request.id))}>
            <span className="purchase-group-title"><strong>RPD #{group.request.id}</strong>{date && <small>{new Date(date).toLocaleDateString('id-ID', { dateStyle: 'medium' })}</small>}</span>
            <span>{group.itemCount} barang · {rupiah(group.estimatedTotal)}</span>
            <small>{group.preview || '—'}</small>
            <span className={'status purchase-status ' + (group.missing ? 'belum_dibeli' : 'sudah_dibeli')}>
              {group.request.status !== 'APPROVED' ? 'RPD sudah tidak disetujui' : group.missing ? group.missing + ' barang belum masuk rekap' : group.purchasedCount + '/' + group.purchaseCount + ' sudah dibeli'}
            </span>
          </button>
        })}
      </div> : <p className="empty">Belum ada ajuan RPD yang disetujui untuk {selectedResearcher.name}.</p>}
    </section>}
    {selectedGroup && <>
    <section className="dashboard-stats purchase-stats" aria-label={'Ringkasan pembelian RPD #' + selectedGroup.request.id}>
      <div className="card stat-card"><span>Total Barang</span><strong>{summary.count}</strong></div>
      <div className="card stat-card"><span>Akan Dibeli</span><strong>{summary.pendingCount}</strong><small>{rupiah(summary.pendingTotal)}</small></div>
      <div className="card stat-card"><span>Sudah Dibeli</span><strong>{summary.purchasedCount}</strong><small>{rupiah(summary.purchasedTotal)}</small></div>
      <div className="card stat-card"><span>Total Estimasi</span><strong>{rupiah(summary.total)}</strong></div>
    </section>
    <section className="card purchase-filters">
      <label className="field"><span>Cari barang/periset/proposal</span><input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label className="field"><span>Status</span><select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
        <option value="">Barang aktif</option>
        {Object.entries(PURCHASE_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
    </section>
    {canManage && missing > 0 && <p className="card empty">Ada {missing} barang dari RPD #{selectedGroup.request.id} yang belum masuk rekap. Tekan tombol Ambil Barang RPD #{selectedGroup.request.id} untuk menyalinnya.</p>}
    <section className="purchase-list">
      {filtered.length ? filtered.map(row => <PurchaseCard key={row.id} row={row} state={state} documents={documentsFor(row.id)} api={api} write={write} saving={saving} canManage={canManage} />)
        : <p className="card empty"><CheckCircle2 size={17} aria-hidden="true" /> {rows.length ? 'Tidak ada barang yang cocok dengan filter.' : 'Belum ada barang pembelian untuk RPD ini.'}</p>}
    </section>
    </>}
    {!selectedResearcher && <p className="card empty">Pilih pusat riset (opsional) lalu periset untuk melihat barang dan rekap pembeliannya.</p>}
    {selectedResearcher && groups.length > 0 && !selectedGroup && <p className="card empty">Pilih salah satu kelompok RPD di atas untuk menyiapkan belanja.</p>}
  </div>
}
