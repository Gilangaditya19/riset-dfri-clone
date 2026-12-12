export const TAX_SCHEMES = {
  nonLuxury: { label: 'Non-mewah · efektif 11%', rate: 0.12, factor: 11 / 12 },
  standard: { label: 'PPN 12% · DPP penuh', rate: 0.12, factor: 1 },
  legacy: { label: 'PPN 11% · DPP penuh', rate: 0.11, factor: 1 },
};

// Indonesian currency: accept plain digits or properly grouped thousands, with optional sen.
export function parseRupiah(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  const clean = String(value ?? '').trim().replace(/^Rp\.?\s*/i, '').replace(/,-$/, '').trim();
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(clean)) return null;
  const amount = Number(clean.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(amount) && amount <= 999_999_999_999 ? amount : null;
}

export function calculateTax(amount, { includesTax = true, scheme = 'nonLuxury' } = {}) {
  const input = parseRupiah(amount);
  const settings = TAX_SCHEMES[scheme];
  if (input === null || input < 1 || input > 999_999_999_999 || !settings) return null;

  const effectiveRate = settings.rate * settings.factor;
  const sellingPriceExact = includesTax ? input / (1 + effectiveRate) : input;
  const sellingPrice = Math.round(sellingPriceExact);
  const total = includesTax ? Math.round(input) : Math.round(input * (1 + effectiveRate));
  return {
    sellingPrice,
    dpp: Math.round(sellingPriceExact * settings.factor),
    // Balance rounded components so the displayed subtotal and PPN always match the total.
    ppn: total - sellingPrice,
    total,
    effectiveRate,
    ...settings,
  };
}

export function findReceiptAmounts(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const candidates = new Map();
  const payableTotalLabel = /\b(?:(?:total|jumlah)\s+(?:yang\s+harus\s+)?(?:dibayar|bayar|pembayaran|payment)|amount\s+due)\b/i;
  const isPaymentLine = line => /\b(?:tunai|cash|bayar|dibayar|pembayaran|paid|payment|tendered|kembalian|kembali|change|uang\s*(?:muka|diterima))\b/i.test(
    line.replace(payableTotalLabel, '')
  );
  lines.forEach((line, index) => {
    const inclusiveTotal = /\b(?:total|jumlah)\b.*\b(?:termasuk|include|included|inkl)\b.*\b(?:ppn|pajak)\b/i.test(line);
    if (/\b(?:npwp|rekening|telepon|telp|nomor|tanggal|kode|ppnbm|diskon|potongan)\b/i.test(line)
      || (!inclusiveTotal && /\b(?:ppn|pajak)\b/i.test(line))) return;
    const totalLabel = /\b(?:grand\s*total|total\s*(?:bayar|pembayaran|tagihan|akhir)|jumlah\s*(?:bayar|pembayaran)|uang\s*sebesar|nominal)\b/i;
    // A label on the previous line applies only to a standalone amount, not another labeled field.
    const standaloneAmount = /^\s*[:=]?\s*(?:Rp\.?\s*)?\d[\d.,]*(?:,-)?\s*$/i.test(line.replace(/^\s*\((.*)\)\s*$/, '$1'));
    const previousLine = (lines[index - 1] || '').replace(/\d+(?:[.,]\d+)?\s*%/g, '');
    if (isPaymentLine(line) || (standaloneAmount && !/\d/.test(previousLine) && isPaymentLine(previousLine))) return;
    const previousLabel = standaloneAmount && !/\d/.test(previousLine) && (totalLabel.test(previousLine) || payableTotalLabel.test(previousLine));
    const hasTotal = previousLabel || totalLabel.test(line) || payableTotalLabel.test(line) || /\btotal\b/i.test(line);
    const hasGrandTotal = /\bgrand\s*total\b/i.test(line) || (previousLabel && /\bgrand\s*total\b/i.test(previousLine));
    const matches = line.matchAll(/(?<![\d.,/])(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)(?:,-)?(?![\d.,/])/g);
    for (const match of matches) {
      const before = line.slice(0, match.index);
      const after = line.slice(match.index + match[0].length);
      const hasCurrency = /\brp\.?\s*$/i.test(before)
        || (standaloneAmount && /^\s*rp\.?\s*$/i.test(lines[index - 1] || ''));
      const isProductCount = !hasCurrency && (/\bproduk\s*:\s*$/i.test(before) || /^\s*produk\b(?!\s*:)/i.test(after));
      if (/^\s*%/.test(after)
        || /(?:^|\s)[x×]\s*$/i.test(before)
        || /^\s*(?:[x×](?=\s|\d|Rp\b|$)|(?:pcs|buah|unit|lembar|pak|pack|box|lusin)\b)/i.test(after)
        || isProductCount) continue;
      const amount = parseRupiah(match[0]);
      const grouped = /\.\d{3}/.test(match[0]);
      if (!amount || (!hasCurrency && !hasTotal && !grouped) || (!hasCurrency && !hasTotal && amount < 1000)) continue;
      const score = (hasGrandTotal ? 200 : hasTotal ? 100 : 0) + (hasCurrency ? 40 : 0) + (grouped ? 10 : 0);
      const candidate = { amount, label: line.trim(), score };
      if (!candidates.has(amount) || candidates.get(amount).score < score) candidates.set(amount, candidate);
    }
  });
  return [...candidates.values()].sort((a, b) => b.score - a.score || b.amount - a.amount).slice(0, 8);
}
