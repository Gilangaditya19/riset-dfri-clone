import { getItemInvoiceKey } from './extractor.js';
import { compareMoney, roundMoney, snapMoneyToZero } from './money.js';
import { formatReceiptNominal } from './terbilang.js';

export const DEFAULT_CANCELLATION_REASON = 'dibatalkan oleh penjual';

export function getRekapItemDescription(data) {
  return data?.keteranganBarangRekap ?? 'Peneliti Contoh Laboratorium Perangkat Elektronik CFC 2.12';
}

export function getCancellationReason(item) {
  return item.cancellationReason?.trim() || DEFAULT_CANCELLATION_REASON;
}

function getRekapItems(data = {}) {
  const sourceItems = data.items && (data.items.length || data.itemsCleared) ? data.items : [{
    name: data.productDescription || 'Fibocom L850-GL',
    qty: 1,
    unit: 'Pcs',
    total: Number(data.totalAmount) || 0
  }];
  return sourceItems.map(item => {
    const qty = Number(item.qty) || 1;
    const total = Number(item.total) || 0;
    return { ...item, qty, total, unitPrice: total / qty };
  });
}

function summarizeRekap(items) {
  const totals = { total: items.reduce((sum, item) => sum + item.total, 0) };
  const cancelledItems = items.filter(item => item.cancelled);
  const refundAmount = Math.max(0, cancelledItems.reduce((sum, item) => sum + item.total, 0));
  const refundNote = cancelledItems.length
    ? `Jumlah yang di refund ${formatReceiptNominal(refundAmount).replace(/^Rp /, 'Rp.')}`
    : null;
  return { items, totals, refundNote };
}

export function calculateRekap(data) {
  return summarizeRekap(getRekapItems(data));
}

export function calculateReceiptRekap(data) {
  const items = getRekapItems(data);
  const invoices = new Map();
  for (const item of items) {
    const key = getItemInvoiceKey(item);
    if (!invoices.has(key)) invoices.set(key, { total: 0, allocatedFees: 0, items: [] });
    const invoice = invoices.get(key);
    invoice.total += item.total;
    invoice.allocatedFees += Number(item.extraFee) || 0;
    invoice.items.push(item);
  }

  for (const invoice of invoices.values()) {
    const subtotalBeforeFees = invoice.total - invoice.allocatedFees;
    if (compareMoney(invoice.total, 0) >= 0 ||
        compareMoney(invoice.allocatedFees, 0) >= 0 ||
        compareMoney(subtotalBeforeFees, 0) < 0) continue;
    for (const item of invoice.items) {
      item.total = 0;
      item.unitPrice = 0;
    }
  }

  for (const item of items) {
    item.total = snapMoneyToZero(item.total);
    item.unitPrice = snapMoneyToZero(item.total / item.qty);
  }
  const rekap = summarizeRekap(items);
  rekap.totals.total = snapMoneyToZero(rekap.totals.total);
  return { ...rekap, displayTotal: roundMoney(rekap.totals.total) };
}
