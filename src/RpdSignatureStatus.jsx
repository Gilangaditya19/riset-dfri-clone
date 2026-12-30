import React, { useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, CheckCircle2, ExternalLink, FileSignature, Printer, Trash2, Upload } from 'lucide-react'
import { canManageRpdSignatures, canUploadRpdSignedDocuments, hasFullAccess, rupiah } from './demo.mjs'
import { rpdSignatures } from './rpd.mjs'
import { purchaseDocumentAccept } from './purchase-rekap.mjs'
import { formatTimelineTime } from './request-timeline.mjs'
import { DOCUMENT_FILTERS, SIGNATURE_FILTERS, filterRpdSignatureRows, rpdSignatureRows, rpdSignatureSummary } from './rpd-signature-status.mjs'

const dateTime = value => value ? new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : ''

function openRpdPage(event) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  history.pushState({}, '', '/rpd')
  dispatchEvent(new PopStateEvent('popstate'))
}

function SignatureToggle({ label, signer, signed, signedAt, disabled, onChange }) {
  return <div className={'rpd-sign-cell' + (signed ? ' signed' : '')}>
    <span className="rpd-sign-signer">
      <strong>{signer.name || <em>Nama belum diisi</em>}</strong>
      <small>{signer.nip ? 'NIP. ' + signer.nip : 'NIP belum diisi'}</small>
    </span>
    <label className="rpd-sign-toggle">
      <input type="checkbox" checked={signed} disabled={disabled} onChange={event => onChange(event.target.checked)} aria-label={label} />
      <span>{signed ? 'Sudah TTD' : 'Belum TTD'}</span>
    </label>
    {signed && signedAt && <small className="rpd-sign-time">Dicatat {dateTime(signedAt)}</small>}
  </div>
}

function SignedDocuments({ row, api, available, canUpload, busy, currentUserId, isAdmin, onUpload, onRemove }) {
  const input = useRef(null)
  async function open(document) {
    const tab = window.open('', '_blank')
    try {
      const url = await api.getRpdSignedDocumentUrl(document.storage_path)
      if (!tab) throw new Error('Browser memblokir tab baru. Izinkan pop-up untuk situs ini lalu coba lagi.')
      tab.opener = null
      tab.location.href = url
    } catch (err) {
      tab?.close()
      toast.error(err.message)
    }
  }
  if (!available) return <small className="rpd-sign-meta">Belum tersedia</small>
  return <div className="rpd-sign-docs">
    {row.documents.length ? <ul>{row.documents.map(document => <li key={document.id}>
      <button type="button" className="text-link rpd-sign-doc-link" onClick={() => open(document)} title={'Buka ' + document.original_name}>
        <ExternalLink size={13} aria-hidden="true" /> <span>{document.original_name}</span>
      </button>
      <small className="rpd-sign-meta">Diunggah {dateTime(document.created_at)}</small>
      {document.outdated && <small className="rpd-sign-outdated"><AlertTriangle size={12} aria-hidden="true" /> Sebelum persetujuan terakhir</small>}
      {canUpload && (isAdmin || document.created_by === currentUserId) && <button type="button" className="button danger-text rpd-sign-doc-delete" disabled={busy}
        onClick={() => onRemove(row, document)} aria-label={'Hapus ' + document.original_name}><Trash2 size={13} aria-hidden="true" /></button>}
    </li>)}</ul> : <small className="rpd-sign-meta">Belum ada dokumen.</small>}
    {canUpload && <>
      <input ref={input} type="file" hidden accept={purchaseDocumentAccept} onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) onUpload(row, file)
      }} />
      <button type="button" className="button rpd-sign-upload" disabled={busy} onClick={() => input.current?.click()}>
        <Upload size={14} aria-hidden="true" /> {busy ? 'Memproses…' : row.documents.length ? 'Unggah Lagi' : 'Unggah Dokumen TTD'}
      </button>
    </>}
  </div>
}

export default function RpdSignatureStatus({ state, api, write, saving }) {
  const canManage = canManageRpdSignatures(state.role)
  const canUpload = canUploadRpdSignedDocuments(state.role)
  const isResearcher = state.role === 'researcher'
  const userId = state.auth?.user?.id
  const [query, setQuery] = useState('')
  const [head, setHead] = useState('')
  const [leader, setLeader] = useState('')
  const [documentFilter, setDocumentFilter] = useState('')
  const [centerId, setCenterId] = useState('')
  const [pendingId, setPendingId] = useState(null)
  // Periset hanya melihat RPD periset yang ditautkan ke akunnya.
  const rpdRequests = useMemo(() => isResearcher
    ? state.rpdRequests.filter(request => state.researchers.some(row => row.id === request.researcher_id && row.profile_id === userId))
    : state.rpdRequests, [isResearcher, state.rpdRequests, state.researchers, userId])
  const rows = useMemo(() => rpdSignatureRows({
    rpdRequests, signatureStatuses: state.rpdSignatureStatuses ?? [], signedDocuments: state.rpdSignedDocuments ?? [],
    researchers: state.researchers, proposals: state.proposals, centers: state.centers,
  }), [rpdRequests, state.rpdSignatureStatuses, state.rpdSignedDocuments, state.researchers, state.proposals, state.centers])
  const documentsAvailable = Boolean(state.rpdSignedDocumentsAvailable)
  const filtered = filterRpdSignatureRows(rows, { head, leader, document: documentsAvailable ? documentFilter : '', centerId, query })
  const summary = rpdSignatureSummary(rows)
  const centerOptions = useMemo(() => {
    const options = new Map()
    for (const row of rows) options.set(String(row.center?.id ?? 'unknown'), row.center?.name ?? 'Belum ada pusat riset')
    return [...options].sort((a, b) => a[1].localeCompare(b[1], 'id'))
  }, [rows])

  async function toggle(row, field, value) {
    if (pendingId || saving || !canManage) return
    const who = field === 'head_signed' ? 'Kepala Pusat Riset' : 'Ketua Tim Periset'
    if (!value && !window.confirm('Batalkan catatan TTD ' + who + ' untuk RPD #' + row.request.id + '?')) return
    setPendingId(row.request.id)
    try {
      await write(client => client.updateRpdSignatureStatus(state, row.request.id, { [field]: value }))
      toast.success((value ? 'TTD ' + who + ' dicatat' : 'Catatan TTD ' + who + ' dibatalkan') + ' untuk RPD #' + row.request.id + '.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPendingId(null)
    }
  }

  async function uploadDocument(row, file) {
    if (pendingId || saving || !canUpload) return
    setPendingId(row.request.id)
    try {
      await write(client => client.uploadRpdSignedDocument(state, row.request.id, file))
      toast.success('Dokumen bertanda tangan RPD #' + row.request.id + ' diunggah.' + (row.complete ? '' : canManage ? ' Centang TTD yang sudah ada pada dokumen tersebut.' : ' Operator akan memeriksa dan mencatat TTD-nya.'))
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPendingId(null)
    }
  }

  async function removeDocument(row, document) {
    if (pendingId || saving || !canUpload) return
    if (!window.confirm('Hapus dokumen "' + document.original_name + '" dari RPD #' + row.request.id + '?')) return
    setPendingId(row.request.id)
    try {
      await write(client => client.removeRpdSignedDocument(state, document.id))
      toast.success('Dokumen bertanda tangan dihapus.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPendingId(null)
    }
  }

  if (!state.rpdSignatureAvailable) return <div className="purchase-page">
    <header className="page-heading"><div><h1>Pengajuan RPD</h1></div></header>
    <p className="error" role="alert">Pengajuan RPD belum tersedia karena tabel database belum dibuat. Administrator perlu menerapkan migrasi supabase/migrations/202612230003_rpd_signature_status.sql pada project Supabase yang terhubung, lalu muat ulang halaman. Fitur lain tetap dapat digunakan.</p>
  </div>

  return <div className="purchase-page rpd-sign-page">
    <header className="page-heading">
      <div><h1>Pengajuan RPD</h1><p>{isResearcher
        ? 'RPD Anda yang sudah disetujui. Cetak RPD di Data RPD, mintakan tanda tangan Kepala Pusat Riset, lalu unggah dokumen bertanda tangan dengan Unggah Dokumen TTD. Centang TTD dicatat operator setelah dokumen diperiksa.'
        : 'RPD yang sudah disetujui beserta status tanda tangan Kepala Pusat Riset (Menyetujui) dan Ketua Tim Periset (Pengusul) pada blok TTD di bawah RPD.'}</p></div>
      <a className="button" href="/rpd" onClick={openRpdPage}><Printer size={16} aria-hidden="true" /> Cetak RPD di Data RPD</a>
    </header>
    <section className="dashboard-stats purchase-stats" aria-label="Ringkasan tanda tangan RPD">
      <div className="card stat-card"><span>RPD Disetujui</span><strong>{summary.total}</strong></div>
      <div className="card stat-card"><span>Sudah TTD Kepala Pusat</span><strong>{summary.headSigned}</strong><small>Belum: {summary.total - summary.headSigned}</small></div>
      <div className="card stat-card"><span>Sudah TTD Ketua Tim</span><strong>{summary.leaderSigned}</strong><small>Belum: {summary.total - summary.leaderSigned}</small></div>
      <div className="card stat-card"><span>TTD Lengkap</span><strong>{summary.complete}</strong><small>Siap diproses</small></div>
      {documentsAvailable && <div className="card stat-card"><span>Dokumen TTD Diunggah</span><strong>{summary.withDocument}</strong><small>Belum: {summary.total - summary.withDocument}</small></div>}
    </section>
    {!documentsAvailable && <p className="error" role="status">Unggah dokumen RPD bertanda tangan belum tersedia karena tabel database belum dibuat. Administrator perlu menerapkan migrasi supabase/migrations/202612230006_rpd_signed_documents.sql, lalu muat ulang halaman.</p>}
    <section className="card rpd-sign-filters">
      <label className="field"><span>Cari RPD/periset/proposal/barang</span><input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label className="field"><span>TTD Kepala Pusat Riset</span><select value={head} onChange={event => setHead(event.target.value)}>
        {Object.entries(SIGNATURE_FILTERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label className="field"><span>TTD Ketua Tim Periset</span><select value={leader} onChange={event => setLeader(event.target.value)}>
        {Object.entries(SIGNATURE_FILTERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      {documentsAvailable && <label className="field"><span>Dokumen TTD</span><select value={documentFilter} onChange={event => setDocumentFilter(event.target.value)}>
        {Object.entries(DOCUMENT_FILTERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>}
      {!isResearcher && <label className="field"><span>Pusat riset</span><select value={centerId} onChange={event => setCenterId(event.target.value)}>
        <option value="">Semua pusat riset</option>
        {centerOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>}
    </section>
    {filtered.length ? <div className="table-scroll"><table className="rpd-sign-table">
      <thead><tr><th>RPD</th><th>Periset &amp; Proposal</th><th>Barang</th><th>Menyetujui — Kepala Pusat Riset</th><th>Pengusul — Ketua Tim Periset</th><th>Dokumen TTD</th><th>Status</th></tr></thead>
      <tbody>{filtered.map(row => {
        const signatures = rpdSignatures(row)
        const busy = pendingId === row.request.id
        return <tr key={row.request.id}>
          <td><strong>RPD #{row.request.id}</strong><small className="rpd-sign-meta">Diajukan {formatTimelineTime(row.request.submitted_at) ?? '—'}</small>
            <small className="rpd-sign-meta">Disetujui {formatTimelineTime(row.request.reviewed_at) ?? '—'}{row.request.reviewer_name ? ' oleh ' + row.request.reviewer_name : ''}</small></td>
          <td><strong>{row.researcher?.name ?? 'Periset #' + row.request.researcher_id}</strong>
            <small className="rpd-sign-meta">{row.proposal?.contract_number ? row.proposal.contract_number + ' · ' : ''}{row.proposal?.title ?? 'Proposal #' + row.request.proposal_id}</small>
            <small className="rpd-sign-meta">{row.center?.name ?? 'Belum ada pusat riset'}</small></td>
          <td>{row.itemCount} barang<small className="rpd-sign-meta">{rupiah(row.estimatedTotal)}</small></td>
          <td><SignatureToggle label={'TTD Kepala Pusat Riset RPD #' + row.request.id} signer={signatures.approver} signed={row.headSigned} signedAt={row.headSignedAt}
            disabled={!canManage || busy || saving} onChange={value => toggle(row, 'head_signed', value)} /></td>
          <td><SignatureToggle label={'TTD Ketua Tim Periset RPD #' + row.request.id} signer={signatures.proposer} signed={row.leaderSigned} signedAt={row.leaderSignedAt}
            disabled={!canManage || busy || saving} onChange={value => toggle(row, 'leader_signed', value)} /></td>
          <td><SignedDocuments row={row} api={api} available={documentsAvailable} canUpload={canUpload} busy={busy || saving}
            currentUserId={userId} isAdmin={hasFullAccess(state.role)} onUpload={uploadDocument} onRemove={removeDocument} /></td>
          <td><span className={'status ' + (row.complete ? 'approved' : 'pending')}>{row.complete ? <CheckCircle2 size={12} aria-hidden="true" /> : <FileSignature size={12} aria-hidden="true" />} {row.progress}</span></td>
        </tr>
      })}</tbody>
    </table></div>
      : <p className="card empty"><CheckCircle2 size={17} aria-hidden="true" /> {rows.length ? 'Tidak ada RPD yang cocok dengan filter.' : 'Belum ada RPD yang disetujui.'}</p>}
  </div>
}
