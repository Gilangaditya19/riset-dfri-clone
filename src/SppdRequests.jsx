import React, { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { BedDouble, CalendarDays, MapPin, Plane, Plus, Save, Send, Trash2, Users } from 'lucide-react'
import { canManageResearchData, isCenterRole, reviewsResearcher, rupiah } from './demo.mjs'
import RupiahInput from './RupiahInput.jsx'
import RequestTimeline from './RequestTimeline.jsx'
import { researcherOptionLabels } from './researcher-filter.mjs'
import { MAX_SPPD_TRAVELERS, SPPD_STATUS_LABELS, SPPD_TRANSPORT_TYPES, exactResearcherMatch, filterSppdRequests, sppdCosts, sppdDuration, travelerSuggestions } from './sppd.mjs'

function Field({ label, children, wide }) {
  return <label className={'field' + (wide ? ' sppd-wide' : '')}><span>{label}</span>{children}</label>
}

const dateLabel = value => value ? new Date(value + 'T00:00:00').toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) : '—'
const durationLabel = ({ days, nights }) => days ? days + ' hari' + (nights ? ' / ' + nights + ' malam' : '') : '—'

function emptyForm(researcher) {
  return {
    researcher_id: researcher ? String(researcher.id) : '',
    travelers: [{ name: researcher?.name ?? '', nip: researcher?.nip ?? '' }],
    destination: '', purpose: '', departure_date: '', return_date: '',
    transport_type: 'PESAWAT', transport_detail: '', departure_time: '', return_time: '', lodging: '',
    daily_allowance_rate: '', transport_cost: '', lodging_rate: '',
  }
}

function formFromRequest(request) {
  return {
    researcher_id: String(request.researcher_id),
    travelers: request.travelers.map(row => ({ name: row.name ?? '', nip: row.nip ?? '' })),
    destination: request.destination ?? '', purpose: request.purpose ?? '',
    departure_date: request.departure_date ?? '', return_date: request.return_date ?? '',
    transport_type: request.transport_type, transport_detail: request.transport_detail ?? '',
    departure_time: request.departure_time ?? '', return_time: request.return_time ?? '', lodging: request.lodging ?? '',
    daily_allowance_rate: request.daily_allowance_rate ? String(request.daily_allowance_rate) : '',
    transport_cost: request.transport_cost ? String(request.transport_cost) : '',
    lodging_rate: request.lodging_rate ? String(request.lodging_rate) : '',
  }
}

// Name field that suggests researchers from the database while typing; free text stays allowed for people outside the system.
function TravelerNameInput({ id, value, required, suggestionsFor, describe, onType, onPick }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const suggestions = open ? suggestionsFor(value) : []
  const listId = id + '-options'
  function pick(row) {
    onPick(row.researcher)
    setOpen(false)
    setActive(-1)
  }
  return <div className="sppd-name-combo">
    <input id={id} value={value} required={required} maxLength={150} autoComplete="off" placeholder="Ketik nama periset, atau tulis manual"
      role="combobox" aria-autocomplete="list" aria-expanded={suggestions.length > 0} aria-controls={listId}
      aria-activedescendant={active >= 0 && suggestions[active] ? listId + '-' + active : undefined}
      onFocus={() => setOpen(true)} onBlur={() => { setOpen(false); setActive(-1) }}
      onChange={event => { onType(event.target.value); setOpen(true); setActive(-1) }}
      onKeyDown={event => {
        if (event.key === 'Escape') { setOpen(false); setActive(-1); return }
        if (!suggestions.length) { if (event.key === 'ArrowDown') setOpen(true); return }
        if (event.key === 'ArrowDown') { event.preventDefault(); setActive(index => (index + 1) % suggestions.length) }
        if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => (index <= 0 ? suggestions.length : index) - 1) }
        if (event.key === 'Enter' && active >= 0 && suggestions[active]) { event.preventDefault(); pick(suggestions[active]) }
      }} />
    {suggestions.length > 0 && <ul id={listId} role="listbox" className="sppd-name-options" aria-label="Periset di database">
      {suggestions.map((row, index) => <li key={row.researcher.id} id={listId + '-' + index} role="option" aria-selected={index === active}
        className={index === active ? 'active' : undefined} onMouseDown={event => event.preventDefault()}
        onMouseEnter={() => setActive(index)} onClick={() => pick(row)}>
        <strong>{row.researcher.name}</strong>{row.team && <span className="sppd-team-badge">Tim proposal</span>}
        <small>{describe(row.researcher)}</small>
      </li>)}
    </ul>}
  </div>
}

function CostTable({ costs }) {
  const people = costs.travelers + ' orang'
  return <table className="sppd-cost-table">
    <tbody>
      <tr><th scope="row">Uang harian</th><td>{people} × {costs.days} hari</td><td>{rupiah(costs.daily)}</td></tr>
      <tr><th scope="row">Transport</th><td>Total pergi-pulang</td><td>{rupiah(costs.transport)}</td></tr>
      <tr><th scope="row">Penginapan</th><td>{people} × {costs.nights} malam</td><td>{rupiah(costs.lodging)}</td></tr>
    </tbody>
    <tfoot><tr><th scope="row" colSpan={2}>Total estimasi biaya</th><td>{rupiah(costs.total)}</td></tr></tfoot>
  </table>
}

function SppdCard({ request, researcher, proposal, center, state, write, saving, canEdit, reviewerView, onEdit, onDelete }) {
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(false)
  const costs = sppdCosts(request)
  const transport = SPPD_TRANSPORT_TYPES[request.transport_type]
  async function review(status) {
    if (pending || saving) return
    setPending(true)
    try {
      await write(client => client.reviewSppdRequest(state, request.id, status, note))
      toast.success(status === 'APPROVED' ? 'Ajuan SPPD disetujui.' : 'Ajuan SPPD dikembalikan untuk perbaikan.')
      setNote('')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPending(false)
    }
  }
  return <section className="card rpd-request-card sppd-card">
    <div className="rpd-request-heading">
      <div>
        <h2>SPPD #{request.id} · {request.destination}</h2>
        <p><span className={'status ' + request.status.toLowerCase()}>{SPPD_STATUS_LABELS[request.status]}</span>
          {' · '}{researcher?.name ?? 'Periset'} · {proposal?.contract_number ? proposal.contract_number + ' · ' : ''}{proposal?.title ?? 'Proposal'}</p>
        <RequestTimeline request={request} />
        {request.reviewer_note && <p className="rpd-review-note">Catatan verifikasi: {request.reviewer_note}</p>}
      </div>
      {canEdit && <div className="actions">
        <button type="button" className="button" onClick={() => onEdit(request)} disabled={saving}>Edit Ajuan</button>
        {request.status === 'DRAFT' && request.created_by === state.auth.user.id &&
          <button type="button" className="button danger-text" onClick={() => onDelete(request)} disabled={saving}><Trash2 size={15} /> Hapus Draf</button>}
      </div>}
    </div>
    <dl className="rpd-header-data">
      <div><dt><MapPin size={13} aria-hidden="true" /> Lokasi tujuan</dt><dd>{request.destination}</dd></div>
      <div><dt><CalendarDays size={13} aria-hidden="true" /> Berangkat — Pulang</dt><dd>{dateLabel(request.departure_date)} — {dateLabel(request.return_date)}<small className="sppd-muted">{durationLabel(costs)}</small></dd></div>
      <div><dt><Plane size={13} aria-hidden="true" /> Transportasi</dt><dd>{transport?.label ?? request.transport_type}: {request.transport_detail}
        <small className="sppd-muted">Jam berangkat {request.departure_time ?? '—'} · Jam pulang {request.return_time ?? '—'}</small></dd></div>
      <div><dt><BedDouble size={13} aria-hidden="true" /> Penginapan</dt><dd>{request.lodging || '—'}</dd></div>
    </dl>
    {request.purpose && <p className="sppd-purpose"><strong>Maksud perjalanan:</strong> {request.purpose}</p>}
    <div className="sppd-card-body">
      <div>
        <h3><Users size={15} aria-hidden="true" /> Yang berangkat ({request.travelers.length})</h3>
        <ol className="sppd-travelers">{request.travelers.map((row, index) => <li key={index}>{row.name}{row.nip ? <small> · NIP. {row.nip}</small> : null}</li>)}</ol>
        {center?.name && <small className="sppd-muted">{center.name}</small>}
      </div>
      <div><h3>Estimasi biaya</h3><CostTable costs={costs} /></div>
    </div>
    {reviewerView && request.status === 'PENDING' && <div className="rpd-review-controls">
      <Field label="Catatan verifikasi (wajib jika dikembalikan)"><textarea value={note} onChange={event => setNote(event.target.value)} maxLength={2000} /></Field>
      <div className="actions">
        <button type="button" className="button danger-text" onClick={() => review('REJECTED')} disabled={saving || pending || !note.trim()}>Kembalikan untuk Perbaikan</button>
        <button type="button" className="button primary" onClick={() => review('APPROVED')} disabled={saving || pending}>Setujui Ajuan</button>
      </div>
    </div>}
  </section>
}

export default function SppdRequests({ state, write, saving }) {
  const researcherView = state.role === 'researcher'
  const reviewerView = canManageResearchData(state.role)
  // PIC dan Kepala Pusat Riset melihat dan memverifikasi SPPD periset pusat risetnya, tetapi tidak membuat
  // atau mengubah ajuan.
  const browseView = reviewerView || isCenterRole(state.role)
  const requests = useMemo(() => state.sppdRequests ?? [], [state.sppdRequests])
  const ownResearcher = state.researchers.find(row => row.profile_id === state.auth.user.id)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(() => emptyForm(ownResearcher))
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const editing = requests.find(request => request.id === editingId)
  const formResearcher = state.researchers.find(row => row.id === Number(form.researcher_id))
  const duration = sppdDuration(form.departure_date, form.return_date)
  const formCosts = sppdCosts({ ...form, travelers: form.travelers.filter(row => row.name.trim()) })
  const transport = SPPD_TRANSPORT_TYPES[form.transport_type]
  const rows = useMemo(() => requests.map(request => {
    const researcher = state.researchers.find(row => row.id === request.researcher_id)
    return { request, researcher, proposal: state.proposals.find(row => row.id === request.proposal_id),
      center: state.centers.find(row => row.id === researcher?.pusat_riset_id) }
  }).sort((a, b) => b.request.id - a.request.id), [requests, state.researchers, state.proposals, state.centers])
  const visible = filterSppdRequests(rows, { status, query })
  const counts = Object.fromEntries(Object.keys(SPPD_STATUS_LABELS).map(key => [key, requests.filter(row => row.status === key).length]))

  const update = changes => setForm(current => ({ ...current, ...changes }))
  const researcherLabels = researcherOptionLabels(state.researchers, state.centers ?? [])
  const updateTraveler = (index, changes) => setForm(current => ({
    ...current, travelers: current.travelers.map((row, i) => i === index ? { ...row, ...changes } : row),
  }))

  function startEdit(request) {
    setError('')
    setEditingId(request ? request.id : 'new')
    setForm(request ? formFromRequest(request) : emptyForm(researcherView ? ownResearcher : null))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function cancelEdit() {
    setEditingId(null)
    setError('')
  }

  async function submit(event, nextStatus) {
    event.preventDefault()
    setError('')
    try {
      await write(client => client.saveSppdRequest(state, { ...form, status: nextStatus }, editing ? editing.id : null))
      toast.success(nextStatus === 'DRAFT' ? 'Draf SPPD disimpan.' : 'Ajuan SPPD dikirim untuk verifikasi.')
      setEditingId(null)
    } catch (err) {
      setError(err.message)
    }
  }

  async function deleteDraft(request) {
    if (!window.confirm('Hapus draf SPPD #' + request.id + ' ke ' + request.destination + '?')) return
    try {
      await write(client => client.deleteSppdRequest(state, request.id))
      toast.success('Draf SPPD dihapus.')
    } catch (err) {
      toast.error(err.message)
    }
  }

  function typeTraveler(index, name) {
    const match = exactResearcherMatch(state.researchers, name)
    updateTraveler(index, match ? { name, nip: match.nip ?? '' } : { name })
  }

  function pickTraveler(index, researcher) {
    updateTraveler(index, { name: researcher.name, nip: researcher.nip ?? '' })
    // Staff filing a new request: picking the first traveler also chooses the requesting researcher if none is chosen yet.
    if (index === 0 && reviewerView && !editing && !form.researcher_id) update({ researcher_id: String(researcher.id) })
  }

  const travelerSuggestionsFor = index => query => travelerSuggestions(state.researchers, query, {
    proposalId: formResearcher?.proposal_id ?? null,
    exclude: form.travelers.filter((_, i) => i !== index).map(row => row.name),
  })

  function describeResearcher(researcher) {
    const proposal = state.proposals.find(row => row.id === researcher.proposal_id)
    const center = state.centers.find(row => row.id === researcher.pusat_riset_id)
    return [researcher.nip ? 'NIP. ' + researcher.nip : 'NIP belum diisi', center?.name, proposal?.contract_number || proposal?.title].filter(Boolean).join(' · ')
  }

  const heading = <header className="page-heading">
    <div><h1>Pengajuan SPPD</h1><p>Surat Perintah Perjalanan Dinas · {browseView && !reviewerView ? 'Lihat dan verifikasi ajuan perjalanan dinas periset di pusat riset Anda.' : 'Ajukan perjalanan dinas beserta estimasi biaya dan pantau verifikasinya.'}</p></div>
    {state.sppdAvailable && (researcherView || reviewerView) && editingId === null &&
      <button type="button" className="button primary" onClick={() => startEdit()}><Plus size={16} /> Buat Ajuan SPPD</button>}
  </header>

  if (!state.sppdAvailable) return <div className="rpd-page">{heading}
    <p className="error" role="alert">Pengajuan SPPD belum tersedia karena tabel database belum dibuat. Administrator perlu menerapkan migrasi supabase/migrations/202612230007_sppd_requests.sql, lalu muat ulang halaman.</p>
  </div>

  if (researcherView && !ownResearcher) return <div className="rpd-page">
    <header className="page-heading"><div><h1>Pengajuan SPPD</h1><p>Akun periset belum ditautkan ke data periset dan proposal.</p></div></header>
    <p className="error" role="alert">Hubungi operator/admin untuk menautkan akun periset ke data periset.</p>
  </div>

  return <div className="rpd-page sppd-page">
    {heading}
    {editingId !== null && <section className="card rpd-editor sppd-editor">
      <h2>{editing ? 'Edit Ajuan SPPD #' + editing.id : 'Buat Ajuan SPPD'}</h2>
      <p>{editing && editing.status !== 'DRAFT' ? 'Ajuan ini sudah diajukan. Perubahan akan dikirim ulang untuk verifikasi.' : 'Isi data perjalanan dinas. Estimasi biaya dihitung otomatis dari jumlah orang dan lama perjalanan.'}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <form onSubmit={event => submit(event, 'PENDING')} aria-busy={saving}>
        {reviewerView && !editing && <Field label="Periset pengaju">
          <select value={form.researcher_id} required onChange={event => {
            const researcher = state.researchers.find(row => row.id === Number(event.target.value))
            update({ researcher_id: event.target.value, travelers: [{ name: researcher?.name ?? '', nip: researcher?.nip ?? '' }] })
          }}>
            <option value="">Pilih periset</option>
            {[...state.researchers].sort((a, b) => a.name.localeCompare(b.name, 'id')).map(row => <option key={row.id} value={row.id}>{researcherLabels.get(row.id)}</option>)}
          </select>
        </Field>}

        <fieldset className="sppd-section">
          <legend><Users size={16} aria-hidden="true" /> 1. Nama periset dan anggota yang berangkat</legend>
          <p className="sppd-muted">Ketik nama untuk memilih dari data periset (NIP terisi otomatis). Untuk anggota yang belum terdaftar, tulis saja namanya secara manual.</p>
          <div className="sppd-travelers-form">
            {form.travelers.map((row, index) => <div className="sppd-traveler-row" key={index}>
              <span className="sppd-traveler-number">{index + 1}.</span>
              <Field label={index === 0 ? 'Nama (ketua/periset)' : 'Nama anggota'}>
                <TravelerNameInput id={'sppd-traveler-' + index} value={row.name} required={index === 0}
                  suggestionsFor={travelerSuggestionsFor(index)} describe={describeResearcher}
                  onType={name => typeTraveler(index, name)} onPick={researcher => pickTraveler(index, researcher)} />
              </Field>
              <Field label="NIP (opsional)">
                <input value={row.nip} inputMode="numeric" pattern="[0-9 ]{8,40}" maxLength={40} onChange={event => updateTraveler(index, { nip: event.target.value })} />
              </Field>
              <button type="button" className="button danger-text" aria-label={'Hapus peserta ' + (index + 1)} disabled={form.travelers.length === 1}
                onClick={() => update({ travelers: form.travelers.filter((_, i) => i !== index) })}><Trash2 size={14} /></button>
            </div>)}
          </div>
          <button type="button" className="button" disabled={form.travelers.length >= MAX_SPPD_TRAVELERS}
            onClick={() => update({ travelers: [...form.travelers, { name: '', nip: '' }] })}><Plus size={15} /> Tambah Anggota</button>
        </fieldset>

        <fieldset className="sppd-section">
          <legend><MapPin size={16} aria-hidden="true" /> 2–3. Lokasi tujuan dan tanggal</legend>
          <div className="rpd-form-grid">
            <Field label="Lokasi tujuan"><input value={form.destination} required maxLength={300} placeholder="Kota / instansi tujuan" onChange={event => update({ destination: event.target.value })} /></Field>
            <Field label="Maksud perjalanan (opsional)"><input value={form.purpose} maxLength={2000} placeholder="Contoh: uji terbang purwarupa" onChange={event => update({ purpose: event.target.value })} /></Field>
            <Field label="Tanggal berangkat"><input type="date" value={form.departure_date} required onChange={event => update({ departure_date: event.target.value })} /></Field>
            <Field label="Tanggal pulang"><input type="date" value={form.return_date} min={form.departure_date || undefined} required onChange={event => update({ return_date: event.target.value })} /></Field>
          </div>
          <p className="sppd-muted">Lama perjalanan: <strong>{durationLabel(duration)}</strong></p>
        </fieldset>

        <fieldset className="sppd-section">
          <legend><Plane size={16} aria-hidden="true" /> 4. Transportasi</legend>
          <div className="sppd-transport-types" role="radiogroup" aria-label="Jenis transportasi">
            {Object.entries(SPPD_TRANSPORT_TYPES).map(([value, type]) => <label key={value} className={'sppd-chip' + (form.transport_type === value ? ' selected' : '')}>
              <input type="radio" name="transport_type" value={value} checked={form.transport_type === value} onChange={() => update({ transport_type: value })} /> {type.label}
            </label>)}
          </div>
          <div className="rpd-form-grid">
            <Field label={transport.detail} wide><input value={form.transport_detail} required maxLength={300} placeholder={transport.placeholder} onChange={event => update({ transport_detail: event.target.value })} /></Field>
            <Field label="Jam berangkat (pergi)"><input type="time" value={form.departure_time} onChange={event => update({ departure_time: event.target.value })} /></Field>
            <Field label="Jam berangkat (pulang)"><input type="time" value={form.return_time} onChange={event => update({ return_time: event.target.value })} /></Field>
          </div>
        </fieldset>

        <fieldset className="sppd-section">
          <legend><BedDouble size={16} aria-hidden="true" /> Penginapan</legend>
          <Field label="Nama dan alamat penginapan"><input value={form.lodging} maxLength={500}
            placeholder={duration.nights ? 'Contoh: Hotel Santika, Jl. Pandegiling No. 45, Surabaya' : 'Tidak perlu diisi jika pulang di hari yang sama'}
            onChange={event => update({ lodging: event.target.value })} /></Field>
        </fieldset>

        <fieldset className="sppd-section">
          <legend>5. Estimasi biaya</legend>
          <div className="rpd-form-inline sppd-cost-inputs">
            <Field label="Uang harian per orang per hari"><RupiahInput value={form.daily_allowance_rate} onValueChange={value => update({ daily_allowance_rate: value })} /></Field>
            <Field label="Transport (total pergi-pulang semua orang)"><RupiahInput value={form.transport_cost} onValueChange={value => update({ transport_cost: value })} /></Field>
            <Field label="Penginapan per orang per malam"><RupiahInput value={form.lodging_rate} onValueChange={value => update({ lodging_rate: value })} /></Field>
          </div>
          <CostTable costs={formCosts} />
        </fieldset>

        <div className="form-actions">
          <button type="button" className="button" onClick={cancelEdit} disabled={saving}>Batal</button>
          {(!editing || editing.status === 'DRAFT') && <button type="button" className="button" disabled={saving} onClick={event => {
            const formElement = event.currentTarget.closest('form')
            if (formElement.reportValidity()) void submit({ preventDefault() {} }, 'DRAFT')
          }}><Save size={15} /> Simpan Draf</button>}
          <button className="button primary" type="submit" disabled={saving}><Send size={15} /> {editing && editing.status !== 'DRAFT' ? 'Simpan & Ajukan Ulang' : 'Ajukan untuk Verifikasi'}</button>
        </div>
      </form>
    </section>}

    <section className="card sppd-filters">
      <Field label="Cari SPPD/periset/tujuan/peserta"><input type="search" value={query} onChange={event => setQuery(event.target.value)} /></Field>
      <Field label="Status"><select value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">Semua status ({requests.length})</option>
        {Object.entries(SPPD_STATUS_LABELS)
          .map(([key, label]) => <option key={key} value={key}>{label} ({counts[key]})</option>)}
      </select></Field>
    </section>

    <section className="rpd-request-list">
      <div className="rpd-request-list-heading"><h2>{browseView ? 'Ajuan SPPD Periset' : 'Riwayat Ajuan SPPD'}</h2></div>
      {visible.length ? visible.map(({ request, researcher, proposal, center }) => <SppdCard key={request.id} request={request} researcher={researcher}
        proposal={proposal} center={center} state={state} write={write} saving={saving} reviewerView={reviewerView || reviewsResearcher(state, researcher?.id)}
        canEdit={editingId === null && (reviewerView || (researcherView && researcher?.profile_id === state.auth.user.id))}
        onEdit={startEdit} onDelete={deleteDraft} />)
        : <p className="card empty">{requests.length ? 'Tidak ada ajuan SPPD yang cocok dengan filter.' : browseView ? 'Belum ada ajuan SPPD.' : 'Anda belum membuat ajuan SPPD.'}</p>}
    </section>
  </div>
}
