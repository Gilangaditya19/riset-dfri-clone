import { rpdAdminFeeFor } from './rpd.mjs'

// Pembayaran (checkout) pembelian satu ajuan RPD (202612310001_purchase_payments.sql): barang yang dibayar
// bersamaan, tanggal bayar, biaya admin, dan nominal yang dibayar per barang. Satu pembayaran menjadi
// "Pembelian N" dengan sepasang Kwitansi Pembelian N + Rekap Pembelian N.
export const maxPaymentAmount = 1000000000000
export const maxAdminFeeLabelLength = 120
export const defaultAdminFeeLabel = 'Biaya Admin'

function parseAmount(value, label, { required }) {
  const text = String(value ?? '').trim()
  if (!text) {
    if (required) throw new Error('Isi ' + label + '.')
    return 0
  }
  if (!/^\d+$/.test(text)) throw new Error(label[0].toUpperCase() + label.slice(1) + ' harus berupa angka rupiah bulat.')
  const amount = Number(text)
  if (amount > maxPaymentAmount) throw new Error(label[0].toUpperCase() + label.slice(1) + ' maksimal Rp1.000.000.000.000.')
  return amount
}

export function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ''))) return false
  const date = new Date(value + 'T00:00:00Z')
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value && value >= '2000-01-01'
}

// Isian form Catat Pembayaran menjadi parameter save_purchase_payment.
export function normalizePaymentInput({ paidOn, adminFee, adminFeeLabel, items }) {
  if (!isIsoDate(paidOn)) throw new Error('Isi tanggal pembayaran yang valid.')
  const label = String(adminFeeLabel ?? '').trim()
  if (label.length > maxAdminFeeLabelLength) throw new Error('Keterangan biaya admin maksimal ' + maxAdminFeeLabelLength + ' karakter.')
  if (!Array.isArray(items) || !items.length) throw new Error('Pilih minimal satu barang yang dibayar.')
  const seen = new Set()
  const rows = items.map(entry => {
    const id = Number(entry.id)
    if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) throw new Error('Daftar barang pembayaran tidak valid.')
    seen.add(id)
    return { id, amount: parseAmount(entry.amount, 'nominal ' + (entry.name ? '"' + entry.name + '"' : 'barang'), { required: true }) }
  })
  return {
    p_paid_on: paidOn,
    p_admin_fee: parseAmount(adminFee, 'biaya admin', { required: false }),
    p_admin_fee_label: label || null,
    p_items: rows,
  }
}

// Pembayaran satu ajuan, urut tanggal bayar lalu id, diberi nomor Pembelian 1, 2, ….
export function paymentsForRequest(payments, requestId) {
  return (payments ?? []).filter(payment => payment.rpd_request_id === Number(requestId))
    .sort((a, b) => String(a.paid_on).localeCompare(String(b.paid_on)) || a.id - b.id)
    .map((payment, index) => ({ ...payment, number: index + 1 }))
}

export const paymentLinksByItem = paymentItems => new Map((paymentItems ?? []).map(link => [link.purchase_item_id, link]))

// Ringkasan per pembayaran. rows: purchaseRows() satu ajuan; cancellations: purchaseCancellationRows() (dengan .row).
// Barang yang dibatalkan penjual tetap tercatat pada pembayarannya sebagai pengembalian saldo.
// Jumlah total = barang (termasuk yang dibatalkan) + biaya admin; pembelian berhasil = jumlah total - pengembalian.
export function purchasePaymentSummaries({ payments, paymentItems, rows, cancellations, requestId }) {
  const rowById = new Map(rows.map(row => [row.id, row]))
  return paymentsForRequest(payments, requestId).map(payment => {
    const lines = (paymentItems ?? []).filter(link => link.payment_id === payment.id && rowById.has(link.purchase_item_id))
      .map(link => ({ row: rowById.get(link.purchase_item_id), amount: Number(link.amount), cancelled: false }))
    const refunds = (cancellations ?? []).filter(cancellation => cancellation.payment_id === payment.id && cancellation.row)
      .map(cancellation => ({ row: cancellation.row, cancellation, amount: Number(cancellation.refund_amount ?? 0), cancelled: true }))
    const entries = [...lines, ...refunds].sort((a, b) => a.row.id - b.row.id
      || (a.cancellation?.id ?? 0) - (b.cancellation?.id ?? 0))
    const itemsTotal = entries.reduce((sum, entry) => sum + entry.amount, 0)
    const adminFee = Number(payment.admin_fee ?? 0)
    const total = itemsTotal + adminFee
    const refund = refunds.reduce((sum, entry) => sum + entry.amount, 0)
    return { payment, number: payment.number, entries, lines, refunds, itemsTotal, adminFee, total, refund, success: total - refund }
  })
}

export const paymentsGrandTotal = summaries => summaries.reduce((sum, summary) => sum + summary.success, 0)

// Biaya admin yang tercetak di RPD: jumlah biaya admin pembayarannya. Ajuan tanpa pembayaran memakai
// biaya admin per ajuan lama (rpd_admin_fees, 202612300007).
export function rpdAdminFeeTotal(state, requestId) {
  const payments = (state.purchasePayments ?? []).filter(payment => payment.rpd_request_id === Number(requestId))
  if (!payments.length) return rpdAdminFeeFor(state.rpdAdminFees, requestId)
  const total = payments.reduce((sum, payment) => sum + Number(payment.admin_fee ?? 0), 0)
  return total > 0 ? total : null
}

// Barang yang dapat dipilih pada pembayaran: belum dibatalkan dan belum tercatat di pembayaran lain.
export function payableRows(rows, paymentItems, paymentId = null) {
  const links = paymentLinksByItem(paymentItems)
  return rows.filter(row => {
    const link = links.get(row.id)
    if (link) return link.payment_id === paymentId
    return row.status === 'BELUM_DIBELI' || row.status === 'SUDAH_DIBELI'
  })
}
