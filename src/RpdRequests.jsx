import React, { useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import ExcelJS from 'exceljs'
import { Download, FileSpreadsheet, Plus, Printer, Save, Send, Trash2, Upload } from 'lucide-react'
import { canManageRpd, canReviewRpd, isKapus, isPic, managesResearcher, rupiah } from './demo.mjs'
import {
  createRpdId, EMU_PER_PIXEL, excelCenteredAnchor, isRpdItemPurchasable, normalizeRpdItems, rpdExportRows, rpdItemMarks, rpdItemsTotal, rpdHpsItemAmounts, rpdHpsOrigin,
  rpdAdminFeeFor, rpdPurchasableTotal, rpdSignatures, RPD_HPS_ORIGINS, RPD_ITEM_CATEGORIES, RPD_RECEIVING_LOCATIONS,
} from './rpd.mjs'
import { findRpdImportSheets, preferredRpdImportSheet, readRpdImportSheet, RPD_IMPORT_HEADERS } from './rpd-import.mjs'
import { excelImageToFile, rasterizeImage } from './rpd-image.mjs'
import { waitForPrintImages } from './print-ready.mjs'
import RupiahInput from './RupiahInput.jsx'
import { MAX_IMAGE_INPUT_BYTES } from './image-compress.mjs'
import { researcherOptionLabels } from './researcher-filter.mjs'
import RequestTimeline from './RequestTimeline.jsx'

const statusLabels = { DRAFT: 'Draf', PENDING: 'Menunggu Verifikasi', APPROVED: 'Disetujui', REJECTED: 'Perlu Perbaikan' }
const rpdExportColumns = [
  { header: 'No', width: 6 },
  { header: 'Nama Barang', width: 20 },
  { header: 'Gambar Barang', width: 20 },
  { header: 'Spesifikasi Teknis', width: 28 },
  { header: 'Merek dan Tipe', width: 16 },
  { header: 'Justifikasi/Urgensi Kebutuhan', width: 25 },
  { header: 'Keluaran / Peruntukan', width: 25 },
  { header: 'Jumlah', width: 9 },
  { header: 'Satuan', width: 9 },
  { header: 'Perkiraan Harga Satuan [Rp]', width: 15 },
  { header: 'Perkiraan Harga Total', width: 15 },
  { header: 'Lokasi Penerimaan Barang', width: 22 },
  { header: 'Link Referensi Barang', width: 25 },
]
const rpdExportTotalWidth = rpdExportColumns.reduce((total, column) => total + column.width, 0)
// Nomor kolom Excel (mulai 1) dan hurufnya, dihitung dari judul agar tidak bergeser saat kolom ditambah.
const rpdExportCol = header => rpdExportColumns.findIndex(column => column.header === header) + 1
const RPD_COL = {
  image: rpdExportCol('Gambar Barang'),
  output: rpdExportCol('Keluaran / Peruntukan'),
  quantity: rpdExportCol('Jumlah'),
  unit: rpdExportCol('Satuan'),
  price: rpdExportCol('Perkiraan Harga Satuan [Rp]'),
  total: rpdExportCol('Perkiraan Harga Total'),
  link: rpdExportCol('Link Referensi Barang'),
}
const RPD_LAST = String.fromCharCode(64 + rpdExportColumns.length)

function Field({ label, children }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

function createItem(item = {}) {
  return {
    item_id: item.item_id ?? createRpdId(),
    item_name: item.item_name ?? '',
    image_path: item.image_path ?? null,
    technical_specification: item.technical_specification ?? '',
    brand_type: item.brand_type ?? '',
    justification: item.justification ?? '',
    quantity: String(item.quantity ?? '1'),
    unit: item.unit ?? '',
    estimated_unit_price: String(item.estimated_unit_price ?? ''),
    origin: rpdHpsOrigin(item.origin),
    receiving_location: item.receiving_location ?? '',
    reference_url: item.reference_url ?? '',
    output_description: item.output_description ?? '',
    output_image_path: item.output_image_path ?? null,
    ...rpdItemMarks(item),
    file: null,
    output_file: null,
  }
}

function RpdImage({ api, path, alt = 'Gambar barang RPD' }) {
  const [result, setResult] = useState(null)
  useEffect(() => {
    let active = true
    if (path) api.getRpdImageUrl(path).then(value => {
      if (active) setResult({ path, url: value })
    }).catch(err => {
      if (active) setResult({ path, error: err.message })
    })
    return () => { active = false }
  }, [api, path])
  if (!path) return '—'
  if (result?.path !== path) return <span className="rpd-image-loading">Memuat gambar…</span>
  if (result.error) return <span className="error" role="alert">{result.error}</span>
  return <a href={result.url} target="_blank" rel="noreferrer"><img className="rpd-item-image" src={result.url} alt={alt} /></a>
}

// Hasil verifikasi satu barang: dapat dibeli atau tidak, dan jenis modal/bahan.
function RpdItemMarks({ item }) {
  const marks = rpdItemMarks(item)
  if (!('purchasable' in marks) && !marks.category) return <span className="rpd-item-unmarked">Belum ditandai</span>
  return <span className="rpd-item-marks">
    {'purchasable' in marks && <span className={'status ' + (marks.purchasable ? 'approved' : 'rejected')}>{marks.purchasable ? 'Dapat dibeli' : 'Ditolak'}</span>}
    {marks.category && <span className="status rpd-item-category">{RPD_ITEM_CATEGORIES[marks.category]}</span>}
  </span>
}

// onMarkChange diisi saat operator/admin/PIC memverifikasi: kolom Verifikasi berisi centang dan pilihan jenis.
function RpdItemTable({ items, api, onMarkChange, disabled, adminFee = null }) {
  const reviewing = Boolean(onMarkChange)
  const showMarks = reviewing || items.some(item => Object.keys(rpdItemMarks(item)).length)
  const excluded = items.some(item => !isRpdItemPurchasable(item))
  const labels = ['No', ...(showMarks ? ['Verifikasi'] : []), 'Nama Barang', 'Gambar Barang', 'Spesifikasi Teknis', 'Merek dan Tipe', 'Justifikasi/Urgensi Kebutuhan', 'Keluaran / Peruntukan', 'Jumlah', 'Satuan', 'Perkiraan Harga Satuan (Rp)', 'Perkiraan Harga Total', 'Lokasi Penerimaan Barang', 'Link Referensi Barang']
  const leading = showMarks ? 10 : 9
  const rejectedCount = items.filter(item => !isRpdItemPurchasable(item)).length
  return <>{!reviewing && rejectedCount > 0 && <p className="rpd-rejected-note" role="note">
    {rejectedCount} barang ditolak saat verifikasi (baris dicoret) dan tidak akan tercetak di PDF maupun ekspor Excel RPD/HPS.
  </p>}<div className="table-scroll rpd-items-scroll"><table className="rpd-items-table">
    <thead><tr>{labels.map(label => <th key={label}>{label}</th>)}</tr></thead>
    <tbody>{items.map((item, index) => <tr key={item.item_id} className={isRpdItemPurchasable(item) ? undefined : 'rpd-item-excluded'}>
      <td className="rpd-cell-center">{index + 1}</td>
      {showMarks && <td className="rpd-item-review">{reviewing ? <>
        <label className="rpd-item-check">
          <input type="checkbox" checked={isRpdItemPurchasable(item)} disabled={disabled}
            onChange={event => onMarkChange(item.item_id, { purchasable: event.target.checked })} />
          Dapat dibeli
        </label>
        <select aria-label={'Jenis barang ' + item.item_name} value={item.category ?? ''} disabled={disabled}
          onChange={event => onMarkChange(item.item_id, { category: event.target.value || null })}>
          <option value="">Jenis: belum dipilih</option>
          {Object.entries(RPD_ITEM_CATEGORIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </> : <RpdItemMarks item={item} />}</td>}
      <td>{item.item_name}<small>{RPD_HPS_ORIGINS[rpdHpsOrigin(item.origin)]?.label ?? 'Asal belum ditentukan'}</small></td><td><RpdImage api={api} path={item.image_path} /></td>
      <td>{item.technical_specification}</td><td>{item.brand_type}</td><td>{item.justification}</td>
      <td className="rpd-item-output">{item.output_description || (!item.output_image_path && '—')}
        {item.output_image_path && <RpdImage api={api} path={item.output_image_path} alt={'Sketsa peruntukan ' + item.item_name} />}</td>
      <td className="rpd-cell-center">{item.quantity}</td><td className="rpd-cell-center">{item.unit}</td><td className="rpd-price">{rupiah(item.estimated_unit_price)}</td>
      <td className="rpd-price">{rupiah(Math.round(Number(item.quantity) * Number(item.estimated_unit_price)))}</td>
      <td>{item.receiving_location}</td><td>{item.reference_url ? <a href={item.reference_url} target="_blank" rel="noreferrer">Buka referensi</a> : '—'}</td>
    </tr>)}</tbody>
    <tfoot>
      <tr><td colSpan={leading}></td><th scope="row">Total</th><td>{rupiah(rpdItemsTotal(items))}</td><td colSpan={2}></td></tr>
      {excluded && <tr><td colSpan={leading}></td><th scope="row">Total dapat dibeli</th><td>{rupiah(rpdPurchasableTotal(items))}</td><td colSpan={2}></td></tr>}
      {adminFee > 0 && <>
        <tr><td colSpan={leading}></td><th scope="row">Biaya Admin</th><td>{rupiah(adminFee)}</td><td colSpan={2}></td></tr>
        <tr><td colSpan={leading}></td><th scope="row">Total + Biaya Admin</th><td>{rupiah(rpdPurchasableTotal(items) + adminFee)}</td><td colSpan={2}></td></tr>
      </>}
    </tfoot>
  </table></div></>
}

// Ruang tanda tangan memuat tanda TT Elektronik setelah ajuan disetujui; sebelum itu tetap kosong.
const TTE_IMAGE = '/tt-elektronik.png'
function SignatureSpace({ electronic }) {
  return <div className="rpd-signature-space">{electronic && <img className="rpd-signature-tte" src={TTE_IMAGE} alt="TT Elektronik" />}</div>
}
function RpdSignatureBlock({ signatures }) {
  const { place, date, approver, proposer, electronicSignature } = signatures
  return <section className="rpd-print-signatures" aria-label="Tanda tangan">
    <div>
      <p className="rpd-signature-date" aria-hidden="true">&nbsp;</p>
      <p>{approver.role}</p><p>{approver.title}</p>
      <SignatureSpace electronic={electronicSignature} />
      <p className="rpd-signature-name">{approver.name || '(....................................)'}</p>
      {approver.rank && <p>{approver.rank}</p>}
      <p>NIP. {approver.nip || '....................'}</p>
    </div>
    <div>
      <p className="rpd-signature-date">{place || '..........'}, {date}</p>
      <p>{proposer.role}</p><p aria-hidden="true">&nbsp;</p>
      <SignatureSpace electronic={electronicSignature} />
      <p className="rpd-signature-name">{proposer.name || '(....................................)'}</p>
      {approver.rank && <p aria-hidden="true">&nbsp;</p>}
      <p>NIP. {proposer.nip || '....................'}</p>
    </div>
  </section>
}

function RpdRequestCard({ request, researcher, proposal, centerName, api, state, write, saving, researcherView, managerView, reviewerView, pdfSelected, onPdfSelectionChange, onEdit, onDelete }) {
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(false)
  // Tanda barang yang belum disimpan; dibuang bila ajuan berubah (versi baru).
  const [markDraft, setMarkDraft] = useState({ version: request.version, marks: {} })
  const marks = markDraft.version === request.version ? markDraft.marks : {}
  const marksChanged = Object.keys(marks).length > 0
  const reviewing = reviewerView && request.status === 'PENDING'
  const shownItems = reviewing ? request.items.map(item => ({ ...item, ...marks[item.item_id] })) : request.items
  const canApprove = shownItems.some(isRpdItemPurchasable)
  function changeMark(itemId, patch) {
    setMarkDraft(current => {
      const base = current.version === request.version ? current.marks : {}
      return { version: request.version, marks: { ...base, [itemId]: { ...base[itemId], ...patch } } }
    })
  }
  async function review(status) {
    if (pending || saving) return
    setPending(true)
    try {
      await write(client => client.reviewRpdRequest(state, request.id, status, note, marks))
      toast.success(status === 'APPROVED' ? 'Ajuan RPD disetujui.' : 'Ajuan RPD dikembalikan untuk perbaikan.')
      setNote('')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPending(false)
    }
  }
  async function saveMarks() {
    if (pending || saving || !marksChanged) return
    setPending(true)
    try {
      await write(client => client.saveRpdItemMarks(state, request.id, marks))
      toast.success('Tanda barang RPD disimpan.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPending(false)
    }
  }
  return <section className="card rpd-request-card">
    <label className="rpd-pdf-select">
      <input type="checkbox" checked={pdfSelected} onChange={event => onPdfSelectionChange(request.id, event.target.checked)} />
      Pilih untuk ekspor PDF/HPS
    </label>
    <div className="rpd-request-heading">
      <div>
        <h2>{researcher?.name ?? 'Periset'} · {proposal?.title ?? 'Proposal'}</h2>
        <p><span className={'status ' + request.status.toLowerCase()}>{statusLabels[request.status]}</span></p>
        <RequestTimeline request={request} />
        {request.reviewer_note && <p className="rpd-review-note">Catatan verifikasi: {request.reviewer_note}</p>}
      </div>
      {(researcherView || managerView) && <div className="actions">
        <button type="button" className="button" onClick={() => onEdit(request)} disabled={saving}>Edit Ajuan</button>
        {(researcherView || isPic(state.role)) && request.created_by === state.auth.user.id && request.status === 'DRAFT' &&
          <button type="button" className="button danger-text" onClick={() => onDelete(request)} disabled={saving}><Trash2 size={15} /> Hapus Draf</button>}
      </div>}
    </div>
    <dl className="rpd-header-data">
      <div><dt>Pusat Riset</dt><dd>{centerName || '—'}</dd></div>
      <div><dt>Nomor Urut Proposal</dt><dd>{proposal?.contract_number || '—'}</dd></div>
      <div><dt>Nama Ketua Tim Periset</dt><dd>{researcher?.name || proposal?.researcher_name || '—'}</dd></div>
      <div><dt>Kontak</dt><dd>{researcher?.phone || 'Belum diisi'}</dd></div>
    </dl>
    <RpdItemTable items={shownItems} api={api} onMarkChange={reviewing ? changeMark : undefined} disabled={saving || pending} adminFee={rpdAdminFeeFor(state.rpdAdminFees, request.id)} />
    {reviewing && <p className="rpd-review-hint">Hapus centang <strong>Dapat dibeli</strong> untuk barang yang tidak dapat dibeli; barang itu tetap tercatat di ajuan tetapi tidak masuk Rekap Pembelian. Pilih jenis <strong>Modal</strong> atau <strong>Bahan</strong> untuk setiap barang. Tanda tersimpan saat ajuan disetujui atau dikembalikan, atau dengan <strong>Simpan Tanda</strong>.</p>}
    {reviewing && <div className="rpd-review-controls">
      <Field label="Catatan verifikasi (wajib jika dikembalikan)"><textarea value={note} onChange={event => setNote(event.target.value)} maxLength={2000} /></Field>
      <div className="actions">
        <button type="button" className="button" onClick={saveMarks} disabled={saving || pending || !marksChanged}>Simpan Tanda</button>
        <button type="button" className="button danger-text" onClick={() => review('REJECTED')} disabled={saving || pending || !note.trim()}>Kembalikan untuk Perbaikan</button>
        <button type="button" className="button primary" onClick={() => review('APPROVED')} disabled={saving || pending || !canApprove}
          title={canApprove ? undefined : 'Tandai minimal satu barang dapat dibeli.'}>Setujui Ajuan</button>
      </div>
    </div>}
  </section>
}

export default function RpdRequests({ state, api, write, saving }) {
  const researcherView = state.role === 'researcher'
  // Operator, admin, dan PIC mengelola RPD periset; data PIC dibatasi RLS pada pusat risetnya.
  // Kepala Pusat Riset hanya menandai barang dan memverifikasi ajuan pusat risetnya.
  const managerView = canManageRpd(state.role)
  const reviewerView = canReviewRpd(state.role)
  const browseView = reviewerView
  const ownResearcher = state.researchers.find(row => row.profile_id === state.auth.user.id)
  const proposal = ownResearcher && state.proposals.find(row => row.id === ownResearcher.proposal_id)
  const centerName = ownResearcher && state.centers.find(row => row.id === ownResearcher.pusat_riset_id)?.name
  const [editingId, setEditingId] = useState(null)
  const [selectedResearcherId, setSelectedResearcherId] = useState('')
  const [filterResearcherId, setFilterResearcherId] = useState('')
  const [researcherSearch, setResearcherSearch] = useState('')
  const [selectedPdfRequestIds, setSelectedPdfRequestIds] = useState([])
  const [items, setItems] = useState([createItem()])
  const [receivingLocation, setReceivingLocation] = useState('')
  const [contact, setContact] = useState(ownResearcher?.phone ?? '')
  const [nip, setNip] = useState(ownResearcher?.nip ?? '')
  const ownSignatures = rpdSignatures({ researcher: ownResearcher ? { ...ownResearcher, nip } : null, proposal,
    center: ownResearcher && state.centers.find(row => row.id === ownResearcher.pusat_riset_id) })
  const [contactSaving, setContactSaving] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [printing, setPrinting] = useState(false)
  const printArea = useRef(null)
  const [exportingHps, setExportingHps] = useState(false)
  const [importing, setImporting] = useState(false)
  const [importChoice, setImportChoice] = useState(null)
  const [error, setError] = useState('')
  const rpdImportInput = useRef(null)
  const editing = state.rpdRequests.find(request => request.id === editingId)
  const searchQuery = researcherSearch.trim().toLocaleLowerCase('id-ID')
  // PIC membaca semua periset untuk dashboard, tetapi hanya mengelola RPD periset pusat risetnya.
  const managedResearchers = isPic(state.role) ? state.researchers.filter(row => managesResearcher(state, row)) : state.researchers
  const filterResearchers = managedResearchers.filter(researcher => {
    if (String(researcher.id) === filterResearcherId) return true
    if (!searchQuery) return true
    const linkedProposal = state.proposals.find(row => row.id === researcher.proposal_id)
    const center = state.centers.find(row => row.id === researcher.pusat_riset_id)
    return [researcher.name, researcher.phone, linkedProposal?.contract_number, linkedProposal?.title, center?.name]
      .filter(Boolean).join(' ').toLocaleLowerCase('id-ID').includes(searchQuery)
  }).sort((a, b) => a.name.localeCompare(b.name, 'id'))
  const filteredResearcher = state.researchers.find(row => row.id === Number(filterResearcherId))
  const requests = state.rpdRequests
    .filter(request => !browseView || (filterResearcherId && request.researcher_id === Number(filterResearcherId)))
    .sort((a, b) => b.id - a.id)
  const requestDetails = requests.map(request => {
    const researcher = state.researchers.find(row => row.id === request.researcher_id)
    const proposal = state.proposals.find(row => row.id === request.proposal_id)
    const center = state.centers.find(row => row.id === researcher?.pusat_riset_id)
    return { request, researcher, proposal, center, centerName: center?.name }
  })
  const selectedRequestDetails = requestDetails.filter(({ request }) => selectedPdfRequestIds.includes(request.id))
  // Ajuan yang semua barangnya ditolak tidak punya isi untuk dicetak.
  const printRequestDetails = selectedRequestDetails.filter(({ request }) => request.items.some(isRpdItemPurchasable))
  const allVisibleRequestsSelected = requests.length > 0 && requests.every(request => selectedPdfRequestIds.includes(request.id))
  const selectedResearcher = managerView
    ? state.researchers.find(row => row.id === Number(selectedResearcherId))
    : ownResearcher
  const editorProposal = selectedResearcher && state.proposals.find(row => row.id === selectedResearcher.proposal_id)
  const researcherLabels = researcherOptionLabels(state.researchers, state.centers ?? [])
  const editorCenter = selectedResearcher && state.centers.find(row => row.id === selectedResearcher.pusat_riset_id)?.name

  function startEdit(request = null) {
    setEditingId(request?.id ?? 'new')
    setSelectedResearcherId(request ? String(request.researcher_id) : managerView ? filterResearcherId : '')
    setItems(request?.items.map(createItem) ?? [createItem()])
    const location = request?.items[0]?.receiving_location
    setReceivingLocation(RPD_RECEIVING_LOCATIONS.includes(location) &&
      request.items.every(item => item.receiving_location === location) ? location : '')
    setImportChoice(null)
    setError('')
  }

  function cancelEdit() {
    setEditingId(null)
    setSelectedResearcherId('')
    setItems([createItem()])
    setReceivingLocation('')
    setImportChoice(null)
    setError('')
  }

  function updateItem(itemId, patch) {
    setItems(current => current.map(item => item.item_id === itemId ? { ...item, ...patch } : item))
  }

  function updatePdfRequestSelection(requestId, checked) {
    setSelectedPdfRequestIds(current => checked
      ? [...new Set([...current, requestId])]
      : current.filter(id => id !== requestId))
  }

  function selectAllVisiblePdfRequests(checked) {
    const visibleIds = requests.map(request => request.id)
    setSelectedPdfRequestIds(current => checked
      ? [...new Set([...current, ...visibleIds])]
      : current.filter(id => !visibleIds.includes(id)))
  }

  // Cetak PDF setelah gambar barang dan sketsa di area cetak selesai dimuat.
  async function printPdf() {
    if (printing) return
    setPrinting(true)
    try {
      const ready = await waitForPrintImages(printArea.current)
      if (!ready) toast.error('Sebagian gambar belum termuat. PDF tetap dibuat; cetak ulang bila gambar belum muncul.')
      window.print()
    } finally {
      setPrinting(false)
    }
  }

  async function exportExcel(isHps = false) {
    const exportRequests = isHps ? printRequestDetails.map(({ request }) => request) : requests
    if (!exportRequests.length || exporting || exportingHps) return
    if (isHps) setExportingHps(true)
    else setExporting(true)
    try {
      const exportRows = rpdExportRows(exportRequests, state.researchers, state.proposals, state.centers)
      if (!exportRows.length) throw new Error('Semua barang pada ajuan ini ditolak saat verifikasi, jadi tidak ada yang dapat diekspor.')
      if (isHps) {
        const missingOrigins = exportRows.filter(row => !Object.hasOwn(RPD_HPS_ORIGINS, row.origin))
        if (missingOrigins.length) {
          const names = [...new Set(missingOrigins.map(row => row.item_name))].slice(0, 4).join(', ')
          throw new Error('Pilih asal barang di Edit Ajuan RPD untuk: ' + names + (missingOrigins.length > 4 ? ', dan barang lainnya.' : '.'))
        }
      }
      const rowsByRequest = new Map()
      exportRows.forEach(row => {
        const rows = rowsByRequest.get(row.request_id) ?? []
        rows.push(row)
        rowsByRequest.set(row.request_id, rows)
      })
      const workbook = new ExcelJS.Workbook()
      workbook.creator = 'DFRI'
      const logo = await rasterizeImage('/kwitanku/brin_logo_official.svg', 600, 240)
      const logoId = workbook.addImage({ base64: logo.dataUrl, extension: 'png' })
      let tteId = null
      const border = { style: 'thin', color: { argb: 'FF222222' } }
      const requestsWithRows = requestDetails.filter(({ request }) => rowsByRequest.has(request.id))
      const columns = rpdExportColumns.map((column, index) =>
        isHps && index === RPD_COL.price - 1 ? { ...column, header: 'Harga Perkiraan Sendiri [Rp]' } : column)

      for (const { request, researcher, proposal, center, centerName } of requestsWithRows) {
        const worksheet = workbook.addWorksheet((isHps ? 'HPS RPD ' : 'RPD ') + request.id, {
          views: [{ state: 'frozen', ySplit: 13 }],
        })
        worksheet.columns = columns.map(({ width }) => ({ width }))
        worksheet.pageSetup = {
          paperSize: 9,
          orientation: 'landscape',
          fitToPage: true,
          fitToWidth: 1,
          fitToHeight: 0,
          margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.1, footer: 0.1 },
        }
        for (let rowNumber = 1; rowNumber <= 5; rowNumber += 1) worksheet.mergeCells('D' + rowNumber + ':' + RPD_LAST + rowNumber)
        worksheet.getCell('D1').value = 'ORGANISASI RISET PENERBANGAN DAN ANTARIKSA'
        worksheet.getCell('D2').value = 'Jalan Raya Jakarta-Bogor KM. 46, Cibinong, Jawa Barat 16911'
        worksheet.getCell('D3').value = 'Telepon/WA: 081110684678  |  Surel: orpa@brin.go.id'
        worksheet.getCell('D4').font = { name: 'Arial', size: 9, underline: true, color: { argb: 'FF0563C1' } }
        worksheet.getCell('D4').value = { text: 'Laman: https://www.brin.go.id', hyperlink: 'https://www.brin.go.id' }
        worksheet.addImage(logoId, { tl: { col: 0.15, row: 0.35 }, ext: { width: 180, height: 70 } })
        worksheet.getCell('D1').font = { name: 'Arial', size: 13, bold: true }
        for (let rowNumber = 1; rowNumber <= 5; rowNumber += 1) {
          worksheet.getRow(rowNumber).height = rowNumber === 1 ? 24 : 17
          worksheet.getCell('D' + rowNumber).alignment = { horizontal: 'center', vertical: 'middle' }
        }
        worksheet.getRow(6).height = 8
        for (let column = 1; column <= columns.length; column += 1) {
          worksheet.getCell(6, column).border = { bottom: { style: 'medium', color: { argb: 'FF222222' } } }
        }

        const metadata = [
          ['Pusat Riset', centerName || '—'],
          ['Nomor Urut Proposal', proposal?.contract_number || '—'],
          ['Nama Ketua Tim Periset', researcher?.name || proposal?.researcher_name || '—'],
          ['Kontak', researcher?.phone || 'Belum diisi'],
        ]
        metadata.forEach(([label, value], index) => {
          const rowNumber = index + 8
          worksheet.mergeCells('A' + rowNumber + ':B' + rowNumber)
          worksheet.mergeCells('D' + rowNumber + ':' + RPD_LAST + rowNumber)
          worksheet.getCell('A' + rowNumber).value = label
          worksheet.getCell('C' + rowNumber).value = ':'
          worksheet.getCell('D' + rowNumber).value = value
          worksheet.getRow(rowNumber).height = 18
          worksheet.getCell('A' + rowNumber).font = { name: 'Arial', size: 9 }
          worksheet.getCell('C' + rowNumber).font = { name: 'Arial', size: 9 }
          worksheet.getCell('D' + rowNumber).font = { name: 'Arial', size: 9 }
        })

        const headerRowNumber = 13
        const headerRow = worksheet.getRow(headerRowNumber)
        columns.forEach(({ header }, index) => {
          const cell = headerRow.getCell(index + 1)
          cell.value = header
          cell.font = { name: 'Arial', size: 8, bold: true }
          cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
          cell.border = { top: border, right: border, bottom: border, left: border }
        })
        headerRow.height = 36

        const rows = rowsByRequest.get(request.id)
        const outputRows = rows.map(row => isHps ? { ...row, ...rpdHpsItemAmounts(row) } : row)
        for (const itemRow of outputRows) {
          const rowValues = [
            itemRow.item_number,
            itemRow.item_name,
            '',
            itemRow.technical_specification,
            itemRow.brand_type,
            itemRow.justification,
            itemRow.output_description || (itemRow.output_image_path ? '' : '—'),
            itemRow.quantity,
            itemRow.unit,
            isHps ? itemRow.hps_unit_price : itemRow.estimated_unit_price,
            isHps ? itemRow.hps_total : itemRow.estimated_total,
            itemRow.receiving_location,
            itemRow.reference_url ? { text: itemRow.reference_url, hyperlink: itemRow.reference_url } : '—',
          ]
          const excelRow = worksheet.addRow(rowValues)
          const rowNumber = excelRow.number
          const lineCount = Math.max(
            1,
            ...[itemRow.item_name, itemRow.technical_specification, itemRow.brand_type, itemRow.justification,
              itemRow.output_description, itemRow.receiving_location, itemRow.reference_url].map((value, index) =>
              String(value ?? '').split(/\r?\n/).reduce((total, line) =>
                total + Math.max(1, Math.ceil(line.length / [20, 28, 16, 25, 25, 22, 25][index])), 0)),
          )
          // Sketsa keluaran diletakkan di bawah teks keluaran pada sel yang sama.
          const outputTextHeight = itemRow.output_description
            ? String(itemRow.output_description).split(/\r?\n/).reduce((total, line) => total + Math.max(1, Math.ceil(line.length / 25)), 0) * 12 + 6
            : 0
          excelRow.height = itemRow.output_image_path
            ? Math.min(260, Math.max(92, lineCount * 12 + 12, outputTextHeight + 90))
            : Math.min(180, Math.max(92, lineCount * 12 + 12))
          const centered = [1, RPD_COL.quantity, RPD_COL.unit, RPD_COL.price, RPD_COL.total]
          excelRow.eachCell({ includeEmpty: true }, cell => {
            cell.font = { name: 'Arial', size: 8, color: cell.col === RPD_COL.link && itemRow.reference_url ? { argb: 'FF0563C1' } : { argb: 'FF111111' } }
            cell.alignment = { horizontal: centered.includes(cell.col) ? 'center' : 'left',
              vertical: cell.col === RPD_COL.output && itemRow.output_image_path ? 'top' : 'middle', wrapText: true }
            cell.border = { top: border, right: border, bottom: border, left: border }
          })
          excelRow.getCell(RPD_COL.link).font = { name: 'Arial', size: 8, color: { argb: 'FF0563C1' }, underline: true }

          if (itemRow.output_image_path) {
            try {
              const imageUrl = await api.getRpdImageUrl(itemRow.output_image_path)
              const image = await rasterizeImage(imageUrl, 320, 240)
              const imageId = workbook.addImage({ base64: image.dataUrl, extension: 'png' })
              const rowPx = excelRow.height * 4 / 3
              const topPx = outputTextHeight * 4 / 3
              const scale = Math.min(1, 160 / image.width, (rowPx - topPx - 8) / image.height)
              const width = image.width * scale
              const height = image.height * scale
              worksheet.addImage(imageId, {
                tl: { col: RPD_COL.output - 1 + 0.04, row: rowNumber - 1 + (topPx + 4) / rowPx },
                ext: { width, height },
              })
            } catch (err) {
              throw new Error('Sketsa keluaran "' + itemRow.item_name + '" gagal dimuat: ' + err.message)
            }
          }

          if (itemRow.image_path) {
            try {
              const imageUrl = await api.getRpdImageUrl(itemRow.image_path)
              const image = await rasterizeImage(imageUrl, 320, 240)
              const imageId = workbook.addImage({ base64: image.dataUrl, extension: 'png' })
              const scale = Math.min(1, 130 / image.width, 98 / image.height)
              const width = image.width * scale
              const height = image.height * scale
              worksheet.addImage(imageId, {
                tl: { col: RPD_COL.image - 1 + (140 - width) / 140 / 2, row: rowNumber - 1 + (excelRow.height * 4 / 3 - height) / (excelRow.height * 4 / 3) / 2 },
                ext: { width, height },
              })
            } catch (err) {
              throw new Error('Gambar barang "' + itemRow.item_name + '" gagal dimuat: ' + err.message)
            }
          }
        }
        const total = Math.round(outputRows.reduce((sum, row) =>
          sum + (isHps ? row.hps_total : row.estimated_total), 0) * 100) / 100
        if (!Number.isFinite(total) || total > Number.MAX_SAFE_INTEGER) {
          throw new Error((isHps ? 'Total HPS' : 'Total perkiraan harga RPD') + ' melebihi batas nilai yang didukung.')
        }
        const adminFee = isHps ? null : rpdAdminFeeFor(state.rpdAdminFees, request.id)
        // Biaya admin pembelian (opsional) tampil di bawah Total, lalu Total + Biaya Admin.
        const summaryRows = [['Total', total], ...(adminFee ? [['Biaya Admin', adminFee], ['Total + Biaya Admin', total + adminFee]] : [])]
        for (const [label, value] of summaryRows) {
          const values = columns.map(() => '')
          values[RPD_COL.price - 1] = label
          values[RPD_COL.total - 1] = value
          const summaryRow = worksheet.addRow(values)
          summaryRow.height = 22
          for (const column of [RPD_COL.price, RPD_COL.total]) {
            const cell = summaryRow.getCell(column)
            cell.font = { name: 'Arial', size: 9, bold: true }
            cell.alignment = { horizontal: column === RPD_COL.price ? 'left' : 'right', vertical: 'middle' }
            cell.border = { top: border, right: border, bottom: border, left: border }
          }
        }
        worksheet.getColumn(RPD_COL.price).numFmt = '#,##0.00'
        worksheet.getColumn(RPD_COL.total).numFmt = isHps ? '#,##0.00' : '#,##0'
        worksheet.autoFilter = { from: 'A13', to: RPD_LAST + '13' }
        if (!isHps) {
          // Same layout as the printed RPD: approver on the left (A–E), proposer on the right (the last five columns).
          const { place, date, approver, proposer, electronicSignature } = rpdSignatures({ request, researcher, proposal, center })
          const lines = [
            ['', (place || '..........') + ', ' + date],
            [approver.role, proposer.role],
            [approver.title, ''],
            ['', '', 'space'], ['', ''], ['', ''],
            [approver.name || '(....................................)', proposer.name || '(....................................)', 'name'],
            ...(approver.rank ? [[approver.rank, '']] : []),
            ['NIP. ' + (approver.nip || '....................'), 'NIP. ' + (proposer.nip || '....................')],
          ]
          worksheet.addRow([])
          let spaceRow = null
          for (const [left, right, kind] of lines) {
            const row = worksheet.addRow([])
            if (kind === 'space') spaceRow = row.number
            row.height = left || right ? 16 : 20
            for (const [range, value] of [['A' + row.number + ':E' + row.number, left], [String.fromCharCode(64 + columns.length - 4) + row.number + ':' + RPD_LAST + row.number, right]]) {
              worksheet.mergeCells(range)
              const cell = worksheet.getCell(range.split(':')[0])
              cell.value = value
              cell.font = { name: 'Arial', size: 10, underline: kind === 'name' && Boolean(value) }
              cell.alignment = { horizontal: 'center', vertical: 'middle' }
            }
          }
          if (electronicSignature && spaceRow) {
            if (tteId === null) {
              const tte = await rasterizeImage(TTE_IMAGE, 313, 60)
              tteId = workbook.addImage({ base64: tte.dataUrl, extension: 'png' })
            }
            // Tiga baris kosong setinggi 20 pt (80 px); tanda 160 × 31 px di tengah kolom A–E dan lima kolom terakhir.
            for (const first of [0, columns.length - 5]) {
              worksheet.addImage(tteId, { tl: { ...excelCenteredAnchor(columns, first, 5, 160),
                nativeRow: spaceRow - 1, nativeRowOff: Math.round(24 * EMU_PER_PIXEL) }, ext: { width: 160, height: 31 } })
            }
          }
        }
        worksheet.pageSetup.printArea = 'A1:' + RPD_LAST + worksheet.lastRow.number
      }

      const buffer = await workbook.xlsx.writeBuffer()
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = (isHps ? 'HPS_RPD_' : 'Form_RPD_') + new Date().toISOString().slice(0, 10) + '.xlsx'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast.success(isHps ? 'HPS RPD berhasil diekspor ke Excel.' : 'Data RPD berhasil diekspor ke Excel.')
    } catch (err) {
      toast.error((isHps ? 'Gagal mengekspor HPS: ' : 'Gagal mengekspor Excel: ') + err.message)
    } finally {
      if (isHps) setExportingHps(false)
      else setExporting(false)
    }
  }

  async function downloadImportTemplate() {
    try {
      const workbook = new ExcelJS.Workbook()
      workbook.creator = 'DFRI'
      const guide = workbook.addWorksheet('Petunjuk')
      guide.columns = [{ width: 110 }]
      guide.addRows([
        ['Petunjuk Template Import RPD'],
        ['Isi satu barang pada setiap baris di sheet Data Barang. Jangan mengubah judul kolom.'],
        ['Kolom Nama Barang, Spesifikasi Teknis, Merek dan Tipe, Justifikasi, Jumlah, Satuan, dan Harga wajib diisi.'],
        ['Asal Barang otomatis Dalam negeri / e-commerce jika kosong. Pilih Luar negeri bila sesuai untuk perhitungan HPS.'],
        ['Gambar bersifat opsional. Sisipkan gambar ke kolom Gambar Barang pada baris barang yang sesuai.'],
        ['Lokasi penerimaan dipilih satu kali pada form aplikasi sebelum impor, bukan di file Excel.'],
        ['Gambar diperkecil otomatis saat disimpan; ukuran hasil setiap gambar harus maksimal 5 MB.'],
      ])
      guide.getRow(1).font = { bold: true, size: 14 }
      guide.getColumn(1).alignment = { wrapText: true, vertical: 'middle' }
      guide.eachRow(row => { row.height = 30 })

      const worksheet = workbook.addWorksheet('Data Barang', { views: [{ state: 'frozen', ySplit: 1 }] })
      const widths = [6, 24, 20, 32, 20, 34, 12, 14, 22, 26, 34]
      worksheet.columns = RPD_IMPORT_HEADERS.map((header, index) => ({ header, width: widths[index] }))
      const border = { style: 'thin', color: { argb: 'FF9CA3AF' } }
      worksheet.getRow(1).height = 36
      worksheet.getRow(1).eachCell(cell => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } }
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
        cell.border = { top: border, right: border, bottom: border, left: border }
      })
      worksheet.getColumn(9).numFmt = '#,##0'
      for (let rowNumber = 2; rowNumber <= 101; rowNumber += 1) {
        worksheet.getRow(rowNumber).height = 72
        worksheet.getCell(rowNumber, 10).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: ['"Dalam negeri / e-commerce,Luar negeri"'],
          showErrorMessage: true,
          errorTitle: 'Asal barang tidak valid',
          error: 'Pilih Dalam negeri / e-commerce atau Luar negeri.',
        }
      }

      const buffer = await workbook.xlsx.writeBuffer()
      const url = URL.createObjectURL(new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'Template_Import_RPD.xlsx'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      toast.error('Gagal mengunduh template import: ' + err.message)
    }
  }

  function requestRpdImport() {
    const hasExistingData = items.some(item =>
      item.file || item.image_path || item.output_file || item.output_image_path ||
      [item.item_name, item.output_description, item.technical_specification, item.brand_type, item.justification,
        item.unit, item.estimated_unit_price, item.reference_url].some(value => String(value ?? '').trim()))
    if (hasExistingData && !window.confirm('Impor Excel akan mengganti seluruh daftar barang yang sedang diedit. Lanjutkan?')) return
    rpdImportInput.current?.click()
  }

  async function importRpdExcel(event) {
    const file = event.target.files?.[0]
    if (!file) return
    if (importing || saving) {
      event.target.value = ''
      return
    }
    setImporting(true)
    setImportChoice(null)
    try {
      const workbook = new ExcelJS.Workbook()
      await workbook.xlsx.load(await file.arrayBuffer())
      const sheets = findRpdImportSheets(workbook)
      if (!sheets.length) throw new Error('Tidak ada sheet dengan kolom nama barang serta jumlah atau harga satuan.')
      const sheet = preferredRpdImportSheet(sheets)
      if (sheet) await applyRpdImport(workbook, sheet)
      else setImportChoice({ workbook, sheets, sheetId: '' })
    } catch (err) {
      toast.error('Gagal mengimpor Excel: ' + err.message)
    } finally {
      setImporting(false)
      event.target.value = ''
    }
  }

  async function applyRpdImport(workbook, sheet) {
    const { items: parsedItems, images, missingFields, fractionalPrices, pricesFromUnit } = readRpdImportSheet(sheet, receivingLocation || undefined)
    const importedFiles = new Map()
    for (const [rowNumber, image] of images) {
      importedFiles.set(rowNumber, await excelImageToFile(workbook, image))
    }
    setItems(parsedItems.map(({ source_row: sourceRow, ...values }) =>
      ({ ...createItem(values), origin: values.origin, file: importedFiles.get(sourceRow) ?? null })))
    toast.success(
      'Sheet "' + sheet.worksheet.name + '": ' + parsedItems.length + ' barang dan ' + images.size + ' gambar berhasil diimpor.' +
      (pricesFromUnit ? ' ' + pricesFromUnit + ' perkiraan harga satuan disalin dari angka di kolom Satuan.' : '') +
      (missingFields.length ? ' Lengkapi: ' + missingFields.join(', ') + '.' : '') +
      (fractionalPrices ? ' Ubah ' + fractionalPrices + ' harga satuan ke rupiah bulat sebelum menyimpan.' : ''),
    )
  }

  async function importSelectedRpdSheet() {
    if (importing || saving || !importChoice) return
    const { workbook, sheets, sheetId } = importChoice
    const sheet = sheets.find(candidate => String(candidate.worksheet.id) === sheetId)
    if (!sheet) return
    setImporting(true)
    try {
      await applyRpdImport(workbook, sheet)
      setImportChoice(null)
    } catch (err) {
      toast.error('Gagal mengimpor Excel: ' + err.message)
    } finally {
      setImporting(false)
    }
  }

  async function updateContact(event) {
    event.preventDefault()
    if (contactSaving || saving) return
    setContactSaving(true)
    try {
      await write(client => client.updateRpdContact(state, { phone: contact, nip }))
      toast.success('Kontak dan NIP periset disimpan.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setContactSaving(false)
    }
  }

  async function submit(event, status) {
    event.preventDefault()
    if (saving || importing) return
    setError('')
    let normalized
    try {
      normalized = normalizeRpdItems(items, receivingLocation || undefined)
    } catch (err) {
      setError(err.message)
      return
    }
    const uploaded = []
    const oldPaths = (editing?.items ?? []).flatMap(item => [item.image_path, item.output_image_path]).filter(Boolean)
    const researcherId = managerView ? Number(selectedResearcherId) : ownResearcher.id
    let savedItems = normalized
    try {
      await write(async client => {
        savedItems = await Promise.all(normalized.map(async (item, index) => {
          const { file, output_file: outputFile } = items[index]
          const imagePath = file ? await client.uploadRpdImage(state, file, researcherId) : item.image_path
          if (file) uploaded.push(imagePath)
          const outputImagePath = outputFile ? await client.uploadRpdImage(state, outputFile, researcherId) : item.output_image_path
          if (outputFile) uploaded.push(outputImagePath)
          const saved = { ...item, image_path: imagePath }
          if (outputImagePath) saved.output_image_path = outputImagePath
          return saved
        }))
        await client.saveRpdRequest(state, { items: savedItems, status, researcher_id: researcherId }, editingId === 'new' ? null : editingId)
      })
      const currentPaths = new Set(savedItems.flatMap(item => [item.image_path, item.output_image_path]).filter(Boolean))
      for (const path of oldPaths.filter(oldPath => !currentPaths.has(oldPath))) {
        try {
          await api.removeRpdImage(state, path)
        } catch (err) {
          toast.error('Ajuan tersimpan, tetapi gambar lama gagal dibersihkan: ' + err.message)
        }
      }
      toast.success(status === 'DRAFT' ? 'Draf RPD disimpan.' : 'Ajuan RPD dikirim untuk verifikasi.')
      cancelEdit()
    } catch (err) {
      for (const path of uploaded) {
        try {
          await api.removeRpdImage(state, path)
        } catch (cleanupError) {
          toast.error('Gagal membersihkan unggahan sementara: ' + cleanupError.message)
        }
      }
      setError(err.message)
      toast.error(err.message)
    }
  }

  async function deleteDraft(request) {
    if (!window.confirm('Hapus draf RPD ini?')) return
    try {
      await write(client => client.deleteRpdRequest(state, request.id))
      const imagePaths = request.items.flatMap(item => [item.image_path, item.output_image_path]).filter(Boolean)
      for (const path of imagePaths) {
        try {
          await api.removeRpdImage(state, path)
        } catch (err) {
          toast.error('Draf dihapus, tetapi gambar gagal dibersihkan: ' + err.message)
        }
      }
      toast.success('Draf RPD dihapus.')
    } catch (err) {
      toast.error(err.message)
    }
  }

  if (researcherView && (!ownResearcher || !proposal)) return <>
    <header className="page-heading"><div><h1>Data RPD Periset</h1><p>Akun periset belum ditautkan ke data periset dan proposal.</p></div></header>
    <p className="error" role="alert">Hubungi operator/admin untuk menautkan akun periset ke data periset.</p>
  </>

  return <div className="rpd-page">
    <header className="page-heading"><div><h1>Data RPD Periset</h1><p>{managerView || researcherView ? 'Rencana Penarikan Dana · Kelola daftar barang dan pantau verifikasi ajuan.' : isKapus(state.role) ? 'Rencana Penarikan Dana · Tandai barang dan verifikasi ajuan RPD periset pusat riset Anda.' : 'Rencana Penarikan Dana · Lihat dan ekspor ajuan RPD periset (hanya baca).'}</p></div>
      <div className="rpd-page-actions">
        <button type="button" className="button" onClick={printPdf} disabled={!printRequestDetails.length || printing}>
          <Printer size={16} /> {printing ? 'Menyiapkan PDF…' : 'Ekspor PDF Terpilih (' + printRequestDetails.length + ')'}
        </button>
        <button type="button" className="button" onClick={() => exportExcel()} disabled={!requests.length || exporting || exportingHps}>
          <FileSpreadsheet size={16} /> {exporting ? 'Mengekspor…' : 'Ekspor Excel'}
        </button>
        <button type="button" className="button" onClick={() => exportExcel(true)} disabled={!printRequestDetails.length || exporting || exportingHps}>
          <FileSpreadsheet size={16} /> {exportingHps ? 'Mengekspor HPS…' : 'Ekspor HPS Terpilih'}
        </button>
        {(researcherView || managerView) && !editingId &&
          <button type="button" className="button primary" onClick={() => startEdit()} disabled={managerView && !filterResearcherId}>
            <Plus size={16} /> Buat Ajuan RPD
          </button>}
      </div>
    </header>
    {browseView && <section className="card rpd-researcher-filter">
      <Field label="Cari periset">
        <input type="search" value={researcherSearch} placeholder="Nama, nomor proposal, atau pusat riset"
          disabled={editingId !== null} onChange={event => setResearcherSearch(event.target.value)} />
      </Field>
      <Field label="Pilih periset">
        <select value={filterResearcherId} disabled={editingId !== null} onChange={event => {
          setFilterResearcherId(event.target.value)
          setSelectedPdfRequestIds([])
        }}>
          <option value="">Pilih periset untuk melihat ajuan RPD</option>
          {filterResearchers.map(row => <option key={row.id} value={row.id}>{researcherLabels.get(row.id)}</option>)}
          {filterResearchers.length === 0 && <option value="" disabled>Tidak ada periset yang cocok</option>}
        </select>
      </Field>
    </section>}
    {researcherView && <section className="card rpd-profile">
        <div><h2>Data Proposal dan Periset</h2><dl className="rpd-header-data">
          <div><dt>Pusat Riset</dt><dd>{centerName || '—'}</dd></div>
          <div><dt>Nomor Urut Proposal</dt><dd>{proposal?.contract_number || '—'}</dd></div>
          <div><dt>Nama Ketua Tim Periset</dt><dd>{ownResearcher.name}</dd></div>
          <div><dt>Kontak</dt><dd>{contact || 'Belum diisi'}</dd></div>
        </dl></div>
        <form className="rpd-contact-form" onSubmit={updateContact}>
          <Field label="Kontak periset"><input value={contact} onChange={event => setContact(event.target.value)} minLength="3" maxLength="40" required /></Field>
          <Field label="NIP Ketua Tim (untuk TTD Pengusul)"><input value={nip} onChange={event => setNip(event.target.value)} inputMode="numeric" pattern="[0-9 ]{8,40}" maxLength={40} /></Field>
          <button className="button" type="submit" disabled={saving || contactSaving}>{contactSaving ? 'Menyimpan…' : 'Simpan Kontak & NIP'}</button>
        </form>
        {ownSignatures.missing.length > 0 && <p className="purchase-warning" role="status">Blok tanda tangan RPD belum lengkap: {ownSignatures.missing.join(', ')}. NIP Ketua Tim bisa diisi di sini; data Kepala Pusat Riset dan kota diisi operator di Daftar Proposal → Kelola Pusat Riset.</p>}
      </section>}
    {editingId !== null && <section className="card rpd-editor">
        <h2>{editing ? 'Edit Ajuan RPD' : 'Buat Ajuan RPD'}</h2>
        <p>Isi semua data barang. Perkiraan harga total dihitung otomatis dari jumlah × harga satuan.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <form onSubmit={event => submit(event, 'PENDING')} aria-busy={saving || importing}>
          <Field label="Lokasi Penerimaan Barang (semua barang)">
            <select value={receivingLocation} disabled={saving || importing} onChange={event => setReceivingLocation(event.target.value)}>
              <option value="">Isi lokasi per barang</option>
              {RPD_RECEIVING_LOCATIONS.map(location => <option key={location} value={location}>{location}</option>)}
            </select>
          </Field>
          <div className="actions">
            <button type="button" className="button" onClick={downloadImportTemplate} disabled={saving || importing}>
              <Download size={15} /> Unduh Template Import
            </button>
            <button type="button" className="button" onClick={requestRpdImport} disabled={saving || importing}>
              <Upload size={15} /> {importing ? 'Mengimpor Excel…' : 'Import dari Excel'}
            </button>
            <input
              ref={rpdImportInput}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              hidden
              onChange={importRpdExcel}
            />
          </div>
          {importChoice && <div className="actions">
            <Field label="Pilih sheet Excel">
              <select value={importChoice.sheetId} disabled={saving || importing} onChange={event => {
                const sheetId = event.target.value
                setImportChoice(current => ({ ...current, sheetId }))
              }}>
                <option value="">Pilih sheet</option>
                {importChoice.sheets.map(({ worksheet }) =>
                  <option key={worksheet.id} value={worksheet.id}>{worksheet.name}</option>)}
              </select>
            </Field>
            <button type="button" className="button" disabled={saving || importing || !importChoice.sheetId} onClick={importSelectedRpdSheet}>
              <Upload size={15} /> Impor Sheet
            </button>
            <button type="button" className="button" disabled={saving || importing} onClick={() => setImportChoice(null)}>Batal Impor</button>
          </div>}
          <p>Template bersifat opsional. Anda dapat memakai workbook sendiri dengan kolom nama barang serta jumlah atau harga satuan.</p>
          <p>Gambar ikut diimpor jika disisipkan pada kolom Gambar Barang di baris yang sama; gambar yang tidak tertanam bisa ditambahkan manual.</p>
          {managerView && <>
            <Field label="Periset">
              <select value={selectedResearcherId} required disabled={saving || Boolean(editing)} onChange={event => {
                setSelectedResearcherId(event.target.value)
                setFilterResearcherId(event.target.value)
                setSelectedPdfRequestIds([])
              }}>
                <option value="">Pilih periset</option>
                {managedResearchers.map(row => <option key={row.id} value={row.id}>{researcherLabels.get(row.id)}</option>)}
              </select>
            </Field>
            {selectedResearcher && <dl className="rpd-header-data">
              <div><dt>Pusat Riset</dt><dd>{editorCenter || '—'}</dd></div>
              <div><dt>Nomor Urut Proposal</dt><dd>{editorProposal?.contract_number || '—'}</dd></div>
              <div><dt>Nama Ketua Tim Periset</dt><dd>{selectedResearcher.name}</dd></div>
              <div><dt>Kontak</dt><dd>{selectedResearcher.phone || 'Belum diisi'}</dd></div>
            </dl>}
          </>}
          {items.map((item, index) => <section className="rpd-item-editor" key={item.item_id}>
            <div className="card-title"><h3>Barang {index + 1}</h3>
              <button type="button" className="button danger-text" disabled={items.length === 1 || saving || importing} onClick={() => setItems(current => current.filter(row => row.item_id !== item.item_id))}><Trash2 size={15} /> Hapus Barang</button>
            </div>
            <div className="rpd-form-grid">
              <Field label="Nama Barang"><input value={item.item_name} maxLength="200" required onChange={event => updateItem(item.item_id, { item_name: event.target.value })} /></Field>
              <Field label="Asal Barang untuk HPS">
                <select value={item.origin} required disabled={saving || importing} onChange={event => updateItem(item.item_id, { origin: event.target.value })}>
                  <option value="" disabled>Pilih asal barang</option>
                  {Object.entries(RPD_HPS_ORIGINS).map(([origin, option]) =>
                    <option key={origin} value={origin}>{option.label} (×{option.factor.toLocaleString('id-ID')})</option>)}
                </select>
                <small>Dipakai hanya pada ekspor HPS; harga pada RPD tidak berubah.</small>
              </Field>
              <Field label="Gambar Barang (JPG/PNG/WebP, diperkecil otomatis)">
                <input type="file" accept="image/jpeg,image/png,image/webp" disabled={saving || importing} onChange={event => {
                  const file = event.target.files?.[0]
                  if (file && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > MAX_IMAGE_INPUT_BYTES)) {
                    toast.error('Gambar harus JPG, PNG, atau WebP dan maksimal 30 MB. Foto besar diperkecil otomatis sebelum diunggah.')
                    event.target.value = ''
                    return
                  }
                  updateItem(item.item_id, { file: file ?? null, image_path: file ? null : item.image_path })
                }} />
                {item.file && <small>Dipilih: {item.file.name}</small>}
                {!item.file && item.image_path && <small>Gambar tersimpan tersedia.</small>}
              </Field>
              <Field label="Spesifikasi Teknis"><textarea value={item.technical_specification} maxLength="2000" required onChange={event => updateItem(item.item_id, { technical_specification: event.target.value })} /></Field>
              <Field label="Merek dan Tipe"><input value={item.brand_type} maxLength="200" required onChange={event => updateItem(item.item_id, { brand_type: event.target.value })} /></Field>
              <Field label="Justifikasi/Urgensi Kebutuhan"><textarea value={item.justification} maxLength="2000" required onChange={event => updateItem(item.item_id, { justification: event.target.value })} /></Field>
              <Field label="Keluaran / Peruntukan Barang (opsional)">
                <textarea value={item.output_description} maxLength="2000" placeholder="Contoh: dipasang pada bagian sirip roket RX-450 sebagai aktuator kendali; hasil akhirnya purwarupa roket yang diuji terbang."
                  onChange={event => updateItem(item.item_id, { output_description: event.target.value })} />
                <small>Tuliskan untuk apa barang ini dipakai dalam hasil akhir penelitian.</small>
              </Field>
              <Field label="Foto Sketsa Peruntukan (opsional, JPG/PNG/WebP)">
                <input type="file" accept="image/jpeg,image/png,image/webp" disabled={saving || importing} onChange={event => {
                  const file = event.target.files?.[0]
                  if (file && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > MAX_IMAGE_INPUT_BYTES)) {
                    toast.error('Sketsa harus JPG, PNG, atau WebP dan maksimal 30 MB. Foto besar diperkecil otomatis sebelum diunggah.')
                    event.target.value = ''
                    return
                  }
                  updateItem(item.item_id, { output_file: file ?? null, output_image_path: file ? null : item.output_image_path })
                }} />
                {item.output_file && <small>Dipilih: {item.output_file.name}</small>}
                {!item.output_file && item.output_image_path && <small>Sketsa tersimpan tersedia. <button type="button" className="link-button" disabled={saving || importing}
                  onClick={() => updateItem(item.item_id, { output_image_path: null })}>Hapus sketsa</button></small>}
                <small>Misalnya sketsa posisi barang pada rangkaian atau purwarupa hasil penelitian.</small>
              </Field>
              {!receivingLocation && <Field label="Lokasi Penerimaan Barang">
                <input value={item.receiving_location} maxLength="500" required onChange={event => updateItem(item.item_id, { receiving_location: event.target.value })} />
              </Field>}
              <div className="rpd-form-inline">
                <Field label="Jumlah"><input type="number" min="0.001" step="any" value={item.quantity} required onChange={event => updateItem(item.item_id, { quantity: event.target.value })} /></Field>
                <Field label="Satuan"><input value={item.unit} maxLength="40" required onChange={event => updateItem(item.item_id, { unit: event.target.value })} /></Field>
                <Field label="Perkiraan Harga Satuan (Rp)"><RupiahInput min={1} value={item.estimated_unit_price} required onValueChange={value => updateItem(item.item_id, { estimated_unit_price: value })} /></Field>
                <Field label="Perkiraan Harga Total"><output>{rupiah(Math.round(Number(item.quantity) * Number(item.estimated_unit_price) || 0))}</output></Field>
              </div>
              <Field label="Link Referensi Barang (opsional)"><input type="url" maxLength="2000" value={item.reference_url} placeholder="https://" onChange={event => updateItem(item.item_id, { reference_url: event.target.value })} /></Field>
            </div>
          </section>)}
          <div className="rpd-estimated-total"><strong>Total harga estimasi RPD</strong><output>{rupiah(rpdItemsTotal(items))}</output></div>
          <button type="button" className="button" onClick={() => setItems(current => [...current, createItem()])} disabled={saving || importing}><Plus size={15} /> Tambah Barang</button>
          <div className="form-actions">
            <button type="button" className="button" onClick={cancelEdit} disabled={saving || importing}>Batal</button>
            {(!editing || editing.status === 'DRAFT') && <button type="button" className="button" disabled={saving || importing} onClick={event => {
              const form = event.currentTarget.closest('form')
              if (!form.reportValidity()) return
              void submit({ preventDefault() {} }, 'DRAFT')
            }}><Save size={15} /> Simpan Draf</button>}
            <button className="button primary" type="submit" disabled={saving || importing}><Send size={15} />{editing && editing.status !== 'DRAFT' ? 'Simpan Perubahan & Ajukan Ulang' : 'Ajukan untuk Verifikasi'}</button>
          </div>
        </form>
      </section>}
    <section className="rpd-print-area" aria-hidden="true" ref={printArea}>
      {printRequestDetails.map(({ request, researcher, proposal, center, centerName }) => <article className="rpd-print-request" key={request.id}>
        <header className="rpd-print-brand">
          <img src="/kwitanku/brin_logo_official.svg" alt="Logo BRIN" />
          <div>
            <h1>ORGANISASI RISET PENERBANGAN DAN ANTARIKSA</h1>
            <p>Jalan Raya Jakarta-Bogor KM. 46, Cibinong, Jawa Barat 16911</p>
            <p>Telepon/WA: 081110684678 · Surel: orpa@brin.go.id</p>
            <p>Laman: https://www.brin.go.id</p>
          </div>
        </header>
        <dl className="rpd-print-meta">
          <div><dt>Pusat Riset</dt><span aria-hidden="true">:</span><dd>{centerName || '—'}</dd></div>
          <div><dt>Nomor Urut Proposal</dt><span aria-hidden="true">:</span><dd>{proposal?.contract_number || '—'}</dd></div>
          <div><dt>Nama Ketua Tim Periset</dt><span aria-hidden="true">:</span><dd>{researcher?.name || proposal?.researcher_name || '—'}</dd></div>
          <div><dt>Kontak</dt><span aria-hidden="true">:</span><dd>{researcher?.phone || 'Belum diisi'}</dd></div>
        </dl>
        <table className="rpd-print-table">
          <colgroup>{rpdExportColumns.map(({ width, header }) => <col key={header} style={{ width: width / rpdExportTotalWidth * 100 + '%' }} />)}</colgroup>
          <thead><tr>{rpdExportColumns.map(({ header }) => <th key={header}>{header}</th>)}</tr></thead>
          <tbody>{request.items.filter(isRpdItemPurchasable).map((item, index) => <tr key={item.item_id}>
            <td>{index + 1}</td>
            <td>{item.item_name}</td>
            <td><RpdImage api={api} path={item.image_path} /></td>
            <td>{item.technical_specification}</td>
            <td>{item.brand_type}</td>
            <td>{item.justification}</td>
            <td>{item.output_description || (!item.output_image_path && '—')}
              {item.output_image_path && <RpdImage api={api} path={item.output_image_path} alt={'Sketsa peruntukan ' + item.item_name} />}</td>
            <td>{item.quantity}</td>
            <td>{item.unit}</td>
            <td>{rupiah(item.estimated_unit_price)}</td>
            <td>{rupiah(Math.round(Number(item.quantity) * Number(item.estimated_unit_price)))}</td>
            <td>{item.receiving_location}</td>
            <td>{item.reference_url ? <a href={item.reference_url}>{item.reference_url}</a> : '—'}</td>
          </tr>)}          </tbody><tfoot><tr>
            <td colSpan={RPD_COL.price - 1}></td><th scope="row">Total</th><td>{rupiah(rpdPurchasableTotal(request.items))}</td><td colSpan={2}></td>
          </tr>{rpdAdminFeeFor(state.rpdAdminFees, request.id) && <>
            <tr><td colSpan={RPD_COL.price - 1}></td><th scope="row">Biaya Admin</th><td>{rupiah(rpdAdminFeeFor(state.rpdAdminFees, request.id))}</td><td colSpan={2}></td></tr>
            <tr><td colSpan={RPD_COL.price - 1}></td><th scope="row">Total + Biaya Admin</th><td>{rupiah(rpdPurchasableTotal(request.items) + rpdAdminFeeFor(state.rpdAdminFees, request.id))}</td><td colSpan={2}></td></tr>
          </>}</tfoot>
        </table>
        <RpdSignatureBlock signatures={rpdSignatures({ request, researcher, proposal, center })} />
      </article>)}
    </section>
    <section className="rpd-request-list">
      <div className="rpd-request-list-heading">
        <h2>{browseView ? filteredResearcher ? 'Ajuan RPD — ' + filteredResearcher.name : 'Ajuan RPD Periset' : 'Riwayat Ajuan RPD'}</h2>
        {requestDetails.length > 0 && <label className="rpd-pdf-select">
          <input type="checkbox" checked={allVisibleRequestsSelected} onChange={event => selectAllVisiblePdfRequests(event.target.checked)} />
          Pilih semua yang tampil
        </label>}
      </div>
      {browseView && !filterResearcherId
        ? <p className="card empty">Cari lalu pilih periset untuk melihat ajuan RPD-nya.</p>
        : requestDetails.length ? requestDetails.map(({ request, researcher, proposal, centerName }) =>
        <RpdRequestCard key={request.id} request={request} researcher={researcher} proposal={proposal}
          centerName={centerName} api={api} state={state} write={write} saving={saving} researcherView={researcherView}
          managerView={managerView} reviewerView={reviewerView} pdfSelected={selectedPdfRequestIds.includes(request.id)}
          onPdfSelectionChange={updatePdfRequestSelection} onEdit={startEdit} onDelete={deleteDraft} />)
        : <p className="card empty">{browseView ? 'Periset ini belum memiliki ajuan RPD.' : 'Anda belum membuat ajuan RPD.'}</p>}
    </section>
  </div>
}
