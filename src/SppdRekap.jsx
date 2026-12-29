import React, { useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { CalendarDays, CheckCircle2, ExternalLink, FileText, MapPin, Plane, RotateCcw, Save, Send, Upload, Users, Wallet } from 'lucide-react'
import { canManageSppdRekap, canReviewTransaction, canReviewTransactions, hasFullAccess, rupiah } from './demo.mjs'
import { researcherBudget } from './dfri-data.mjs'
import { researcherOptionLabels } from './researcher-filter.mjs'
import RupiahInput from './RupiahInput.jsx'
import { purchaseDocumentAccept } from './purchase-rekap.mjs'
import { SPPD_TRANSPORT_TYPES, sppdCosts, sppdDuration } from './sppd.mjs'
import { formatTimelineTime } from './request-timeline.mjs'
import {
  SPPD_COST_FIELDS, SPPD_DOCUMENT_TYPES, SPPD_REALIZATION_FILTERS, SPPD_REALIZATION_STATUSES, estimateAsRealization,
  filterSppdRekapGroups, isRealizationLocked, jakartaToday, realizationForm, realizationTotal, sppdRekapGroups, sppdRekapSummary, submitBlockers, tripStarted,
} from './sppd-rekap.mjs'

const dateLabel = value => value ? new Date(value + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
const statusClass = status => 'status sppd-rekap-status ' + status.toLowerCase()
const signedDifference = value => (value > 0 ? '+' : value < 0 ? '−' : '') + rupiah(Math.abs(value))

function Field({ label, children, wide }) {
  return <label className={'field' + (wide ? ' sppd-wide' : '')}><span>{label}</span>{children}</label>
}

function DocumentGroup({ type, documents, api, canManage, busy, currentUserId, isAdmin, onUpload, onRemove }) {
  const input = useRef(null)
  const { label, required } = SPPD_DOCUMENT_TYPES[type]
  const rows = documents.filter(document => document.document_type === type)
  async function open(document) {
    const tab = window.open('', '_blank')
    try {
      const url = await api.getSppdDocumentUrl(document.storage_path)
      if (!tab) throw new Error('Browser memblokir tab baru. Izinkan pop-up untuk situs ini lalu coba lagi.')
      tab.opener = null
      tab.location.href = url
    } catch (err) {
      tab?.close()
      toast.error(err.message)
    }
  }
  return <div className={'purchase-documents sppd-rekap-doc' + (required && !rows.length ? ' missing' : '')}>
    <strong><FileText size={14} aria-hidden="true" /> {label}{required && <span className="sppd-rekap-required">wajib</span>}</strong>
    {rows.length ? <ul>{rows.map(document => <li key={document.id}>
      <button type="button" className="text-link purchase-document-link" onClick={() => open(document)} title={'Buka ' + document.original_name}>
        <ExternalLink size={13} aria-hidden="true" /> {document.original_name}
      </button>
      {canManage && (document.created_by === currentUserId || isAdmin) &&
        <button type="button" className="button danger-text purchase-document-delete" disabled={busy} onClick={() => onRemove(document)} aria-label={'Hapus ' + document.original_name}>Hapus</button>}
    </li>)}</ul> : <small>Belum ada dokumen.</small>}
    {canManage && <>
      <input ref={input} type="file" hidden accept={purchaseDocumentAccept} onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) void onUpload(type, file)
      }} />
      <button type="button" className="button sppd-rekap-upload" disabled={busy} onClick={() => input.current?.click()}><Upload size={14} /> Unggah {label.split(' / ')[0]}</button>
    </>}
  </div>
}

function RealizationPanel({ request, realization, documents, researcher, proposal, state, api, write, saving, today }) {
  const userId = state.auth.user.id
  const isAdmin = hasFullAccess(state.role)
  const locked = isRealizationLocked(realization)
  const canManage = canManageSppdRekap(state.role) && request.status === 'APPROVED'
  const editable = canManage && !locked
  const [form, setForm] = useState(() => realizationForm(realization, request, proposal, today))
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(false)
  const busy = pending || saving
  const costs = sppdCosts(request)
  const estimates = { daily_allowance: costs.daily, transport_cost: costs.transport, lodging_cost: costs.lodging, other_cost: 0 }
  const shown = editable ? form : realizationForm(realization, request, proposal, today)
  const total = realizationTotal(shown)
  const blockers = submitBlockers({ request, values: form, documents, today })
  const budget = researcher ? researcherBudget(researcher, state.transactions) : null
  const transaction = realization?.transaction_id ? state.transactions.find(row => row.id === realization.transaction_id) : null
  const budgetItem = proposal?.budget_items?.find(item => String(item.id) === String(shown.budget_item_id))
  const transport = SPPD_TRANSPORT_TYPES[request.transport_type]
  const set = key => value => setForm(current => ({ ...current, [key]: value }))

  async function run(action, message) {
    if (busy) return false
    setPending(true)
    try {
      await write(action)
      toast.success(message)
      return true
    } catch (err) {
      toast.error(err.message)
      return false
    } finally {
      setPending(false)
    }
  }
  const save = submit => {
    if (submit && !window.confirm('Ajukan realisasi SPPD #' + request.id + ' sebesar ' + rupiah(total) + '?\n\nSistem membuat transaksi Kredit untuk ' + (researcher?.name ?? 'periset')
      + ' yang menunggu verifikasi Ketua Divisi / Tim Keuangan. Setelah disetujui, nominal ini tercatat sebagai realisasi dan mengurangi sisa pagu periset.')) return
    void run(client => client.saveSppdRealization(state, request.id, form, submit),
      submit ? 'Realisasi SPPD diajukan dan menunggu verifikasi.' : 'Draf realisasi SPPD disimpan.')
  }
  const upload = (type, file) => run(client => client.uploadSppdDocument(state, request.id, type, file), SPPD_DOCUMENT_TYPES[type].label + ' berhasil diunggah.')
  const remove = document => {
    if (window.confirm('Hapus dokumen "' + document.original_name + '"?')) void run(client => client.removeSppdDocument(state, document.id), 'Dokumen SPPD dihapus.')
  }
  const withdraw = () => {
    if (window.confirm('Tarik kembali realisasi SPPD #' + request.id + '? Transaksi yang menunggu verifikasi akan dihapus dan realisasi kembali menjadi draf.'))
      void run(client => client.withdrawSppdRealization(state, request.id), 'Realisasi ditarik kembali menjadi draf.')
  }
  const review = async status => {
    if (status === 'REJECTED' && !note.trim()) return toast.error('Isi catatan penolakan.')
    if (status === 'APPROVED' && !window.confirm('Setujui realisasi SPPD #' + request.id + ' sebesar ' + rupiah(realization.total) + '? Nominal ini akan tercatat sebagai realisasi dan mengurangi sisa pagu ' + (researcher?.name ?? 'periset') + '.')) return
    if (await run(client => client.reviewTransaction(state, transaction.id, status, note), status === 'APPROVED' ? 'Realisasi SPPD disetujui dan tercatat sebagai realisasi.' : 'Realisasi SPPD ditolak.')) setNote('')
  }

  return <section className="card sppd-rekap-panel" aria-labelledby={'sppd-rekap-' + request.id}>
    <div className="purchase-card-heading">
      <div>
        <h2 id={'sppd-rekap-' + request.id}>SPPD #{request.id} · {request.destination}</h2>
        <p>{researcher?.name ?? 'Periset'} · {proposal?.contract_number ? proposal.contract_number + ' · ' : ''}{proposal?.title ?? 'Proposal'}</p>
      </div>
      <span className={statusClass(realization?.status ?? 'NONE')}>{SPPD_REALIZATION_STATUSES[realization?.status ?? 'NONE']}</span>
    </div>

    <dl className="rpd-header-data">
      <div><dt><CalendarDays size={13} aria-hidden="true" /> Berangkat — Pulang</dt><dd>{dateLabel(request.departure_date)} — {dateLabel(request.return_date)}<small className="sppd-muted">{sppdDuration(request.departure_date, request.return_date).days} hari</small></dd></div>
      <div><dt><Plane size={13} aria-hidden="true" /> Transportasi</dt><dd>{transport?.label ?? request.transport_type}: {request.transport_detail}</dd></div>
      <div><dt><MapPin size={13} aria-hidden="true" /> Penginapan</dt><dd>{request.lodging || '—'}</dd></div>
      <div><dt><Users size={13} aria-hidden="true" /> Yang berangkat</dt><dd>{request.travelers.map(row => row.name).join(', ')}</dd></div>
    </dl>

    {realization && realization.status !== 'DRAFT' && <ul className="request-timeline">
      {realization.submitted_at && <li><Send size={14} aria-hidden="true" /> Diajukan {formatTimelineTime(realization.submitted_at) ?? 'waktu tidak tercatat'}</li>}
      {realization.status === 'APPROVED' && <li><CheckCircle2 size={14} aria-hidden="true" /> Disetujui {formatTimelineTime(realization.reviewed_at) ?? 'waktu tidak tercatat'}{realization.reviewer_name ? ' oleh ' + realization.reviewer_name : ''}</li>}
      {realization.status === 'REJECTED' && <li><RotateCcw size={14} aria-hidden="true" /> Ditolak {formatTimelineTime(realization.reviewed_at) ?? 'waktu tidak tercatat'}{realization.reviewer_name ? ' oleh ' + realization.reviewer_name : ''}</li>}
    </ul>}
    {realization?.status === 'REJECTED' && realization.reviewer_note && <p className="rpd-review-note">Catatan verifikasi: {realization.reviewer_note}</p>}
    {realization?.status === 'APPROVED' && <p className="sppd-rekap-done"><CheckCircle2 size={16} aria-hidden="true" /> {rupiah(realization.total)} sudah tercatat sebagai realisasi dan mengurangi sisa pagu {researcher?.name ?? 'periset'}.</p>}
    {realization?.status === 'PENDING' && <p className="notice">Realisasi menunggu verifikasi di Verifikasi Pembayaran. Selama menunggu, data dan dokumen dikunci.</p>}
    {request.status !== 'APPROVED' && <p className="purchase-warning">SPPD ini sudah tidak berstatus disetujui (sedang diubah atau diverifikasi ulang). Realisasi dan dokumen dapat diubah lagi setelah SPPD disetujui.</p>}
    {editable && !tripStarted(request, today) && <p className="notice">Perjalanan dimulai {dateLabel(request.departure_date)}. Dokumen seperti tiket sudah dapat diunggah, tetapi realisasi baru dapat diajukan setelah tanggal berangkat.</p>}

    <div className="sppd-rekap-section">
      <h3>Dokumen pendukung</h3>
      <small className="sppd-muted">PDF, JPG, PNG, atau WebP, maksimal 10 MB. Foto diperkecil otomatis sebelum diunggah.</small>
      <div className="sppd-rekap-docs">
        {Object.keys(SPPD_DOCUMENT_TYPES).map(type => <DocumentGroup key={type} type={type} documents={documents} api={api} canManage={editable} busy={busy}
          currentUserId={userId} isAdmin={isAdmin} onUpload={upload} onRemove={remove} />)}
      </div>
    </div>

    <div className="sppd-rekap-section">
      <div className="sppd-rekap-section-heading">
        <h3>Rincian biaya</h3>
        {editable && <button type="button" className="button" disabled={busy} onClick={() => setForm(current => estimateAsRealization(request, current))}>Isi sesuai estimasi</button>}
      </div>
      <table className="sppd-cost-table sppd-rekap-costs">
        <thead><tr><th scope="col">Komponen</th><th scope="col">Estimasi</th><th scope="col">Realisasi</th><th scope="col">Selisih</th></tr></thead>
        <tbody>{SPPD_COST_FIELDS.map(([key, label]) => {
          const actual = Number(String(shown[key] || 0).replace(/\D/g, '')) || 0
          return <tr key={key}>
            <th scope="row">{label}</th>
            <td>{rupiah(estimates[key])}</td>
            <td>{editable ? <RupiahInput aria-label={'Realisasi ' + label.toLowerCase()} value={form[key]} onValueChange={set(key)} /> : rupiah(actual)}</td>
            <td className={actual - estimates[key] > 0 ? 'sppd-rekap-over' : ''}>{signedDifference(actual - estimates[key])}</td>
          </tr>
        })}</tbody>
        <tfoot><tr><th scope="row">Total</th><td>{rupiah(costs.total)}</td><td>{rupiah(total)}</td><td className={total - costs.total > 0 ? 'sppd-rekap-over' : ''}>{signedDifference(total - costs.total)}</td></tr></tfoot>
      </table>
      {editable ? <div className="sppd-rekap-form">
        {Number(form.other_cost) > 0 && <Field label="Keterangan biaya lainnya" wide><input value={form.other_description} maxLength={300} onChange={event => set('other_description')(event.target.value)} placeholder="Contoh: taksi bandara, bagasi tambahan" /></Field>}
        <Field label="Pos anggaran (RAB)"><select value={form.budget_item_id} onChange={event => set('budget_item_id')(event.target.value)}>
          <option value="">Pilih pos anggaran</option>
          {(proposal?.budget_items ?? []).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></Field>
        <Field label="Tanggal realisasi / kwitansi"><input type="date" value={form.realization_date} max={today} onChange={event => set('realization_date')(event.target.value)} /></Field>
        <Field label="Catatan (opsional)" wide><textarea value={form.note} maxLength={2000} onChange={event => set('note')(event.target.value)} /></Field>
      </div> : realization && <dl className="purchase-item-data">
        <div><dt>Pos anggaran</dt><dd>{budgetItem?.name ?? '—'}</dd></div>
        <div><dt>Tanggal realisasi</dt><dd>{dateLabel(realization.realization_date)}</dd></div>
        {realization.other_cost > 0 && <div><dt>Biaya lainnya</dt><dd>{realization.other_description}</dd></div>}
        {realization.note && <div><dt>Catatan</dt><dd>{realization.note}</dd></div>}
      </dl>}
      {budget && <p className="sppd-rekap-pagu"><Wallet size={15} aria-hidden="true" /> Sisa pagu {researcher.name}: <strong>{rupiah(budget.remaining)}</strong>
        {budget.pending > 0 && <> · menunggu verifikasi {rupiah(budget.pending)}</>}
        {editable && total > 0 && <> · setelah realisasi ini disetujui: <strong>{rupiah(budget.remaining - total)}</strong></>}</p>}
    </div>

    {editable && <div className="sppd-rekap-actions">
      {blockers.length > 0 && <ul className="sppd-rekap-blockers" aria-label="Yang masih perlu dilengkapi">{blockers.map(blocker => <li key={blocker}>{blocker}</li>)}</ul>}
      <div className="form-actions">
        <button type="button" className="button" disabled={busy} onClick={() => save(false)}><Save size={15} /> Simpan Draf</button>
        <button type="button" className="button primary" disabled={busy || blockers.length > 0} onClick={() => save(true)}><Send size={15} /> Ajukan Realisasi</button>
      </div>
    </div>}
    {canManage && realization?.status === 'PENDING' && (realization.submitted_by === userId || isAdmin) && <div className="form-actions">
      <button type="button" className="button danger-text" disabled={busy} onClick={withdraw}><RotateCcw size={15} /> Tarik Kembali</button>
    </div>}

    {canReviewTransactions(state.role) && realization?.status === 'PENDING' && (transaction
      ? transaction.created_by === userId
        ? <p className="notice">Anda yang mengajukan realisasi ini, jadi verifikasinya dilakukan oleh Ketua Divisi atau Tim Keuangan lain.</p>
        : canReviewTransaction(transaction.status, 'APPROVED') && <div className="rpd-review-controls">
          <Field label="Catatan verifikasi (wajib jika ditolak)"><textarea value={note} onChange={event => setNote(event.target.value)} maxLength={2000} /></Field>
          <div className="actions">
            <button type="button" className="button danger-text" onClick={() => review('REJECTED')} disabled={busy || !note.trim()}>Tolak Realisasi</button>
            <button type="button" className="button primary" onClick={() => review('APPROVED')} disabled={busy}><CheckCircle2 size={15} /> Setujui Realisasi</button>
          </div>
        </div>
      : <p className="notice">Transaksi realisasi belum termuat. Muat ulang halaman.</p>)}
  </section>
}

export default function SppdRekap({ state, api, write, saving }) {
  const today = jakartaToday()
  const requests = useMemo(() => state.sppdRequests ?? [], [state.sppdRequests])
  const realizations = useMemo(() => state.sppdRealizations ?? [], [state.sppdRealizations])
  const documents = useMemo(() => state.sppdDocuments ?? [], [state.sppdDocuments])
  const [initial] = useState(() => {
    const id = Number(new URLSearchParams(window.location.search).get('sppd'))
    const request = requests.find(row => row.id === id)
    return request ? { researcherId: String(request.researcher_id), requestId: String(request.id) } : { researcherId: '', requestId: '' }
  })
  const [researcherId, setResearcherId] = useState(initial.researcherId)
  const [requestId, setRequestId] = useState(initial.requestId)
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const allGroups = useMemo(() => sppdRekapGroups(requests, realizations, documents, ''), [requests, realizations, documents])
  const groups = useMemo(() => researcherId ? allGroups.filter(group => String(group.request.researcher_id) === researcherId) : allGroups, [allGroups, researcherId])
  const filtered = filterSppdRekapGroups(groups, { status, query })
  const summary = sppdRekapSummary(groups)
  const selected = groups.find(group => String(group.request.id) === requestId)
  const researchersWithSppd = useMemo(() => {
    const counts = new Map()
    for (const group of allGroups) counts.set(group.request.researcher_id, (counts.get(group.request.researcher_id) ?? 0) + 1)
    return state.researchers.filter(row => counts.has(row.id)).sort((a, b) => a.name.localeCompare(b.name, 'id')).map(row => ({ ...row, count: counts.get(row.id) }))
  }, [allGroups, state.researchers])
  const researcherById = new Map(state.researchers.map(row => [row.id, row]))
  const researcherLabels = researcherOptionLabels(state.researchers, state.centers ?? [])
  const selectedResearcher = selected && researcherById.get(selected.request.researcher_id)

  if (!state.sppdRekapAvailable) return <div className="purchase-page">
    <header className="page-heading"><div><h1>Rekap SPPD</h1></div></header>
    <p className="error" role="alert">Rekap SPPD belum tersedia karena tabel database belum dibuat. Administrator perlu menerapkan migrasi supabase/migrations/202612230010_sppd_realizations.sql pada project Supabase yang terhubung, lalu muat ulang halaman. Fitur lain tetap dapat digunakan.</p>
  </div>

  return <div className="purchase-page sppd-rekap-page">
    <header className="page-heading">
      <div><h1>Rekap SPPD</h1><p>Dokumen dan biaya riil perjalanan dinas yang sudah disetujui. Realisasi yang disetujui tercatat sebagai transaksi Kredit dan mengurangi sisa pagu periset.</p></div>
    </header>
    <section className="dashboard-stats purchase-stats" aria-label="Ringkasan Rekap SPPD">
      <div className="card stat-card"><span>SPPD Disetujui</span><strong>{summary.count}</strong></div>
      <div className="card stat-card"><span>Belum Diajukan</span><strong>{summary.none}</strong>{summary.rejected > 0 && <small>{summary.rejected} ditolak, perlu perbaikan</small>}</div>
      <div className="card stat-card"><span>Menunggu Verifikasi</span><strong>{summary.pending}</strong><small>{rupiah(summary.pendingTotal)}</small></div>
      <div className="card stat-card"><span>Realisasi Disetujui</span><strong>{summary.approved}</strong><small>{rupiah(summary.approvedTotal)}</small></div>
    </section>
    <section className="card sppd-rekap-filters">
      <Field label="Periset"><select value={researcherId} disabled={saving} onChange={event => { setResearcherId(event.target.value); setRequestId('') }}>
        <option value="">Semua periset</option>
        {researchersWithSppd.map(row => <option key={row.id} value={row.id}>{researcherLabels.get(row.id)} ({row.count} SPPD)</option>)}
      </select></Field>
      <Field label="Status realisasi"><select value={status} onChange={event => setStatus(event.target.value)}>
        {Object.entries(SPPD_REALIZATION_FILTERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></Field>
      <Field label="Cari tujuan / nama / nomor SPPD"><input type="search" value={query} onChange={event => setQuery(event.target.value)} /></Field>
    </section>
    <section className="card purchase-groups" aria-labelledby="sppd-rekap-groups">
      <div><h2 id="sppd-rekap-groups">Pilih SPPD</h2><p>Hanya SPPD yang sudah disetujui. Pilih salah satu untuk mengunggah dokumen dan mengisi biaya riil.</p></div>
      {filtered.length ? <div className="purchase-group-list" role="group" aria-label="Daftar SPPD">
        {filtered.map(group => {
          const active = group === selected
          const researcher = researcherById.get(group.request.researcher_id)
          return <button key={group.request.id} type="button" className={'purchase-group' + (active ? ' selected' : '')} aria-pressed={active} onClick={() => setRequestId(active ? '' : String(group.request.id))}>
            <span className="purchase-group-title"><strong>SPPD #{group.request.id}</strong><small>{dateLabel(group.request.departure_date)}</small></span>
            <span>{group.request.destination}</span>
            <small>{researcher?.name ?? 'Periset'} · {group.request.travelers.length} orang · {group.documentCount} dokumen</small>
            <small>Estimasi {rupiah(group.estimate)}{group.realization?.total ? ' · Realisasi ' + rupiah(group.realization.total) : ''}</small>
            <span className={statusClass(group.status)}>{SPPD_REALIZATION_STATUSES[group.status]}</span>
          </button>
        })}
      </div> : <p className="empty">{groups.length ? 'Tidak ada SPPD yang cocok dengan filter.' : 'Belum ada SPPD yang disetujui.'}</p>}
    </section>
    {selected
      ? <RealizationPanel key={selected.request.id + ':' + (selected.realization?.version ?? 0) + ':' + selected.request.version} request={selected.request} realization={selected.realization}
        documents={documents.filter(document => document.sppd_request_id === selected.request.id)} researcher={selectedResearcher}
        proposal={state.proposals.find(row => row.id === selected.request.proposal_id)} state={state} api={api} write={write} saving={saving} today={today} />
      : groups.length > 0 && <p className="card empty"><FileText size={17} aria-hidden="true" /> Pilih salah satu SPPD di atas untuk melihat dokumen dan realisasinya.</p>}
  </div>
}
