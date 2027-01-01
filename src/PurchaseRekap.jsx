import React, { useEffect, useMemo, useRef, useState } from 'react'
import ExcelJS from 'exceljs'
import toast from 'react-hot-toast'
import { CheckCircle2, ExternalLink, FileSpreadsheet, FileText, PackageCheck, PackageX, Plus, Printer, RefreshCcw, RotateCcw, Trash2, Upload } from 'lucide-react'
import { canManagePurchases, isPic, managesResearcher, rupiah } from './demo.mjs'
import {
  PURCHASE_DOCUMENT_TYPES, PURCHASE_STATUSES, PURCHASE_TABS, cancellationsByItem, isCancelledPurchase, maxCancellationNoteLength,
  purchaseCancellationRows, purchaseDocumentAccept, purchaseReferenceUrl, purchaseRows, purchaseSummary, purchaseTabCounts, rpdPurchaseGroups,
} from './purchase-rekap.mjs'
import { researcherCenterOptions, researcherOptionLabels, researchersInCenter } from './researcher-filter.mjs'
import { rpdAdminFeeFor } from './rpd.mjs'
import { paymentLinksByItem, paymentsForRequest, rpdAdminFeeTotal } from './purchase-payments.mjs'
import PurchasePayments from './PurchasePayments.jsx'
import RupiahInput from './RupiahInput.jsx'
import PrintLetterhead from './PrintLetterhead.jsx'
import { PURCHASE_EXPORT_COLUMNS, buildPurchaseWorkbook, purchaseExportData, purchaseExportFileName } from './purchase-export.mjs'
import { rasterizeImage } from './rpd-image.mjs'
import { waitForPrintImages } from './print-ready.mjs'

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

// Dokumen di Google Drive dibuka lewat Edge Function (hak akses aplikasi), dengan tautan Drive untuk akun yang diberi akses ke foldernya.
function DriveDocumentLink({ api, document }) {
  const [opening, setOpening] = useState(false)
  async function open(event) {
    event.preventDefault()
    if (opening) return
    const tab = window.open('', '_blank')
    setOpening(true)
    try {
      const url = URL.createObjectURL(await api.downloadPurchaseDocument(document))
      if (tab) tab.location.href = url
      else {
        // Jendela baru diblokir peramban: unduh berkasnya saja.
        const link = window.document.createElement('a')
        link.href = url
        link.download = document.original_name
        link.click()
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (err) {
      tab?.close()
      toast.error(err.message)
    } finally {
      setOpening(false)
    }
  }
  return <span className="purchase-document-link">
    <a className="text-link" href={document.drive_url ?? '#'} onClick={open} aria-busy={opening}>
      <ExternalLink size={13} aria-hidden="true" /> {opening ? 'Membuka…' : document.original_name}
    </a>
    {document.drive_url && <a className="purchase-drive-link" href={document.drive_url} target="_blank" rel="noreferrer" title="Buka di Google Drive">Drive</a>}
  </span>
}

function PurchaseDocumentLink({ api, document }) {
  if (document.storage_provider === 'drive') return <DriveDocumentLink api={api} document={document} />
  return <StorageDocumentLink api={api} document={document} />
}

function StorageDocumentLink({ api, document }) {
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

function DocumentGroup({ type, label, documents, api, canUpload, canDelete, pendingUpload, onUpload, onDelete }) {
  const [file, setFile] = useState(null)
  const rows = documents.filter(document => document.document_type === type)
  async function upload(event) {
    event.preventDefault()
    if (!file || pendingUpload) return
    const form = event.currentTarget
    if (await onUpload(type, file)) {
      setFile(null)
      form.reset()
    }
  }
  return <div className="purchase-documents">
    <strong><FileText size={14} aria-hidden="true" /> {label ?? PURCHASE_DOCUMENT_TYPES[type]}</strong>
    {rows.length ? <ul>{rows.map(document => <li key={document.id}>
      <PurchaseDocumentLink api={api} document={document} />
      {canDelete(document) && <button type="button" className="button danger-text purchase-document-delete" onClick={() => onDelete(document)} aria-label={'Hapus ' + document.original_name}>Hapus</button>}
    </li>)}</ul> : <small>Belum ada dokumen.</small>}
    {canUpload && <form className="purchase-upload" onSubmit={upload}>
      <input type="file" accept={purchaseDocumentAccept} aria-label={'Pilih file ' + (label ?? PURCHASE_DOCUMENT_TYPES[type])} onChange={event => setFile(event.target.files?.[0] ?? null)} />
      <button className="button" type="submit" disabled={!file || pendingUpload}><Upload size={14} /> Unggah</button>
    </form>}
  </div>
}

// Unggah/hapus dokumen pembelian dengan status tunggu per kartu.
function useDocumentActions({ state, write, saving, purchaseItemId, cancellationId = null }) {
  const [pending, setPending] = useState(false)
  // PIC hanya dapat menghapus dokumen yang diunggahnya sendiri (purchase_documents_pic_delete).
  const canDelete = canManage => document => canManage && (!isPic(state.role) || document.created_by === state.auth.user.id)
  async function upload(type, file) {
    setPending(true)
    try {
      await write(client => client.uploadPurchaseDocument(state, purchaseItemId, type, file, cancellationId))
      toast.success(PURCHASE_DOCUMENT_TYPES[type] + ' berhasil diunggah.')
      return true
    } catch (err) {
      toast.error(err.message)
      return false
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
  return { pending, setPending, canDelete, upload, remove }
}

function ItemDetails({ item, row }) {
  return <dl className="purchase-item-data">
    <div><dt>Jumlah</dt><dd>{item.quantity} {item.unit}</dd></div>
    <div><dt>Merek/Tipe</dt><dd>{item.brand_type || '—'}</dd></div>
    <div><dt>Estimasi Harga</dt><dd>{rupiah(item.estimated_total)}</dd></div>
    <div><dt>Lokasi Penerimaan</dt><dd>{item.receiving_location || '—'}</dd></div>
    <div><dt>Spesifikasi</dt><dd>{item.technical_specification || '—'}</dd></div>
    {row.purchased_at && <div><dt>Dibeli</dt><dd>{dateTime(row.purchased_at)}</dd></div>}
  </dl>
}

function SellerCancelForm({ itemName, disabled, onCancel, onSubmit }) {
  const [note, setNote] = useState('')
  return <form className="purchase-cancel-form" onSubmit={event => { event.preventDefault(); onSubmit(note) }}>
    <strong>Tandai "{itemName}" dibatalkan penjual</strong>
    <p>Barang kembali ke tab <b>Akan Dibeli</b> dengan tanda dibatalkan penjual. Invoice pesanan ini ikut pindah ke tab <b>Dibatalkan Penjual</b>.</p>
    <label className="field"><span>Catatan pembatalan (opsional)</span>
      <textarea value={note} maxLength={maxCancellationNoteLength} placeholder="Contoh: stok habis, toko membatalkan pesanan" onChange={event => setNote(event.target.value)} />
    </label>
    <div className="form-actions">
      <button type="button" className="button" disabled={disabled} onClick={onCancel}>Batal</button>
      <button type="submit" className="button primary" disabled={disabled}><PackageX size={15} /> Simpan Pembatalan</button>
    </div>
  </form>
}

function PurchaseCard({ row, payment, cancellations, cancellationsAvailable, state, documents, api, write, saving, canManage }) {
  const docs = useDocumentActions({ state, write, saving, purchaseItemId: row.id })
  const { pending, setPending } = docs
  const [cancelling, setCancelling] = useState(false)
  const item = row.item_snapshot
  const purchased = row.status === 'SUDAH_DIBELI'
  const cancelled = isCancelledPurchase(row.status)
  const latestCancellation = cancellations[0]
  async function run(action, message) {
    if (pending || saving) return false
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
  const updateStatus = status => run(client => client.updatePurchaseStatus(state, row.id, status),
    status === 'SUDAH_DIBELI' ? 'Barang ditandai sudah dibeli. Unggah invoice di tab Sudah Dibeli.'
      : status === 'DIBATALKAN' ? 'Barang dipindahkan ke Tidak Jadi Dibeli.' : 'Barang dikembalikan ke Akan Dibeli.')
  async function cancelBySeller(note) {
    if (await run(client => client.cancelPurchaseBySeller(state, row.id, note), 'Barang ditandai dibatalkan penjual dan kembali ke Akan Dibeli.')) setCancelling(false)
  }
  return <section className="card purchase-card">
    <div className="purchase-card-heading">
      <div>
        <h2>{item.item_name}</h2>
        <p>{row.researcher?.name ?? 'Periset'} · {row.proposal?.title ?? 'Proposal'}</p>
        {row.requestChanged && <p className="purchase-warning">Ajuan RPD sumber telah berubah setelah snapshot ini dibuat. Periksa ulang sebelum pengadaan.</p>}
      </div>
      <span className="purchase-badges">
        {payment && <span className="status purchase-status purchase-payment-badge">Pembelian {payment.number} · {rupiah(payment.amount)}</span>}
        {latestCancellation && <span className="status purchase-status dibatalkan_penjual">Dibatalkan penjual{cancellations.length > 1 ? ' ' + cancellations.length + '×' : ''}</span>}
        <span className={'status purchase-status ' + row.status.toLowerCase()}>{PURCHASE_STATUSES[row.status] ?? row.status}</span>
      </span>
    </div>
    {latestCancellation && row.status === 'BELUM_DIBELI' && <p className="purchase-cancel-note" role="note">
      Pesanan sebelumnya dibatalkan penjual pada {dateTime(latestCancellation.cancelled_at)}{latestCancellation.note ? ': ' + latestCancellation.note.replace(/[.!?]?$/, '.') : '.'} Barang ini belum dibeli ulang.
    </p>}
    <div><PurchaseImage api={api} path={item.image_path} name={item.item_name} /></div>
    <ItemDetails item={item} row={row} />
    {!purchased && !cancelled && <div>{purchaseReferenceUrl(item.reference_url)
      ? <a className="button" href={purchaseReferenceUrl(item.reference_url)} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /> Buka Link Pembelian</a>
      : <small>Link pembelian tidak tersedia.</small>}</div>}
    {(purchased || documents.length > 0) && <div className="purchase-documents-grid">
      <DocumentGroup type="INVOICE" documents={documents} api={api} canUpload={canManage && purchased} canDelete={docs.canDelete(canManage)} pendingUpload={pending || saving} onUpload={docs.upload} onDelete={docs.remove} />
      <DocumentGroup type="TANDA_TERIMA" documents={documents} api={api} canUpload={canManage && purchased} canDelete={docs.canDelete(canManage)} pendingUpload={pending || saving} onUpload={docs.upload} onDelete={docs.remove} />
    </div>}
    {canManage && cancelling && <SellerCancelForm itemName={item.item_name} disabled={pending || saving} onCancel={() => setCancelling(false)} onSubmit={cancelBySeller} />}
    {canManage && !cancelling && <div className="form-actions">
      {row.status === 'BELUM_DIBELI' && <>
        <button type="button" className="button danger-text" disabled={pending || saving} onClick={() => {
          if (window.confirm('Pindahkan "' + item.item_name + '" ke Tidak Jadi Dibeli? Barang dikeluarkan dari ringkasan aktif, dokumen tetap tersimpan, dan barang dapat dipulihkan.')) void updateStatus('DIBATALKAN')
        }}><Trash2 size={15} /> Tidak Jadi Dibeli</button>
        <button type="button" className="button primary" disabled={pending || saving} onClick={() => updateStatus('SUDAH_DIBELI')}><PackageCheck size={15} /> Tandai Sudah Dibeli</button>
      </>}
      {purchased && <>
        {cancellationsAvailable && <button type="button" className="button danger-text" disabled={pending || saving} onClick={() => setCancelling(true)}><PackageX size={15} /> Dibatalkan Penjual</button>}
        <button type="button" className="button" disabled={pending || saving} onClick={() => updateStatus('BELUM_DIBELI')}><RotateCcw size={15} /> Kembalikan ke Akan Dibeli</button>
      </>}
      {cancelled && <button type="button" className="button primary" disabled={pending || saving} onClick={() => updateStatus('BELUM_DIBELI')}><RotateCcw size={15} /> Pulihkan ke Akan Dibeli</button>}
    </div>}
  </section>
}

const rebuyStatus = { BELUM_DIBELI: 'Menunggu dibeli ulang', SUDAH_DIBELI: 'Sudah dibeli ulang', DIBATALKAN: 'Tidak jadi dibeli' }

function CancellationCard({ cancellation, paymentNumber, state, documents, api, write, saving, canManage }) {
  const { row } = cancellation
  const item = row.item_snapshot
  const docs = useDocumentActions({ state, write, saving, purchaseItemId: row.id, cancellationId: cancellation.id })
  return <section className="card purchase-card">
    <div className="purchase-card-heading">
      <div>
        <h2>{item.item_name}</h2>
        <p>{row.researcher?.name ?? 'Periset'} · {row.proposal?.title ?? 'Proposal'}</p>
      </div>
      <span className="purchase-badges">
        <span className="status purchase-status dibatalkan_penjual">Dibatalkan Penjual</span>
        <span className={'status purchase-status ' + row.status.toLowerCase()}>{rebuyStatus[row.status] ?? PURCHASE_STATUSES[row.status] ?? row.status}</span>
      </span>
    </div>
    <dl className="purchase-item-data">
      <div><dt>Dibatalkan</dt><dd>{dateTime(cancellation.cancelled_at)}</dd></div>
      <div><dt>Dicatat oleh</dt><dd>{cancellation.cancelled_by_name ?? '—'}</dd></div>
      <div><dt>Catatan</dt><dd>{cancellation.note || '—'}</dd></div>
      {cancellation.payment_id != null && <div><dt>Pengembalian saldo</dt><dd>{rupiah(cancellation.refund_amount ?? 0)}{paymentNumber ? ' (Pembelian ' + paymentNumber + ')' : ''}</dd></div>}
      <div><dt>Jumlah</dt><dd>{item.quantity} {item.unit}</dd></div>
      <div><dt>Estimasi Harga</dt><dd>{rupiah(item.estimated_total)}</dd></div>
    </dl>
    <div className="purchase-documents-grid">
      <DocumentGroup type="INVOICE" label="Invoice pesanan yang dibatalkan (opsional)" documents={documents} api={api} canUpload={canManage}
        canDelete={docs.canDelete(canManage)} pendingUpload={docs.pending || saving} onUpload={docs.upload} onDelete={docs.remove} />
      {documents.some(document => document.document_type === 'TANDA_TERIMA') && <DocumentGroup type="TANDA_TERIMA" documents={documents} api={api} canUpload={false}
        canDelete={docs.canDelete(canManage)} pendingUpload={docs.pending || saving} onUpload={docs.upload} onDelete={docs.remove} />}
    </div>
  </section>
}

// Biaya admin yang dikeluarkan untuk belanja satu ajuan RPD (opsional, satu angka per ajuan).
// Di-key dengan ajuan dan nilai tersimpan sehingga isian kembali ke nilai terbaru setelah disimpan.
function AdminFeeCard({ request, state, write, saving, canManage, itemsTotal }) {
  const fee = rpdAdminFeeFor(state.rpdAdminFees, request.id)
  const [value, setValue] = useState(fee ? String(fee) : '')
  const [pending, setPending] = useState(false)
  const editable = canManage && request.status === 'APPROVED'
  const changed = value.replace(/^0+/, '') !== (fee ? String(fee) : '')
  async function save(next) {
    if (pending || saving) return
    setPending(true)
    try {
      const saved = await write(client => client.setRpdAdminFee(state, request.id, next))
      toast.success(saved ? 'Biaya admin RPD #' + request.id + ' disimpan.' : 'Biaya admin RPD #' + request.id + ' dikosongkan.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPending(false)
    }
  }
  return <section className="card purchase-admin-fee" aria-labelledby="purchase-admin-fee-heading">
    <div>
      <h2 id="purchase-admin-fee-heading">Biaya Admin Pembelian</h2>
      <p>Biaya admin yang dikeluarkan untuk belanja RPD #{request.id} (mis. biaya layanan atau ongkos transfer). Kosongkan jika tidak ada. Biaya ini ikut tercetak di PDF dan Excel RPD.</p>
    </div>
    {!state.rpdAdminFeesAvailable
      ? <p className="empty">Biaya admin belum tersedia. Administrator perlu menerapkan migrasi supabase/migrations/202612300007_rpd_admin_fees.sql, lalu muat ulang halaman.</p>
      : <div className="purchase-admin-fee-body">
        {editable ? <form className="purchase-admin-fee-form" onSubmit={event => { event.preventDefault(); void save(value) }}>
          <label className="field"><span>Biaya admin (opsional)</span>
            <RupiahInput value={value} onValueChange={setValue} placeholder="Kosong" disabled={pending || saving} /></label>
          <button type="submit" className="button primary" disabled={!changed || pending || saving}>Simpan</button>
          {fee && <button type="button" className="button" disabled={pending || saving} onClick={() => save('')}>Kosongkan</button>}
        </form> : <p><strong>{fee ? rupiah(fee) : 'Tidak ada biaya admin'}</strong></p>}
        <dl className="purchase-admin-fee-total">
          <div><dt>Total estimasi barang</dt><dd>{rupiah(itemsTotal)}</dd></div>
          <div><dt>Biaya admin</dt><dd>{fee ? rupiah(fee) : '—'}</dd></div>
          <div><dt>Total + Biaya Admin</dt><dd>{rupiah(itemsTotal + (fee ?? 0))}</dd></div>
        </dl>
      </div>}
  </section>
}

const matchesQuery = (row, query) => {
  if (!query.trim()) return true
  const searchable = [row.item_snapshot.item_name, row.item_snapshot.brand_type, row.item_snapshot.technical_specification,
    row.item_snapshot.justification, row.researcher?.name, row.proposal?.title, row.proposal?.contract_number].filter(Boolean).join(' ')
  return searchable.toLocaleLowerCase('id-ID').includes(query.trim().toLocaleLowerCase('id-ID'))
}

const exportColumnClass = { no: 'center', quantity: 'num', unit: 'center', unit_price: 'num', total: 'num' }
const exportTotalWidth = PURCHASE_EXPORT_COLUMNS.reduce((sum, column) => sum + column.width, 0)
const exportLabelSpan = PURCHASE_EXPORT_COLUMNS.findIndex(column => column.key === 'total')

// Area cetak PDF Rekap Pembelian: kop ORPA, data ajuan, tabel barang, total. Tanpa tanda tangan.
function PurchasePrint({ printArea, title, meta, data }) {
  return <section className="rpd-print-area" aria-hidden="true" ref={printArea}>
    <article className="rpd-print-request">
      <PrintLetterhead />
      <h2 className="purchase-print-title">{title}</h2>
      <dl className="rpd-print-meta">
        {meta.map(([label, value]) => <div key={label}><dt>{label}</dt><span aria-hidden="true">:</span><dd>{value}</dd></div>)}
      </dl>
      <table className="rpd-print-table purchase-print-table">
        <colgroup>{PURCHASE_EXPORT_COLUMNS.map(({ key, width }) => <col key={key} style={{ width: width / exportTotalWidth * 100 + '%' }} />)}</colgroup>
        <thead><tr>{PURCHASE_EXPORT_COLUMNS.map(({ key, header }) => <th key={key}>{header}</th>)}</tr></thead>
        <tbody>{data.lines.map(line => <tr key={line.id} className={line.active ? undefined : 'purchase-print-inactive'}>
          {PURCHASE_EXPORT_COLUMNS.map(({ key }) => <td key={key} className={exportColumnClass[key]}>
            {key === 'unit_price' || key === 'total' ? rupiah(line[key]) : line[key] || (key === 'no' ? line.no : '—')}
          </td>)}
        </tr>)}</tbody>
        <tfoot>{data.summary.map(({ label, value }) => <tr key={label}>
          <th scope="row" colSpan={exportLabelSpan} className="num">{label}</th>
          <td className="num">{rupiah(value)}</td>
          <td colSpan={PURCHASE_EXPORT_COLUMNS.length - exportLabelSpan - 1}></td>
        </tr>)}</tfoot>
      </table>
      {/* Diisi saat Cetak PDF ditekan. */}
      <p className="purchase-print-printed" data-printed-at=""></p>
    </article>
  </section>
}

const emptyTabText = {
  BELUM_DIBELI: 'Tidak ada barang yang menunggu dibeli.',
  SUDAH_DIBELI: 'Belum ada barang yang ditandai sudah dibeli.',
  DIBATALKAN_PENJUAL: 'Belum ada pesanan yang dibatalkan penjual.',
  DIBATALKAN: 'Tidak ada barang yang tidak jadi dibeli.',
}

export default function PurchaseRekap({ state, api, write, saving }) {
  const canManage = canManagePurchases(state.role)
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState('BELUM_DIBELI')
  const [centerId, setCenterId] = useState('')
  const [researcherId, setResearcherId] = useState('')
  const [requestId, setRequestId] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [printing, setPrinting] = useState(false)
  const printArea = useRef(null)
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
  const cancellationsAvailable = state.purchaseCancellationsAvailable === true
  const cancellations = useMemo(() => purchaseCancellationRows(state.purchaseCancellations ?? [], rows), [state.purchaseCancellations, rows])
  const cancellationsForItem = useMemo(() => cancellationsByItem(cancellations), [cancellations])
  const missing = selectedGroup?.missing ?? 0
  const summary = purchaseSummary(rows)
  const counts = purchaseTabCounts(rows, cancellations)
  const tabRows = rows.filter(row => (tab === 'DIBATALKAN' ? isCancelledPurchase(row.status) : row.status === tab) && matchesQuery(row, query))
  const tabCancellations = cancellations.filter(cancellation => matchesQuery(cancellation.row, query))
  const documentsFor = purchaseId => state.purchaseDocuments.filter(document => document.purchase_item_id === purchaseId && document.cancellation_id == null)
  const documentsForCancellation = cancellationId => state.purchaseDocuments.filter(document => document.cancellation_id === cancellationId)
  const shown = tab === 'DIBATALKAN_PENJUAL' ? tabCancellations.length : tabRows.length
  const exportData = selectedGroup ? purchaseExportData({ rows, cancellations, documents: state.purchaseDocuments,
    adminFee: rpdAdminFeeTotal(state, selectedGroup.request.id) }) : null
  const requestPayments = selectedGroup ? paymentsForRequest(state.purchasePayments, selectedGroup.request.id) : []
  const paymentNumbers = new Map(requestPayments.map(payment => [payment.id, payment.number]))
  const paymentLinks = paymentLinksByItem(state.purchasePaymentItems)
  const paymentFor = rowId => {
    const link = paymentLinks.get(rowId)
    return link && paymentNumbers.has(link.payment_id) ? { number: paymentNumbers.get(link.payment_id), amount: link.amount } : null
  }
  // Biaya admin per ajuan (lama) hanya ditampilkan sebelum ada pembayaran, atau bila tabel pembayaran belum ada.
  const showLegacyAdminFee = selectedGroup && (!state.purchasePaymentsAvailable
    || (!requestPayments.length && rpdAdminFeeFor(state.rpdAdminFees, selectedGroup.request.id) !== null))
  const exportProposal = selectedGroup && state.proposals.find(row => row.id === selectedGroup.request.proposal_id)
  const exportCenter = selectedResearcher && (state.centers ?? []).find(row => row.id === selectedResearcher.pusat_riset_id)
  const exportDate = selectedGroup && (selectedGroup.request.submitted_at ?? selectedGroup.request.updated_at)
  const exportTitle = selectedGroup ? 'REKAP PEMBELIAN RPD #' + selectedGroup.request.id : ''
  const exportMeta = selectedGroup ? [
    ['Pusat Riset', exportCenter?.name || '—'],
    ['Nomor Urut Proposal', exportProposal?.contract_number || '—'],
    ['Nama Ketua Tim Periset', selectedResearcher?.name || exportProposal?.researcher_name || '—'],
    ['Ajuan RPD', '#' + selectedGroup.request.id + (exportDate ? ', diajukan ' + new Date(exportDate).toLocaleDateString('id-ID', { dateStyle: 'medium' }) : '')],
  ] : []

  async function exportExcel() {
    if (exporting || !exportData?.lines.length) return
    setExporting(true)
    try {
      const logo = await rasterizeImage('/kwitanku/brin_logo_official.svg', 600, 240)
      const workbook = buildPurchaseWorkbook(ExcelJS, { title: exportTitle, meta: exportMeta, data: exportData, logo })
      const buffer = await workbook.xlsx.writeBuffer()
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const link = document.createElement('a')
      link.href = url
      link.download = purchaseExportFileName(selectedGroup.request.id)
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast.success('Rekap Pembelian RPD #' + selectedGroup.request.id + ' berhasil diekspor ke Excel.')
    } catch (err) {
      toast.error('Gagal mengekspor Excel: ' + err.message)
    } finally {
      setExporting(false)
    }
  }

  async function printPdf() {
    if (printing || !exportData?.lines.length) return
    setPrinting(true)
    try {
      const printed = printArea.current?.querySelector('[data-printed-at]')
      if (printed) printed.textContent = 'Dicetak ' + new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
      if (!await waitForPrintImages(printArea.current)) toast.error('Logo belum termuat. PDF tetap dibuat; cetak ulang bila logo belum muncul.')
      window.print()
    } finally {
      setPrinting(false)
    }
  }
  const tabTotal = counts[tab]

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
      <div><h1>Rekap Pembelian</h1><p>Barang dari RPD yang disetujui: yang akan dibeli, sudah dibeli (invoice dan tanda terima), dibatalkan penjual, dan tidak jadi dibeli.</p></div>
      <div className="purchase-heading-actions">
        {selectedGroup && <>
          <button type="button" className="button" onClick={exportExcel} disabled={exporting || !rows.length}><FileSpreadsheet size={16} /> {exporting ? 'Mengekspor…' : 'Ekspor Excel'}</button>
          <button type="button" className="button" onClick={printPdf} disabled={printing || !rows.length}><Printer size={16} /> {printing ? 'Menyiapkan PDF…' : 'Cetak PDF'}</button>
        </>}
        {canManage && <button type="button" className="button primary" onClick={syncApproved} disabled={syncing || saving || !selectedGroup || !missing}>
          {syncing ? <RefreshCcw size={16} /> : <Plus size={16} />} {selectedGroup ? 'Ambil Barang RPD #' + selectedGroup.request.id : 'Ambil Barang RPD'} {missing ? `(${missing})` : ''}
        </button>}
      </div>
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
    {showLegacyAdminFee && <AdminFeeCard key={selectedGroup.request.id + ':' + (rpdAdminFeeFor(state.rpdAdminFees, selectedGroup.request.id) ?? '')} request={selectedGroup.request} state={state} write={write} saving={saving} canManage={canManage} itemsTotal={summary.total} />}
    <PurchasePayments key={selectedGroup.request.id + ':' + (state.kwitansiSettings?.version ?? 0)} state={state} api={api} write={write} saving={saving} canManage={canManage}
      request={selectedGroup.request} rows={rows} cancellations={cancellations} researcher={selectedResearcher} proposal={exportProposal} center={exportCenter} />
    <section className="card purchase-filters purchase-tabs-bar">
      <div className="segmented purchase-tabs" role="group" aria-label="Status pembelian">
        {PURCHASE_TABS.map(option => <button key={option.key} type="button" className="button" aria-pressed={tab === option.key} onClick={() => setTab(option.key)}>
          {option.label} <span className="purchase-tab-count">{counts[option.key]}</span>
        </button>)}
      </div>
      <label className="field"><span>Cari barang/periset/proposal</span><input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
    </section>
    {canManage && missing > 0 && <p className="card empty">Ada {missing} barang dari RPD #{selectedGroup.request.id} yang belum masuk rekap. Tekan tombol Ambil Barang RPD #{selectedGroup.request.id} untuk menyalinnya.</p>}
    <section className="purchase-list" aria-label={PURCHASE_TABS.find(option => option.key === tab).label}>
      {tab === 'DIBATALKAN_PENJUAL' && !cancellationsAvailable
        ? <p className="card empty">Riwayat Dibatalkan Penjual belum tersedia. Administrator perlu menerapkan migrasi supabase/migrations/202612300006_purchase_seller_cancellations.sql, lalu muat ulang halaman.</p>
        : shown
          ? tab === 'DIBATALKAN_PENJUAL'
            ? tabCancellations.map(cancellation => <CancellationCard key={cancellation.id} cancellation={cancellation} paymentNumber={paymentNumbers.get(cancellation.payment_id)} state={state} documents={documentsForCancellation(cancellation.id)} api={api} write={write} saving={saving} canManage={canManage} />)
            : tabRows.map(row => <PurchaseCard key={row.id} row={row} payment={paymentFor(row.id)} cancellations={cancellationsForItem.get(row.id) ?? []} cancellationsAvailable={cancellationsAvailable} state={state} documents={documentsFor(row.id)} api={api} write={write} saving={saving} canManage={canManage} />)
          : <p className="card empty"><CheckCircle2 size={17} aria-hidden="true" /> {!rows.length ? 'Belum ada barang pembelian untuk RPD ini.' : tabTotal ? 'Tidak ada barang yang cocok dengan pencarian.' : emptyTabText[tab]}</p>}
    </section>
    </>}
    {selectedGroup && rows.length > 0 && <PurchasePrint printArea={printArea} title={exportTitle} meta={exportMeta} data={exportData} />}
    {!selectedResearcher && <p className="card empty">Pilih pusat riset (opsional) lalu periset untuk melihat barang dan rekap pembeliannya.</p>}
    {selectedResearcher && groups.length > 0 && !selectedGroup && <p className="card empty">Pilih salah satu kelompok RPD di atas untuk menyiapkan belanja.</p>}
  </div>
}
