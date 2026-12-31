import React, { useState } from 'react'
import ExcelJS from 'exceljs'
import toast from 'react-hot-toast'
import { Download, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { hasFullAccess, rupiah } from './demo.mjs'
import RupiahInput from './RupiahInput.jsx'
import KwitansiFields from './KwitansiFields.jsx'
import { PURCHASE_STATUSES } from './purchase-rekap.mjs'
import { defaultAdminFeeLabel, maxAdminFeeLabelLength, payableRows, paymentsGrandTotal, purchasePaymentSummaries } from './purchase-payments.mjs'
import { buildKwitansiWorkbook, formatLongDate, kwitansiDriveFileName, kwitansiFileName, kwitansiSettingsValues, kwitansiVariables } from './kwitansi-export.mjs'
import { rasterizeImage } from './rpd-image.mjs'

const todayIso = () => {
  const date = new Date()
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0')
}
const estimate = row => String(Math.max(0, Math.round(Number(row.item_snapshot.estimated_total) || 0)))

// Catat atau ubah satu pembayaran (checkout): barang yang dibayar bersamaan, tanggal, biaya admin, nominal per barang.
function PaymentForm({ state, write, saving, request, rows, payment, number, onClose }) {
  const existing = payment ? (state.purchasePaymentItems ?? []).filter(link => link.payment_id === payment.id) : []
  const [paidOn, setPaidOn] = useState(() => payment?.paid_on ?? todayIso())
  const [adminFee, setAdminFee] = useState(payment?.admin_fee ? String(payment.admin_fee) : '')
  const [adminFeeLabel, setAdminFeeLabel] = useState(payment?.admin_fee_label ?? '')
  const [amounts, setAmounts] = useState(() => new Map(existing.map(link => [link.purchase_item_id, String(link.amount)])))
  const [pending, setPending] = useState(false)
  const options = payableRows(rows, state.purchasePaymentItems, payment?.id ?? null)
  const busy = pending || saving
  const itemsTotal = options.reduce((sum, row) => sum + (amounts.has(row.id) ? Number(amounts.get(row.id)) || 0 : 0), 0)
  const fee = Number(adminFee) || 0
  const toggle = (row, checked) => setAmounts(current => {
    const next = new Map(current)
    if (checked) next.set(row.id, estimate(row))
    else next.delete(row.id)
    return next
  })
  const setAmount = (row, value) => setAmounts(current => new Map(current).set(row.id, value))
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const items = options.filter(row => amounts.has(row.id))
      .map(row => ({ id: row.id, amount: amounts.get(row.id), name: row.item_snapshot.item_name }))
    setPending(true)
    try {
      await write(client => client.savePurchasePayment(state, { requestId: request.id, paymentId: payment?.id ?? null, paidOn, adminFee, adminFeeLabel, items }))
      toast.success(payment ? 'Pembelian ' + number + ' disimpan.' : 'Pembayaran dicatat sebagai Pembelian ' + number + '. Barangnya kini Sudah Dibeli.')
      onClose()
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPending(false)
    }
  }
  return <form className="purchase-payment-form" onSubmit={submit} aria-label={payment ? 'Ubah Pembelian ' + number : 'Catat pembayaran'}>
    <strong>{payment ? 'Ubah Pembelian ' + number : 'Catat Pembayaran (Pembelian ' + number + ')'}</strong>
    <p>Pilih barang yang dibayar bersamaan dalam satu checkout. Nominal awal diambil dari estimasi RPD; ubah sesuai yang benar-benar dibayar.
      Barang yang dipilih menjadi <b>Sudah Dibeli</b>{payment ? ', sedangkan barang yang dihapus centangnya kembali ke Akan Dibeli' : ''}.</p>
    <div className="purchase-payment-fields">
      <label className="field"><span>Tanggal pembayaran</span><input type="date" required value={paidOn} disabled={busy} onChange={event => setPaidOn(event.target.value)} /></label>
      <label className="field"><span>Biaya admin (opsional)</span><RupiahInput value={adminFee} onValueChange={setAdminFee} placeholder="0" disabled={busy} /></label>
      <label className="field"><span>Keterangan biaya admin</span><input value={adminFeeLabel} maxLength={maxAdminFeeLabelLength} disabled={busy}
        placeholder={'Contoh: Biaya Admin Tokopedia (kosong: ' + defaultAdminFeeLabel + ')'} onChange={event => setAdminFeeLabel(event.target.value)} /></label>
    </div>
    {options.length ? <div className="table-scroll"><table className="purchase-payment-table">
      <thead><tr><th scope="col">Dibayar</th><th scope="col">Barang</th><th scope="col">Status</th><th scope="col" className="num">Estimasi RPD</th><th scope="col">Nominal dibayar</th></tr></thead>
      <tbody>{options.map(row => {
        const checked = amounts.has(row.id)
        const item = row.item_snapshot
        return <tr key={row.id}>
          <td><input type="checkbox" checked={checked} disabled={busy} aria-label={'Bayar ' + item.item_name} onChange={event => toggle(row, event.target.checked)} /></td>
          <td>{item.item_name}<small>{item.quantity} {item.unit}</small></td>
          <td>{PURCHASE_STATUSES[row.status] ?? row.status}</td>
          <td className="num">{rupiah(item.estimated_total)}</td>
          <td>{checked ? <RupiahInput value={amounts.get(row.id)} onValueChange={value => setAmount(row, value)} required disabled={busy} aria-label={'Nominal dibayar ' + item.item_name} /> : '—'}</td>
        </tr>
      })}</tbody>
    </table></div> : <p className="empty">Tidak ada barang yang dapat dibayar. Barang Tidak Jadi Dibeli atau yang sudah tercatat di pembayaran lain tidak ditampilkan.</p>}
    <dl className="purchase-admin-fee-total">
      <div><dt>Barang dipilih</dt><dd>{amounts.size}</dd></div>
      <div><dt>Total barang</dt><dd>{rupiah(itemsTotal)}</dd></div>
      <div><dt>Biaya admin</dt><dd>{fee ? rupiah(fee) : '—'}</dd></div>
      <div><dt>Jumlah total</dt><dd>{rupiah(itemsTotal + fee)}</dd></div>
    </dl>
    <div className="form-actions">
      <button type="button" className="button" disabled={busy} onClick={onClose}><X size={15} /> Batal</button>
      <button type="submit" className="button primary" disabled={busy || !amounts.size}><Save size={15} /> {payment ? 'Simpan Perubahan' : 'Simpan Pembayaran'}</button>
    </div>
  </form>
}

const DriveLink = ({ file }) => file?.drive_url
  ? <a className="text-link purchase-drive-saved" href={file.drive_url} target="_blank" rel="noreferrer">Tersimpan di Drive</a> : null

function PaymentCard({ summary, driveFile, canManage, busy, onEdit, onDelete, onDownload }) {
  const { payment, number } = summary
  return <article className="purchase-payment">
    <div className="purchase-card-heading">
      <div><h3>Pembelian {number}</h3><p>Dibayar {formatLongDate(payment.paid_on)} · {summary.entries.length} barang{driveFile ? ' · ' : ''}<DriveLink file={driveFile} /></p></div>
      <div className="purchase-payment-actions">
        <button type="button" className="button" disabled={busy} onClick={onDownload}><Download size={15} /> Unduh Kwitansi</button>
        {canManage && <>
          <button type="button" className="button" disabled={busy} onClick={onEdit}><Pencil size={15} /> Ubah</button>
          <button type="button" className="button danger-text" disabled={busy} onClick={onDelete}><Trash2 size={15} /> Hapus</button>
        </>}
      </div>
    </div>
    <div className="table-scroll"><table className="purchase-payment-table">
      <thead><tr><th scope="col">Barang</th><th scope="col">Volume</th><th scope="col" className="num">Nominal</th><th scope="col">Keterangan</th></tr></thead>
      <tbody>
        {summary.entries.map(entry => <tr key={entry.row.id + ':' + (entry.cancellation?.id ?? 'paid')} className={entry.cancelled ? 'purchase-payment-refund' : undefined}>
          <td>{entry.row.item_snapshot.item_name}</td>
          <td>{entry.row.item_snapshot.quantity} {entry.row.item_snapshot.unit}</td>
          <td className="num">{rupiah(entry.amount)}</td>
          <td>{entry.cancelled ? 'Dibatalkan penjual: dana kembali ke bendahara' + (entry.cancellation.note ? ' (' + entry.cancellation.note + ')' : '') : '—'}</td>
        </tr>)}
        {summary.adminFee > 0 && <tr><td>{payment.admin_fee_label || defaultAdminFeeLabel}</td><td>—</td><td className="num">{rupiah(summary.adminFee)}</td><td>Biaya admin</td></tr>}
        {!summary.entries.length && <tr><td colSpan={4} className="empty">Semua barang pembayaran ini sudah dikembalikan ke Akan Dibeli. Ubah atau hapus pembayaran ini.</td></tr>}
      </tbody>
    </table></div>
    <dl className="purchase-admin-fee-total">
      <div><dt>Jumlah total</dt><dd>{rupiah(summary.total)}</dd></div>
      {summary.refund > 0 && <>
        <div><dt>Jumlah pengembalian saldo</dt><dd>{rupiah(summary.refund)}</dd></div>
        <div><dt>Jumlah total pembelian berhasil</dt><dd>{rupiah(summary.success)}</dd></div>
      </>}
    </dl>
  </article>
}

// Pembayaran satu ajuan RPD dan unduhan Kwitansi Pembelian N + Rekap Pembelian N.
export default function PurchasePayments({ state, api, write, saving, canManage, request, rows, cancellations, researcher, proposal, center }) {
  const [editing, setEditing] = useState(null)
  const [pending, setPending] = useState(false)
  const [kwitansi, setKwitansi] = useState(() => kwitansiSettingsValues(state.kwitansiSettings?.value))
  const summaries = purchasePaymentSummaries({ payments: state.purchasePayments, paymentItems: state.purchasePaymentItems, rows, cancellations, requestId: request.id })
  const busy = pending || saving
  const editable = canManage && request.status === 'APPROVED'
  const editingSummary = typeof editing === 'number' ? summaries.find(summary => summary.payment.id === editing) : null
  const driveFiles = (state.purchaseKwitansiFiles ?? []).filter(file => file.rpd_request_id === request.id)
  const driveFile = list => driveFiles.find(file => file.file_name === kwitansiDriveFileName(list))

  async function remove(summary) {
    if (busy || !window.confirm('Hapus Pembelian ' + summary.number + '? Barangnya kembali ke Akan Dibeli; invoice dan tanda terima tetap tersimpan.')) return
    setPending(true)
    try {
      await write(client => client.deletePurchasePayment(state, summary.payment.id))
      toast.success('Pembelian ' + summary.number + ' dihapus.')
      if (editing === summary.payment.id) setEditing(null)
    } catch (err) {
      toast.error(err.message)
    } finally {
      setPending(false)
    }
  }
  async function download(list) {
    if (busy || !list.length) return
    setPending(true)
    try {
      const tte = kwitansi.tte ? await rasterizeImage('/tt-elektronik.png', 313, 60) : null
      const vars = kwitansiVariables({ researcher, proposal, center, request, paidOn: list[0].payment.paid_on })
      const workbook = buildKwitansiWorkbook(ExcelJS, { summaries: list, vars, settings: kwitansi, documents: state.purchaseDocuments, tte })
      const blob = new Blob([await workbook.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = kwitansiFileName(request.id, list)
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast.success(list.length === 1 ? 'Kwitansi dan Rekap Pembelian ' + list[0].number + ' diunduh.' : list.length + ' pasang Kwitansi dan Rekap Pembelian diunduh.')
      // Arsip di folder Kwitansi & Rekap Google Drive (bila sudah dipasang); file dengan nama sama ditimpa.
      if (canManage && api) {
        try {
          const saved = await api.saveKwitansiToDrive(state, request.id, kwitansiDriveFileName(list), blob)
          if (saved) {
            toast.success('Kwitansi juga tersimpan di Google Drive.')
            await write(() => {}).catch(() => {})
          }
        } catch (err) {
          toast.error('Kwitansi sudah terunduh, tetapi gagal disimpan ke Google Drive: ' + err.message)
        }
      }
    } catch (err) {
      toast.error('Gagal membuat kwitansi: ' + err.message)
    } finally {
      setPending(false)
    }
  }

  return <section className="card purchase-payments" aria-labelledby="purchase-payments-heading">
    <div className="purchase-card-heading">
      <div><h2 id="purchase-payments-heading">Pembayaran &amp; Kwitansi</h2>
        <p>Setiap pembayaran (checkout) menjadi Pembelian N dengan Kwitansi Pembelian N dan Rekap Pembelian N. Barang yang kemudian dibatalkan penjual tetap tercatat sebagai pengembalian saldo. Biaya admin pembayaran dijumlahkan ke Biaya Admin di PDF dan Excel RPD.</p></div>
      {state.purchasePaymentsAvailable && <div className="purchase-payment-actions">
        {summaries.length > 1 && <DriveLink file={driveFile(summaries)} />}
        {summaries.length > 0 && <button type="button" className="button" disabled={busy} onClick={() => download(summaries)}><Download size={15} /> Unduh Semua Kwitansi &amp; Rekap</button>}
        {editable && <button type="button" className="button primary" disabled={busy || editing !== null} onClick={() => setEditing('new')}><Plus size={15} /> Catat Pembayaran</button>}
      </div>}
    </div>
    {!state.purchasePaymentsAvailable
      ? <p className="empty">Pencatatan pembayaran belum tersedia. Administrator perlu menerapkan migrasi supabase/migrations/202612310001_purchase_payments.sql, lalu muat ulang halaman.</p>
      : <>
        {editing === 'new' && <PaymentForm state={state} write={write} saving={saving} request={request} rows={rows} payment={null} number={summaries.length + 1} onClose={() => setEditing(null)} />}
        {editingSummary && <PaymentForm key={editingSummary.payment.id + ':' + editingSummary.payment.version} state={state} write={write} saving={saving} request={request} rows={rows}
          payment={editingSummary.payment} number={editingSummary.number} onClose={() => setEditing(null)} />}
        {summaries.length ? summaries.map(summary => <PaymentCard key={summary.payment.id} summary={summary} driveFile={driveFile([summary])} canManage={editable} busy={busy || editing !== null}
          onEdit={() => setEditing(summary.payment.id)} onDelete={() => remove(summary)} onDownload={() => download([summary])} />)
          : editing === null && <p className="empty">Belum ada pembayaran untuk RPD #{request.id}.{editable ? ' Pilih Catat Pembayaran setelah checkout.' : ''}</p>}
        {summaries.length > 1 && <dl className="purchase-admin-fee-total purchase-payments-total"><div><dt>Jumlah total pengeluaran ({summaries.length} pembelian)</dt><dd>{rupiah(paymentsGrandTotal(summaries))}</dd></div></dl>}
        {summaries.length > 0 && <details className="purchase-kwitansi-data">
          <summary>Data kwitansi untuk unduhan</summary>
          <p>Diambil dari {hasFullAccess(state.role) ? <a className="text-link" href="/pengaturan-kwitansi">Pengaturan Kwitansi</a> : 'Pengaturan Kwitansi'}. Perubahan di sini hanya berlaku untuk unduhan berikutnya dan tidak disimpan.
            {!state.kwitansiSettings?.version ? ' Pengaturan belum pernah disimpan: nama dan NIP penanda tangan masih kosong.' : ''}</p>
          <KwitansiFields values={kwitansi} onChange={setKwitansi} disabled={busy} />
        </details>}
      </>}
  </section>
}
