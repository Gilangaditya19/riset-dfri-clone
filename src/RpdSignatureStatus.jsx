import React, { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { CheckCircle2, FileSignature, Printer } from 'lucide-react'
import { canManageRpdSignatures, rupiah } from './demo.mjs'
import { rpdSignatures } from './rpd.mjs'
import { SIGNATURE_FILTERS, filterRpdSignatureRows, rpdSignatureRows, rpdSignatureSummary } from './rpd-signature-status.mjs'

const dateTime = value => value ? new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : ''
const shortDate = value => value ? new Date(value).toLocaleDateString('id-ID', { dateStyle: 'medium' }) : '—'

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

export default function RpdSignatureStatus({ state, write, saving }) {
  const canManage = canManageRpdSignatures(state.role)
  const [query, setQuery] = useState('')
  const [head, setHead] = useState('')
  const [leader, setLeader] = useState('')
  const [centerId, setCenterId] = useState('')
  const [pendingId, setPendingId] = useState(null)
  const rows = useMemo(() => rpdSignatureRows({
    rpdRequests: state.rpdRequests, signatureStatuses: state.rpdSignatureStatuses ?? [],
    researchers: state.researchers, proposals: state.proposals, centers: state.centers,
  }), [state.rpdRequests, state.rpdSignatureStatuses, state.researchers, state.proposals, state.centers])
  const filtered = filterRpdSignatureRows(rows, { head, leader, centerId, query })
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

  if (!state.rpdSignatureAvailable) return <div className="purchase-page">
    <header className="page-heading"><div><h1>Pengajuan RPD</h1></div></header>
    <p className="error" role="alert">Pengajuan RPD belum tersedia karena tabel database belum dibuat. Administrator perlu menerapkan migrasi supabase/migrations/202612230003_rpd_signature_status.sql pada project Supabase yang terhubung, lalu muat ulang halaman. Fitur lain tetap dapat digunakan.</p>
  </div>

  return <div className="purchase-page rpd-sign-page">
    <header className="page-heading">
      <div><h1>Pengajuan RPD</h1><p>RPD yang sudah disetujui beserta status tanda tangan Kepala Pusat Riset (Menyetujui) dan Ketua Tim Periset (Pengusul) pada blok TTD di bawah RPD.</p></div>
      <a className="button" href="/rpd" onClick={openRpdPage}><Printer size={16} aria-hidden="true" /> Cetak RPD di Data RPD</a>
    </header>
    <section className="dashboard-stats purchase-stats" aria-label="Ringkasan tanda tangan RPD">
      <div className="card stat-card"><span>RPD Disetujui</span><strong>{summary.total}</strong></div>
      <div className="card stat-card"><span>Sudah TTD Kepala Pusat</span><strong>{summary.headSigned}</strong><small>Belum: {summary.total - summary.headSigned}</small></div>
      <div className="card stat-card"><span>Sudah TTD Ketua Tim</span><strong>{summary.leaderSigned}</strong><small>Belum: {summary.total - summary.leaderSigned}</small></div>
      <div className="card stat-card"><span>TTD Lengkap</span><strong>{summary.complete}</strong><small>Siap diproses</small></div>
    </section>
    <section className="card rpd-sign-filters">
      <label className="field"><span>Cari RPD/periset/proposal/barang</span><input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label className="field"><span>TTD Kepala Pusat Riset</span><select value={head} onChange={event => setHead(event.target.value)}>
        {Object.entries(SIGNATURE_FILTERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label className="field"><span>TTD Ketua Tim Periset</span><select value={leader} onChange={event => setLeader(event.target.value)}>
        {Object.entries(SIGNATURE_FILTERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label className="field"><span>Pusat riset</span><select value={centerId} onChange={event => setCenterId(event.target.value)}>
        <option value="">Semua pusat riset</option>
        {centerOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
    </section>
    {filtered.length ? <div className="table-scroll"><table className="rpd-sign-table">
      <thead><tr><th>RPD</th><th>Periset &amp; Proposal</th><th>Barang</th><th>Menyetujui — Kepala Pusat Riset</th><th>Pengusul — Ketua Tim Periset</th><th>Status</th></tr></thead>
      <tbody>{filtered.map(row => {
        const signatures = rpdSignatures(row)
        const busy = pendingId === row.request.id
        return <tr key={row.request.id}>
          <td><strong>RPD #{row.request.id}</strong><small className="rpd-sign-meta">Disetujui {shortDate(row.request.reviewed_at)}</small></td>
          <td><strong>{row.researcher?.name ?? 'Periset #' + row.request.researcher_id}</strong>
            <small className="rpd-sign-meta">{row.proposal?.contract_number ? row.proposal.contract_number + ' · ' : ''}{row.proposal?.title ?? 'Proposal #' + row.request.proposal_id}</small>
            <small className="rpd-sign-meta">{row.center?.name ?? 'Belum ada pusat riset'}</small></td>
          <td>{row.itemCount} barang<small className="rpd-sign-meta">{rupiah(row.estimatedTotal)}</small></td>
          <td><SignatureToggle label={'TTD Kepala Pusat Riset RPD #' + row.request.id} signer={signatures.approver} signed={row.headSigned} signedAt={row.headSignedAt}
            disabled={!canManage || busy || saving} onChange={value => toggle(row, 'head_signed', value)} /></td>
          <td><SignatureToggle label={'TTD Ketua Tim Periset RPD #' + row.request.id} signer={signatures.proposer} signed={row.leaderSigned} signedAt={row.leaderSignedAt}
            disabled={!canManage || busy || saving} onChange={value => toggle(row, 'leader_signed', value)} /></td>
          <td><span className={'status ' + (row.complete ? 'approved' : 'pending')}>{row.complete ? <CheckCircle2 size={12} aria-hidden="true" /> : <FileSignature size={12} aria-hidden="true" />} {row.progress}</span></td>
        </tr>
      })}</tbody>
    </table></div>
      : <p className="card empty"><CheckCircle2 size={17} aria-hidden="true" /> {rows.length ? 'Tidak ada RPD yang cocok dengan filter.' : 'Belum ada RPD yang disetujui.'}</p>}
  </div>
}
