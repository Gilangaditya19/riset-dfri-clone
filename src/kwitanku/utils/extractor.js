import * as pdfjsLib from 'pdfjs-dist';
import { compareMoney } from './money.js';
import { normalizeShopeePhotoText } from './shopeePhotoText.js';

export function formatTransactionDate(value, fallback = '') {
  const match = typeof value === 'string' && value.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (!match) return fallback;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (year < 1 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return fallback;
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  return `${day} ${months[month - 1]} ${match[3]}`;
}

if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/kwitanku/pdf.worker.min.js';
}

const TESSERACT_ASSET_PATHS = {
  workerPath: '/kwitanku/tesseract/worker.min.js',
  corePath: '/kwitanku/tesseract',
  langPath: '/kwitanku/tesseract',
};

export async function extractTextFromPdf(fileOrArrayBuffer, onProgress = () => {}) {
  let arrayBuffer;
  if (fileOrArrayBuffer instanceof ArrayBuffer) {
    arrayBuffer = fileOrArrayBuffer;
  } else if (fileOrArrayBuffer instanceof Blob) {
    arrayBuffer = await fileOrArrayBuffer.arrayBuffer();
  } else if (fileOrArrayBuffer && fileOrArrayBuffer.buffer instanceof ArrayBuffer) {
    arrayBuffer = fileOrArrayBuffer.buffer.slice(fileOrArrayBuffer.byteOffset, fileOrArrayBuffer.byteOffset + fileOrArrayBuffer.byteLength);
  } else {
    throw new Error('Format file PDF tidak valid');
  }

  const getDoc = pdfjsLib.getDocument || pdfjsLib.default?.getDocument;
  const loadingTask = getDoc({ data: arrayBuffer, isEvalSupported: false });
  const pdfDoc = await loadingTask.promise;
  const numPages = pdfDoc.numPages;
  let fullText = '';
  let metadata;

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    fullText += await extractPdfPageText(page, () => metadata ??= pdfDoc.getMetadata()) + '\n';
  }

  if (fullText.trim().length >= 40) {
    return fullText;
  }

  let ocrFullText = '';
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('ind+eng', 1, {
    ...TESSERACT_ASSET_PATHS,
    logger: m => {
      if (m.status === 'recognizing text' && m.progress) {
        onProgress(Math.round(m.progress * 100));
      }
    }
  });

  try {
    const pagesToScan = Math.min(numPages, 10);
    for (let pageNum = 1; pageNum <= pagesToScan; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const render = async scale => {
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        return canvas;
      };
      const { width, height } = page.getViewport({ scale: 1 });
      const maxScale = 4200 / Math.max(width, height);
      ocrFullText += await recognizeInvoiceImage(worker, PSM, await render(2), () =>
        render(Math.max(2, Math.min(4, maxScale)))) + '\n';
    }
  } finally {
    await worker.terminate();
  }

  return ocrFullText;
}

export function getInvoiceOcrScale(width, height, retry = false) {
  const scale = Math.min(2, 3200 / Math.max(width, height));
  return scale >= (retry ? 1.1 : 2) ? scale : 1;
}

async function prepareInvoiceImage(fileOrBlob, retry = false) {
  try {
    const bitmap = await createImageBitmap(fileOrBlob);
    try {
      const scale = getInvoiceOcrScale(bitmap.width, bitmap.height, retry);
      if (scale === 1) return fileOrBlob;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const context = canvas.getContext('2d');
      if (!context) return fileOrBlob;
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return await new Promise(resolve => canvas.toBlob(blob => resolve(blob || fileOrBlob), 'image/png'));
    } finally {
      bitmap.close();
    }
  } catch {
    return fileOrBlob;
  }
}

export async function extractTextFromImage(fileOrBlob, onProgress = () => {}, { forInvoice = false } = {}) {
  const image = forInvoice ? await prepareInvoiceImage(fileOrBlob) : fileOrBlob;
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('ind+eng', 1, {
    ...TESSERACT_ASSET_PATHS,
    logger: m => {
      if (m.status === 'recognizing text' && m.progress) {
        onProgress(Math.round(m.progress * 100));
      }
    }
  });

  try {
    if (!forInvoice) {
      const { data } = await worker.recognize(fileOrBlob);
      return data.text;
    }
    const getLargerImage = async () => {
      const bitmap = await createImageBitmap(fileOrBlob);
      const scale = Math.min(2, 4200 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width * scale;
      canvas.height = bitmap.height * scale;
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      return canvas;
    };
    return await recognizeInvoicePhoto(worker, PSM, image, fileOrBlob, getLargerImage);
  } finally {
    await worker.terminate();
  }
}

export function recognizeInvoicePhoto(worker, PSM, image, original, getLargerImage) {
  return recognizeInvoiceImage(worker, PSM, image, getLargerImage, async data => {
    const text = readImageOcrText(data);
    const hasTable = /^[^\S\r\n]*No\.?[^\S\r\n]+Produk\b/im.test(text);
    const needsItems = hasTable && text === data.text;
    const needsRetry = needsItems || (hasShopeePhotoSummary.test(text) && !findShopeePayment(text));
    if (!needsRetry && image === original) return text;

    const alternate = image === original ? await prepareInvoiceImage(original, true) : original;
    if (alternate === image) return text;
    try {
      return await recognizeInvoiceImage(worker, PSM, alternate, getLargerImage, second =>
        needsRetry ? mergeShopeePhotoOcrPasses(text, second, needsItems, original.name) : text);
    } catch {
      return text;
    }
  });
}

export async function recognizeInvoiceImage(worker, PSM, image, getLargerImage, readText = data => data.text) {
  const { data } = await worker.recognize(image);
  if (!isShopeeCancellation(data.text)) return readText(data);

  await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  try {
    const { data: retry } = await worker.recognize(await getLargerImage());
    const lines = retry.lines.map(({ text, bbox }) => ({ text: text.trim(), bbox }));
    const shop = lines.findIndex(line => shopeeRefundShop.test(line.text));
    const subtotal = lines.findIndex(line => shopeeRefundSubtotal.test(line.text));
    const products = shop >= 0 && subtotal > shop ? lines.slice(shop + 1, subtotal) : [];
    const quantities = products.filter(line => shopeeRefundQuantityLine.test(line.text.replace(shopeeCurrency, '').trim()));
    // The quantity starts in the description column, to the right of the product thumbnail.
    const left = Math.min(...quantities.map(({ bbox }) => bbox.x0 - (bbox.x1 - bbox.x0) / 2));
    const text = quantities.length
      ? [...lines.slice(0, shop + 1), ...products.filter(line => line.bbox.x1 >= left), ...lines.slice(subtotal)]
        .map(line => line.text).join('\n')
      : retry.text;
    if (!isShopeeCancellation(text)) return data.text;
    return parseShopeeCancellation(text) || !parseShopeeCancellation(data.text) ? text : data.text;
  } finally {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
  }
}

export function readImageOcrText(data) {
  return normalizeShopeePhotoText(data, isShopeeTableEnd, (text, quantityFirst) => {
    const row = findShopeeRowAmounts(text, quantityFirst);
    return row?.basePrice > 0 && compareMoney(row.qty * row.basePrice, row.baseTotal) === 0 ? row : null;
  }, normalizeOcrRupiah);
}

export function mergeShopeePhotoOcrPasses(text, second, needsItems, filename) {
  const normalized = readImageOcrText(second);
  const validCount = candidate => parseInvoiceData(candidate, filename).items.filter(item =>
    !item.isFallback && item.qty > 0 && item.basePrice > 0 &&
    compareMoney(item.qty * item.basePrice, item.baseTotal) === 0
  ).length;
  const firstCount = validCount(text);
  const secondCount = validCount(normalized);
  const useSecond = secondCount > firstCount ||
    (secondCount > 0 && secondCount === firstCount && needsItems && normalized !== second.text);
  const itemsText = useSecond ? normalized : text;
  const payment = findShopeePayment(useSecond ? text : normalized);
  return !findShopeePayment(itemsText) && payment
    ? `${itemsText}\nTotal Pembayaran ${payment[1]}`
    : itemsText;
}

function normalizeDate(rawDateStr) {
  if (!rawDateStr) return '';
  const indonesianMonths = {
    'januari': '01', 'jan': '01', 'january': '01',
    'februari': '02', 'feb': '02', 'february': '02',
    'maret': '03', 'mar': '03', 'march': '03',
    'april': '04', 'apr': '04',
    'mei': '05', 'may': '05',
    'juni': '06', 'jun': '06', 'june': '06',
    'juli': '07', 'jul': '07', 'july': '07',
    'agustus': '08', 'ags': '08', 'agu': '08', 'aug': '08', 'august': '08',
    'september': '09', 'sep': '09',
    'oktober': '10', 'okt': '10', 'oct': '10', 'october': '10',
    'november': '11', 'nov': '11',
    'desember': '12', 'des': '12', 'dec': '12', 'december': '12'
  };

  const clean = rawDateStr.replace(/,/g, ' ').replace(/\s{2,}/g, ' ').trim();

  const isoMatch = clean.match(/(\d{4})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})/);
  if (isoMatch) {
    const year = isoMatch[1];
    const month = isoMatch[2].padStart(2, '0');
    const day = isoMatch[3].padStart(2, '0');
    return `${day}/${month}/${year}`;
  }

  const wordMatch = clean.match(/(\d{1,2})\s*[-/.\s]\s*([A-Za-z]+)\s*[-/.\s]\s*(\d{2,4})/);
  if (wordMatch) {
    const day = wordMatch[1].padStart(2, '0');
    const mStr = wordMatch[2].toLowerCase();
    const month = indonesianMonths[mStr] || '01';
    let year = wordMatch[3];
    if (year.length === 2) year = `20${year}`;
    return `${day}/${month}/${year}`;
  }

  const engWordMatch = clean.match(/([A-Za-z]+)\s+(\d{1,2})\s*,?\s*(\d{2,4})/);
  if (engWordMatch) {
    const mStr = engWordMatch[1].toLowerCase();
    const month = indonesianMonths[mStr] || '01';
    const day = engWordMatch[2].padStart(2, '0');
    let year = engWordMatch[3];
    if (year.length === 2) year = `20${year}`;
    return `${day}/${month}/${year}`;
  }

  const slashMatch = clean.match(/(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{2,4})/);
  if (slashMatch) {
    const day = slashMatch[1].padStart(2, '0');
    const month = slashMatch[2].padStart(2, '0');
    let year = slashMatch[3];
    if (year.length === 2) year = `20${year}`;
    return `${day}/${month}/${year}`;
  }

  return clean;
}

function parseNominal(str) {
  if (!str) return 0;
  let cleaned = str.replace(/rp\.?|idr/gi, '').replace('−', '-').trim();
  if (cleaned.includes('.') && cleaned.includes(',')) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes('.')) {
    const parts = cleaned.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      cleaned = cleaned.replace(/\./g, '');
    }
  } else if (cleaned.includes(',')) {
    const parts = cleaned.split(',');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      cleaned = cleaned.replace(/,/g, '');
    } else {
      cleaned = cleaned.replace(',', '.');
    }
  }
  const num = parseFloat(cleaned.replace(/[^\d.-]/g, ''));
  return isNaN(num) ? 0 : num;
}

function applyItemFee(item, extraFee) {
  const qty = Number(item.qty) || 1;
  const total = (Number(item.baseTotal) || 0) + extraFee;
  return { ...item, extraFee, total, unitPrice: Math.round(total / qty) };
}

export function updateReceiptItem(item, field, value) {
  const extraFee = Number(item.extraFee) || 0;
  if (field === 'qty') {
    const baseTotal = Math.round(value * (Number(item.basePrice) || 0));
    return applyItemFee({ ...item, qty: value, baseTotal }, extraFee);
  }
  if (field === 'total') {
    const baseTotal = value - extraFee;
    const basePrice = baseTotal / (Number(item.qty) || 1);
    return applyItemFee({ ...item, baseTotal, basePrice }, extraFee);
  }
  return { ...item, [field]: value };
}

export function allocateOtherFees(items, otherFees, method = 'split_equal') {
  if (!items || items.length === 0) return [];
  const count = items.length;
  const fees = Number(otherFees) || 0;

  if (count === 1 || method === 'first_item_only') {
    return items.map((item, index) => applyItemFee(item, index === 0 ? fees : 0));
  }

  if (method === 'split_equal') {
    const feePerItem = Math.trunc(fees / count);
    const remainder = fees - feePerItem * count;
    return items.map((item, index) => applyItemFee(item, feePerItem + (index === 0 ? remainder : 0)));
  }

  return items;
}

export function getItemInvoiceKey(item) {
  return item.invoiceIndex !== undefined ? String(item.invoiceIndex) : (item.sourceFile || 'single');
}

export function sumAllocatedItemFees(items = []) {
  return items.reduce((acc, item) => acc + (Number(item.extraFee) || 0), 0);
}

function getInvoiceOtherFees(items) {
  return items[0].invoiceOtherFees ?? sumAllocatedItemFees(items);
}

export function allocateOtherFeesPerInvoice(items, method = 'split_equal') {
  if (!items || items.length === 0) return [];

  const groups = new Map();
  items.forEach((item, idx) => {
    const key = getItemInvoiceKey(item);
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push({ item, originalIndex: idx });
  });

  const resultItems = [...items];

  groups.forEach((groupEntries) => {
    const groupItems = groupEntries.map(e => e.item);
    const allocated = allocateOtherFees(groupItems, getInvoiceOtherFees(groupItems), method);
    groupEntries.forEach((entry, idxInGroup) => {
      resultItems[entry.originalIndex] = allocated[idxInGroup];
    });
  });

  return resultItems;
}

export function deleteReceiptItem(items, index, method) {
  if (!items[index] || items.length <= 1) return items;
  const invoiceKey = getItemInvoiceKey(items[index]);
  const invoiceItems = items.filter(item => getItemInvoiceKey(item) === invoiceKey);
  const remaining = items.filter((_, idx) => idx !== index);
  const allocated = allocateOtherFees(
    remaining.filter(item => getItemInvoiceKey(item) === invoiceKey),
    getInvoiceOtherFees(invoiceItems),
    method
  );
  let invoiceIndex = 0;
  return remaining.map(item => getItemInvoiceKey(item) === invoiceKey ? allocated[invoiceIndex++] : item);
}

function cleanProductName(name, preserveLeadingDigits = false) {
  if (!name) return '';
  return name
    .replace(/(?:PT\.?\s*)?Shopee(?:\s+International)?(?:\s+Indonesia)?/gi, '')
    .replace(/\b(?:O\s*R\s*D\s*E\s*R\s*R\s*E\s*C\s*E\s*I\s*P\s*T|ORDER\s*RECEIPT|INFO\s*PRODUK|JUMLAH|HARGA\s*SATUAN|TOTAL\s*HARGA)\b/gi, '')
    .replace(/\bNo\.?\s*Produk\s+Variasi(?:\s+Harga(?:\s+Produk)?)?(?:\s+Kuantitas)?(?:\s+Subtotal)?\b/gi, '')
    .replace(/\b(?:No\.\s*Nama\s*Produk|Kuantitas|RINCIAN\s*BARANG|DAFTAR\s*PESANAN)\b/gi, '')
    .replace(/(?:Berat\s*:?\s*\d+\s*(?:gr|gram|kg|ons)?)/gi, '')
    .replace(/\b(?:Proteksi\s*Produk|Asuransi\s*Pengiriman)\b/gi, '')
    .replace(/(?:Catatan\s*(?:Pesanan|Pembeli)?\s*:?[^\n\r]*)/gi, '')
    .replace(/Variasi\s*:\s*Default/gi, '')
    .replace(new RegExp('Variasi\\s*:\\s*', 'gi'), '- ')
    .replace(preserveLeadingDigits ? /^[\s.:\-+|]+/ : /^[\s\d.:\-+|]+/, '')
    .replace(/[\s.:\-+|]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripShopeeVariation(text) {
  return text.replace(/(?:^|[^\S\r\n])Variasi[^\S\r\n]*:[^\r\n]*/gim, '').trim();
}

function isShopeeTableHeader(line) {
  return /^No\.?\s*Produk\s+Variasi(?:\s+(?:Harga(?:\s+Produk)?|Kuantitas|Subtotal))*$/i.test(line);
}

const shopeeSummaryLabel = /^(?:Total\s+Pesanan(?:\s*\(\d+\s*produk\))?|Total\s+Kuantitas(?:\s*\([^)]*\))?(?:\s+\d+\s+produk)?|Total\s+(?:Pembayaran|Belanja|Tagihan|Harga|Ongkos\s*Kirim|Biaya(?:\s+(?:Jasa|Layanan|Penanganan))?)|Subtotal(?:\s+(?:Pesanan|Pengiriman|Produk|Harga\s+Produk|Barang|Biaya\s+Layanan))?|Ongkos\s*Kirim|Pengiriman|Biaya(?:\s+(?:Penanganan|Layanan|Jasa|Admin))?|Voucher\s+(?:Toko|Shopee|Gratis\s+Ongkir)|Diskon(?:\s+(?:Toko|Shopee|Gratis\s+Ongkir))?)/i;
const shopeeNegativeAmount = /(?:^|\s)(?:-(?:Rp\.?|IDR)\s*\d[\d.,]*|(?:Rp\.?|IDR)-\s*\d[\d.,]*|-\d{1,3}(?:[.,]\d{3})+)(?!\s+\(?(?:pcs|pc|buah|lembar|pack|set|unit|meter|lusin|biji|lbr|g|ml|l|gr|gram|kg|m|cm|mm)\b\)?)(?=\s|$)/i;
const shopeeDiscountAmount = /^(?:Voucher|Diskon|Potongan|Cashback|Koin)\b(?:\s+\S+)*?\s+-\s+(?:(?:Rp\.?|IDR)\s*)?\d[\d.,]*\s*$/i;

function isShopeeSummaryLine(line) {
  if (shopeeNegativeAmount.test(line) || shopeeDiscountAmount.test(line)) return true;
  const label = line.match(shopeeSummaryLabel);
  if (!label) return false;
  const rest = line.slice(label[0].length).trim();
  return rest === '' || /^[:=]$/.test(rest) || /^[:=]?\s*-?\s*(?:(?:Rp\.?|IDR)\s*)?\d[\d.,]*\s*$/i.test(rest);
}

function isShopeeTableEnd(line) {
  return isShopeeSummaryLine(normalizeOcrRupiah(line)) || /^(?:Catatan\b|Nota\s+Pesanan$|End of receipt$)/i.test(line);
}

const shopeeCurrency = /\b(?:Rp\.?|IDR)\s*(\d[\d.,]*)/gi;
const shopeeOrderHeaderLabel = /No\.?[^\S\r\n]*Pesanan[^\S\r\n]+Tanggal[^\S\r\n]+Transaksi/i;
const minShopeeNameLength = 2;

function findReorderedShopeeAmounts(rowText) {
  const pattern = /(?:^|\s)(?=((?:\d{1,4}\s+(?:Rp\.?|IDR)\s*[\d.,]+\s+(?:Rp\.?|IDR)\s*[\d.,]+|(?:Rp\.?|IDR)\s*[\d.,]+\s+(?:Rp\.?|IDR)\s*[\d.,]+\s+\d{1,4})(?=\s|$)))/gi;
  for (const match of rowText.matchAll(pattern)) {
    const text = match[1];
    const amounts = [...text.matchAll(shopeeCurrency)].map(amount => parseNominal(amount[1]));
    const qty = Number(text.replace(shopeeCurrency, '').trim());
    const [basePrice, baseTotal] = amounts.sort((a, b) => a - b);
    if (qty > 0 && compareMoney(qty * basePrice, baseTotal) === 0) {
      return { index: match.index + match[0].length, length: text.length, qty, basePrice, baseTotal };
    }
  }
  return null;
}

function findShopeeRowAmounts(rowText, quantityFirst) {
  if (quantityFirst) {
    const pattern = /(?:^|\s)(?=((\d{1,4})\s+(?:Rp\.?|IDR)?\s*(\d[\d.,]*)\s+(?:Rp\.?|IDR)?\s*(\d[\d.,]*))(?=\s|$))/gi;
    const matches = [...rowText.matchAll(pattern)].reverse();
    for (const match of matches) {
      const qty = Number(match[2]);
      const basePrice = parseNominal(match[3]);
      const baseTotal = parseNominal(match[4]);
      if (qty > 0 && basePrice > 0 && compareMoney(qty * basePrice, baseTotal) === 0) {
        return { index: match.index + match[0].length, length: match[1].length, qty, basePrice, baseTotal };
      }
    }
  }
  const amountPattern = /(?:Rp\.?|IDR)?\s*([\d.,]+)\s+(\d{1,4})\s+(?:Rp\.?|IDR)?\s*([\d.,]+)/gi;
  const candidates = [];
  let match;
  while ((match = amountPattern.exec(rowText)) !== null) {
    const previous = rowText[match.index - 1];
    const startsAtBoundary = match.index === 0 || !/[\d.,A-Za-z]/.test(previous);
    if (startsAtBoundary) {
      candidates.push({
        index: match.index,
        length: match[0].length,
        text: match[0],
        basePrice: parseNominal(match[1]),
        qty: parseInt(match[2], 10),
        baseTotal: parseNominal(match[3])
      });
    }
    amountPattern.lastIndex = match.index + 1;
  }
  const validCandidates = candidates.filter(candidate => (
    candidate.qty > 0 &&
    candidate.basePrice > 0 &&
    compareMoney(candidate.qty * candidate.basePrice, candidate.baseTotal) === 0
  ));
  const currencyCandidates = candidates.filter(candidate => /^(?:Rp\.?|IDR)/i.test(candidate.text));
  const validCurrencyCandidates = validCandidates.filter(candidate => /^(?:Rp\.?|IDR)/i.test(candidate.text));
  const reversed = currencyCandidates.findLast(({ qty, basePrice, baseTotal }) =>
    qty > 0 && compareMoney(qty * baseTotal, basePrice) === 0
  );
  return validCurrencyCandidates[validCurrencyCandidates.length - 1] ||
    (reversed && { ...reversed, basePrice: reversed.baseTotal, baseTotal: reversed.basePrice }) ||
    findReorderedShopeeAmounts(rowText) ||
    validCandidates[validCandidates.length - 1] ||
    currencyCandidates[currencyCandidates.length - 1] ||
    candidates[candidates.length - 1];
}

function findShopeePricePair(rowText) {
  const match = rowText.match(/\b(?:Rp\.?|IDR)\s*(\d[\d.,]*)\s+(?:Rp\.?|IDR)\s*(\d[\d.,]*)\s*$/i);
  if (!match) return null;
  const basePrice = parseNominal(match[1]);
  const baseTotal = parseNominal(match[2]);
  if (basePrice > 0 && baseTotal >= basePrice) {
    return { index: match.index, length: match[0].length, basePrice, baseTotal };
  }
  return null;
}

function findShopeeTableRowAmounts(rowText, quantityFirst) {
  return findShopeeRowAmounts(rowText, quantityFirst) || findShopeePricePair(rowText);
}

function pdfTextLines(items) {
  const lines = [];
  let lastY = null;
  let line = { text: '', items: [] };
  for (const item of items) {
    if (!item.transform || typeof item.str !== 'string') continue;
    const y = Math.round(item.transform[5]);
    if (lastY !== null && Math.abs(y - lastY) > 3) {
      if (line.text.trim()) lines.push(line);
      line = { text: '', items: [] };
    }
    line.text += (line.text && !line.text.endsWith(' ') ? ' ' : '') + item.str;
    if (item.str.trim()) line.items.push(item);
    lastY = y;
  }
  if (line.text.trim()) lines.push(line);
  return lines;
}

function joinShopeePdfTitle(title, glyphText, variationX) {
  const fragments = title.map(({ str }) => str.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const match = glyphText && glyphText.match(new RegExp(fragments.join('(\\s*)'), 'u'));
  return title.reduce((name, part, i) => {
    if (!i) return part.str.trim();
    const previous = title[i - 1];
    const nearColumnEdge = variationX - (previous.transform[4] + previous.width) <= 3 * previous.height;
    const previousText = previous.str.trim();
    const nextText = part.str.trim();
    const splitWord = nearColumnEdge && /\p{Ll}$/u.test(previousText) && /^\p{Ll}/u.test(nextText);
    const splitHyphenatedToken = /[\p{L}\p{N}]-$/u.test(previousText) && /^[\p{L}\p{N}]/u.test(nextText);
    return name + (match?.[i] === '' && (splitWord || splitHyphenatedToken) ? '' : ' ') + nextText;
  }, '');
}

export async function extractPdfPageText(page, getMetadata) {
  const { items } = await page.getTextContent();
  const lines = pdfTextLines(items);
  const pageLines = lines.map(({ text }) => text.trim());
  const headerIndex = pageLines.findIndex(isShopeeTableHeader);
  if (headerIndex < 0) return pageLines.join('\n');

  const [number, title, variation, firstAmount] = lines[headerIndex].items;
  if (!firstAmount || !/^No\.?$/i.test(number.str.trim()) ||
      !/^Produk$/i.test(title.str.trim()) || !/^Variasi$/i.test(variation.str.trim())) return pageLines.join('\n');
  const numberX = number.transform[4];
  const titleX = title.transform[4];
  const variationX = variation.transform[4];
  const amountX = (variationX + firstAmount.transform[4]) / 2;
  if (!(numberX < titleX && titleX < variationX && variationX < amountX)) return pageLines.join('\n');

  const rows = [];
  let end = headerIndex + 1;
  for (; end < lines.length; end++) {
    const text = pageLines[end];
    if (isShopeeTableEnd(text) || shopeeOrderHeaderLabel.test(text)) break;
    for (const item of lines[end].items) {
      const { str, transform } = item;
      const x = transform[4];
      if (x < (numberX + titleX) / 2) {
        if (Number(str.trim()) !== rows.length + 1) return pageLines.join('\n');
        rows.push({ title: [], amounts: [] });
      } else if (!rows.length) {
        return pageLines.join('\n');
      } else if (x < variationX - 1) {
        rows.at(-1).title.push(item);
      } else if (x >= amountX) {
        rows.at(-1).amounts.push(str.trim());
      }
    }
  }

  const quantityFirst = /\bKuantitas\b.*\bHarga\b/i.test(pageLines[headerIndex]);
  if (!rows.length || rows.some(row => !row.title.length ||
      !findShopeeRowAmounts(normalizeOcrRupiah(row.amounts.join(' ')), quantityFirst))) return pageLines.join('\n');

  let glyphText = '';
  if (rows.some(row => row.title.length > 1) && /^wkhtmltopdf\b/i.test((await getMetadata()).info.Creator ?? '')) {
    const { fnArray, argsArray } = await page.getOperatorList();
    glyphText = fnArray.flatMap((fn, i) => fn === pdfjsLib.OPS.showText
      ? argsArray[i][0].map(glyph => glyph?.unicode ?? '') : []).join('');
  }

  const itemLines = rows.map((row, i) =>
    `${i + 1} ${joinShopeePdfTitle(row.title, glyphText, variationX)} ${row.amounts.join(' ')}`
  );
  return [...pageLines.slice(0, headerIndex + 1), ...itemLines, ...pageLines.slice(end)].join('\n');
}

function findShopeeTableHeader(lines) {
  for (let i = 0; i < lines.length; i++) {
    for (let span = Math.min(3, lines.length - i); span >= 1; span--) {
      const header = lines.slice(i, i + span).join(' ');
      if (isShopeeTableHeader(header)) {
        return { headerIndex: i + span - 1, quantityFirst: /\bKuantitas\b.*\bHarga\b/i.test(header) };
      }
    }
  }
  return null;
}

function hasShopeePartialAmounts(rowText) {
  return /\b(?:Rp\.?|IDR)\s*\d/i.test(rowText);
}

function isShopeeWrappedRowLine(line, rowNumber, currentRow, nextLine, quantityFirst) {
  if (!currentRow) return false;
  const currentText = currentRow.join('\n');
  const currentHasAmounts = Boolean(findShopeeTableRowAmounts(currentText, quantityFirst));
  const lineHasAmounts = Boolean(findShopeeTableRowAmounts(line, quantityFirst));
  const nextRowNumber = (nextLine || '').match(/^(\d{1,3})[.)]?(?:\s|$)/);
  const followedBySameRowNumber = Boolean(nextRowNumber && Number(nextRowNumber[1]) === rowNumber);
  const currentHasPartialAmounts = !currentHasAmounts && hasShopeePartialAmounts(currentText);

  if (currentHasAmounts) return !lineHasAmounts && followedBySameRowNumber;
  if (followedBySameRowNumber) return !(lineHasAmounts && currentHasPartialAmounts);
  return !currentHasPartialAmounts;
}

function parseShopeeTableItems(lines) {
  const header = findShopeeTableHeader(lines);
  if (!header) return [];
  const { headerIndex, quantityFirst } = header;

  const rows = [];
  let currentRow = null;
  let linesBeforeFirstRow = [];
  let expectedRow = 1;

  for (let i = headerIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    if (isShopeeTableEnd(line) || shopeeOrderHeaderLabel.test(line)) break;

    const rowStart = line.match(/^(\d{1,3})[.)]?\s+(.+)$/);
    const loneRowNumber = line.match(/^(\d{1,3})[.)]?$/);
    let rowNumber = null;
    if (rowStart) {
      rowNumber = Number(rowStart[1]);
    } else if (loneRowNumber) {
      rowNumber = Number(loneRowNumber[1]);
    }

    let standaloneQuantity = false;
    if (rowNumber === expectedRow && loneRowNumber && currentRow && !/[.)]$/.test(line)) {
      const previous = currentRow.join(' ');
      const next = lines[i + 1] || '';
      standaloneQuantity = !findShopeeRowAmounts(previous, quantityFirst) && (
        /^(?:Rp\.?|IDR)\s*\d/i.test(next) ||
        (!next || isShopeeTableEnd(next) || /^\d{1,3}[.)]?(?:\s|$)/.test(next)) &&
          Boolean(findReorderedShopeeAmounts(`${previous} ${line}`))
      );
    }
    const startsWithWrappedTitle = rowNumber === expectedRow && rowStart &&
      isShopeeWrappedRowLine(line, rowNumber, currentRow, lines[i + 1] || '', quantityFirst);
    if (rowNumber === expectedRow && !standaloneQuantity && !startsWithWrappedTitle) {
      if (currentRow) rows.push(currentRow);
      currentRow = rowStart ? [rowStart[2]] : [];
      if (expectedRow === 1) {
        currentRow.unshift(...linesBeforeFirstRow);
        linesBeforeFirstRow = [];
      }
      expectedRow++;
      continue;
    }

    if (currentRow) {
      currentRow.push(line);
    } else {
      linesBeforeFirstRow.push(line);
    }
  }
  if (currentRow) rows.push(currentRow);

  const items = [];
  for (const rowLines of rows) {
    const rowText = rowLines.join('\n')
      .replace(/(\b\d+ml[^\n]*\s\d)\n(\d{1,2})m(?:l)?(?=\s+\d+ml\b)/gi, '$1$2ml');
    const amounts = findShopeeTableRowAmounts(rowText, quantityFirst);
    if (!amounts) continue;

    const amountStart = rowText.slice(amounts.index).search(/\S/);
    const beforeAmounts = rowText.slice(0, amounts.index + amountStart);
    const before = beforeAmounts.trimEnd();
    const after = rowText.slice(amounts.index + amounts.length);
    const onAmountsLine = !beforeAmounts.slice(before.length).includes('\n');
    const variant = onAmountsLine && before.match(/\n((?=[^\s:]*\p{L})[^\s:]+)$/u);
    const titleText = variant && before.slice(0, variant.index).trim()
      ? `${before.slice(0, variant.index)} ${after} - ${variant[1]}`
      : `${before}\n${after}`;
    const name = cleanProductName(stripShopeeVariation(titleText), true);
    if (name.length >= minShopeeNameLength) {
      items.push({
        id: `item-${items.length + 1}`,
        name,
        fullName: name,
        qty: amounts.qty,
        unit: 'Pcs',
        basePrice: amounts.basePrice,
        baseTotal: amounts.baseTotal
      });
    }
  }
  return items;
}

const shopeeQuantityMarker = /(?:^|\s)(?:[x×]\s*|(?:Qty|Jumlah|Kuantitas)\s*:\s*)([1-9]\d{0,3})(?=\s|$|Rp\b|Rp\d)/i;
const shopeeShopTotal = /^Total\s+Pesanan(?:\s*\(\d+\s*produk\))?\s*:?\s*/i;
const shopeeShopSubtotal = /^Subtotal\s+Pesanan\s*:?\s*/i;
const shopeeItemSubtotal = /^(?:Subtotal(?:\s+Barang)?|Total\s+Harga)(?=\s*(?:[:\d]|(?:Rp\.?|IDR)\s*\d|$))/i;
const shopeeColorVariation = /^(?:hitam|putih|merah|biru|hijau|kuning|ungu|oranye|cokelat|coklat|abu-abu|emas|perak|black|white|red|blue|green|yellow|purple|orange|brown|gray|grey|gold|silver|pink)$/i;
const shopeeSizeVariation = /^(?:(?:ukuran|size)\s*:\s*\S.*|X{0,3}[SL]|M|[2-9]XL)$/i;

function parseShopeeOrderItems(lines) {
  const hasQuantityMarkers = lines.some(line => shopeeQuantityMarker.test(line));
  const hasOrderSummary = lines.some(line => shopeeShopTotal.test(line)) ||
    lines.some(line => /^Subtotal\s+Barang\b/i.test(line));
  if (!hasQuantityMarkers && !hasOrderSummary) return [];
  const items = [];
  let title = '';
  let hasVariation = false;
  let qty;
  let prices = [];
  let subtotal;

  function finishItem() {
    const lastPrice = prices.at(-1);
    const previousPrice = prices.at(-2);
    const hasInlineSubtotal = qty > 1 && previousPrice > 0 && compareMoney(previousPrice * qty, lastPrice) === 0;
    const basePrice = hasInlineSubtotal ? previousPrice : lastPrice;
    const name = cleanProductName(title, true);
    if (title && name.length >= minShopeeNameLength && basePrice > 0) {
      items.push({
        id: `item-${items.length + 1}`, name, fullName: name, qty, unit: 'Pcs',
        basePrice, baseTotal: subtotal ?? (hasInlineSubtotal ? lastPrice : basePrice * (qty ?? 1))
      });
    }
    title = '';
    hasVariation = false;
    qty = undefined;
    prices = [];
    subtotal = undefined;
  }

  for (const line of lines) {
    const isItemSubtotal = shopeeItemSubtotal.test(line);
    if ((!isItemSubtotal && isShopeeSummaryLine(line)) ||
        /^(?:Shopee(?:\s|$)|Rincian\s+Pesanan|Detail\s+Pesanan|No\.?\s*(?:Invoice|Pesanan)|Nama\s+Toko|Toko\s*:|Penjual\s*:|Pembeli\s*:|Metode\s+Pembayaran|Lihat\s+Toko)/i.test(line)) {
      finishItem();
      continue;
    }
    if (/^Variasi\s*:/i.test(line)) {
      hasVariation = true;
      continue;
    }
    if (title && hasVariation && !prices.length && shopeeSizeVariation.test(line)) continue;

    const visibleLine = line.replace(/~~[^~]+~~/g, '').trim();
    const linePrices = [...visibleLine.matchAll(shopeeCurrency)].map(amount => parseNominal(amount[1]));
    const lineQty = linePrices.length || !visibleLine.replace(shopeeQuantityMarker, '').trim()
      ? visibleLine.match(shopeeQuantityMarker)
      : null;
    if (isItemSubtotal) {
      if (linePrices.length) subtotal = linePrices[0];
    } else if (lineQty || linePrices.length) {
      const titleAndVariation = visibleLine.replace(shopeeCurrency, '').replace(shopeeQuantityMarker, '').trim();
      const inlineTitle = stripShopeeVariation(titleAndVariation);
      if (/\p{L}/u.test(inlineTitle) && !/^Harga(?:\s+Satuan)?\s*:?$/i.test(inlineTitle)) {
        finishItem();
        title = inlineTitle;
      }
      if (inlineTitle !== titleAndVariation) hasVariation = true;
      if (lineQty) qty = Number(lineQty[1]);
      prices.push(...linePrices);
    } else if (/\p{L}/u.test(line)) {
      const lineTitle = stripShopeeVariation(line);
      if (title && !hasVariation && lineTitle === line && !prices.length && /^\S+(?:,\s*\S+)*$/.test(line)) {
        if (qty !== undefined || shopeeColorVariation.test(lineTitle)) {
          hasVariation = true;
        } else {
          title += ` ${lineTitle}`;
        }
      } else {
        finishItem();
        title = lineTitle;
        hasVariation = lineTitle !== line;
      }
    }
  }
  finishItem();
  return items;
}

function normalizeOcrRupiah(text) {
  return text.replace(/\bRp[^\S\r\n]*[lI|](?=[.,]?\d)/g, 'Rp1');
}

const signedInvoiceAmount = /(?:[-−]\s*)?(?:(?:Rp\.?|IDR)\s*(?:[-−]\s*)?)?\d[\d.,]*/i;
const shopeeRefundShop = /\bKunjungi\s+Toko\b/i;
const shopeeRefundSubtotal = /^Subtotal\s+Produk\b\s*:?\s*/i;
const shopeeRefundQuantity = /(?:^|\s)[x×]\s*([1-9]\d{0,3})$/i;
const shopeeRefundQuantityLine = /^[x×]\s*([1-9]\d{0,3})$/i;
const shopeeRefundLengthVariation = /^\d+(?:[.,]\d+)?\s+(?:meter|m|cm|mm)$/i;

function isShopeeCancellation(text = '') {
  return /\bPembatalan\s+(?:Diajukan|Disetujui)\b/i.test(text) &&
    /\bPengembalian\s+Dana\s+Selesai\b/i.test(text) &&
    /\bJumlah\s+Pengembalian\s+Dana\b/i.test(text);
}

function resolveShopeeRefundQuantities(items, subtotal) {
  const baseline = items.reduce((sum, { qty, basePrice }) => sum + (qty ?? 1) * basePrice, 0);
  const difference = Math.round((subtotal - baseline) * 100);
  if (difference < 0) return null;
  if (difference === 0) return [];

  const candidates = [];
  for (const [index, { qty, basePrice, inlineQuantity }] of items.entries()) {
    if (qty !== undefined || !(inlineQuantity > 1)) continue;
    const extra = Math.round((inlineQuantity - 1) * basePrice * 100);
    if (extra > 0 && extra <= difference) candidates.push({ index, extra });
  }
  const maxExtra = candidates.reduce((sum, { extra }) => sum + extra, 0);
  if (maxExtra === difference) return candidates.map(({ index }) => index);
  if (maxExtra < difference) return items.length === 1 ? [] : null;

  const maxStates = 200000;
  candidates.sort((a, b) => b.extra - a.extra);
  let remainingExtra = maxExtra;
  let matches = new Map([[0, { previous: null }]]);
  for (const { index, extra } of candidates) {
    remainingExtra -= extra;
    const minimum = difference - remainingExtra;
    const nextMatches = new Map();
    for (const [sum, previous] of matches) {
      if (sum >= minimum) nextMatches.set(sum, nextMatches.has(sum) ? null : previous);
      const added = sum + extra;
      if (added >= minimum && added <= difference) {
        nextMatches.set(added, nextMatches.has(added) || !previous ? null : { index, previous });
      }
      if (nextMatches.size > maxStates) return null;
    }
    if (!nextMatches.size || nextMatches.get(difference) === null) return null;
    matches = nextMatches;
  }
  let match = matches.get(difference);
  if (!match) return null;
  const selection = [];
  while (match.previous) {
    selection.push(match.index);
    match = match.previous;
  }
  return selection;
}

function parseShopeeCancellation(text) {
  if (!isShopeeCancellation(text)) return null;
  const lines = text.split('\n').map(line => normalizeOcrRupiah(line.trim())).filter(Boolean);
  const shop = lines.findIndex(line => shopeeRefundShop.test(line));
  const subtotal = lines.findIndex(line => shopeeRefundSubtotal.test(line));
  if (shop < 0 || subtotal <= shop + 1) return null;

  const amount = label => {
    const index = lines.findIndex(line => label.test(line));
    if (index < 0) return null;
    const inline = lines[index].replace(label, '');
    const match = [...inline.matchAll(shopeeCurrency)][0] ||
      (!/\d/.test(inline) && (lines[index + 1] || '').match(/^Rp\.?\s*(\d[\d.,]*)$/i));
    return match ? parseNominal(match[1]) : null;
  };
  const subtotalProducts = amount(shopeeRefundSubtotal);
  const totalAmount = amount(/^Total\s+Pesanan\b\s*:?\s*/i);
  const refundAmount = amount(/^Jumlah\s+Pengembalian\s+Dana\b\s*[.:]?\s*/i);
  if (!(subtotalProducts > 0) || !(totalAmount > 0) || !(refundAmount > 0)) return null;

  const shippingFee = amount(/^Biaya\s+Pengiriman\b\s*:?\s*/i);
  const serviceFee = amount(/^Biaya\s+Layanan\b\s*:?\s*/i);
  const invoiceNumber = text.match(/\bNo\.?\s*Pesanan\s*:?\s*(2[3-9]\d{4}[A-Z0-9)|]{5,15}[A-Z0-9])(?![A-Z0-9|])/i)?.[1]
    .replace(/\)/g, 'J').replace(/\|/g, 'I');
  const requestedDate = text.match(/\bDiminta\s+pada\s*:?\s*(\d{1,2}[-/.]\d{1,2}[-/.]\d{4})\b/i)?.[1];
  const transactionDate = requestedDate && normalizeDate(requestedDate);
  const shopText = lines[shop].split(shopeeRefundShop)[0].replace(/^[^\p{L}\d]+|[^\p{L}\d.)]+$/gu, '');
  const sellerName = shopText || lines[shop - 1]?.replace(/^[^\p{L}\d]+/u, '');
  const cancellationReason = lines.find(line => /^Alasan\s*:/i.test(line))?.replace(/^Alasan\s*:\s*/i, '');
  const cancelled = compareMoney(refundAmount, totalAmount) === 0;
  const products = [];
  let description = [];
  let qty;
  let basePrice;
  let variationQuantity;

  const isVariation = label => shopeeColorVariation.test(label) ||
    shopeeSizeVariation.test(label) || shopeeRefundLengthVariation.test(label);
  const finishItem = () => {
    if (description.length && basePrice > 0) {
      const inline = description.at(-1).match(shopeeRefundQuantity);
      products.push({ description, qty, basePrice, variationQuantity,
        inlineQuantity: variationQuantity ?? (inline && Number(inline[1])) });
    }
    description = [];
    qty = undefined;
    basePrice = undefined;
    variationQuantity = undefined;
  };

  for (const line of lines.slice(shop + 1, subtotal)) {
    const price = [...line.matchAll(shopeeCurrency)].at(-1);
    const withoutPrice = line.replace(shopeeCurrency, '').trim();
    const label = stripShopeeVariation(withoutPrice);
    const quantity = label.match(shopeeRefundQuantityLine);
    const hasTitle = !quantity && /\p{L}/u.test(label);
    if (basePrice && (price || (hasTitle && !isVariation(label)))) finishItem();
    if (hasTitle && !(description.length && isVariation(label))) description.push(label);
    if (label !== withoutPrice) {
      const trailing = withoutPrice.match(shopeeRefundQuantity);
      if (trailing) variationQuantity = Number(trailing[1]);
    }
    if (quantity) qty = Number(quantity[1]);
    if (price) basePrice = parseNominal(price[1]);
  }
  finishItem();
  if (!products.length) return null;

  const inlineItems = resolveShopeeRefundQuantities(products, subtotalProducts);
  if (!inlineItems) return null;
  const items = products.map(({ description, qty, basePrice, inlineQuantity, variationQuantity }, index) => {
    const inferredQty = Math.round(subtotalProducts / basePrice);
    const useInlineQuantity = inlineItems.includes(index) || (qty === undefined && inlineQuantity === 1);
    if (useInlineQuantity) {
      if (variationQuantity === undefined) {
        const label = description.pop().replace(shopeeRefundQuantity, '').trim();
        if (!description.length || !isVariation(label)) description.push(label);
      }
      qty = inlineQuantity;
    }
    qty ??= products.length === 1 && inferredQty > 0 &&
      compareMoney(inferredQty * basePrice, subtotalProducts) === 0 ? inferredQty : 1;
    const name = cleanProductName(description.join(' '), true);
    return {
      id: `item-${index + 1}`, name, fullName: name, qty, unit: 'Pcs', basePrice, baseTotal: qty * basePrice,
      cancelled, ...(cancelled && { cancellationReason: cancellationReason || 'pengembalian dana selesai' })
    };
  });
  if (items.some(item => !item.name)) return null;
  if (compareMoney(items.reduce((sum, item) => sum + item.baseTotal, 0), subtotalProducts) !== 0) return null;

  return {
    items, sellerName, invoiceNumber, subtotalProducts, shippingFee, serviceFee, totalAmount,
    ...(formatTransactionDate(transactionDate) && { transactionDate })
  };
}

const hasShopeePhotoSummary = /^[^\S\r\n]*(?:Subtotal[^\S\r\n]+Pesanan|Total\s+Pembayaran)\b/im;
const hasShopeePdfPayment = /^[^\S\r\n]*Total\s+(?:Pembayaran|Belanja|Tagihan)\b(?![^\S\r\n]*\d+[^\S\r\n]*INVOICE)/im;

function findShopeePayment(text, { allowNonPositive = false } = {}) {
  const payments = normalizeOcrRupiah(text).matchAll(/^[^\S\r\n]*Total\s+(?:Pembayaran|Belanja|Tagihan)\s*:?\s*((?:(?:Rp\.?|IDR)\s*[-−]\s*|(?:[-−]\s*)?(?:(?:Rp\.?|IDR)\s*)?)(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,3}(?:,\d{3})+|\d+(?:[.,]\d{1,2})?))(?:,-)?(?:[^\S\r\n]*\|)?[^\S\r\n]*$/gim);
  for (const payment of payments) {
    if (allowNonPositive || parseNominal(payment[1]) > 0) return payment;
  }
  return null;
}

function sumShopeeShopAmounts(lines, label) {
  const amountPattern = new RegExp(`^${signedInvoiceAmount.source}\\s*$`, 'i');
  return lines.reduce((sum, line, index) => {
    if (!label.test(line)) return sum;
    const amount = line.replace(label, '') || lines[index + 1] || '';
    const match = amount.match(amountPattern);
    return match ? (sum ?? 0) + parseNominal(match[0]) : sum;
  }, null);
}

export function isInvoiceReconciled(data) {
  if (!data?.items?.length || data.paymentTotalUnreadable || !(data.totalAmount > 0)) return false;
  if (data.items.some(item => item.isFallback || compareMoney(item.qty * item.basePrice, item.baseTotal) !== 0)) return false;
  const baseSum = data.items.reduce((sum, item) => sum + item.baseTotal, 0);
  return compareMoney(baseSum, data.subtotalProducts) === 0 && compareMoney(baseSum + data.otherFees, data.totalAmount) === 0;
}

export function parseInvoiceData(rawText, filename = '') {
  let detectedKe = '1';
  if (filename) {
    const cleanFn = filename.trim().replace(/^[^a-zA-Z0-9]+/, '').replace(/^Invoice[_\s-]*/i, '');
    const startMatch = cleanFn.match(/^(\d{1,4}(?:-\d{1,4})*)/);
    const kwMatch = filename.match(/(?:pembelian|kwitansi|kwt|ke)[^\d]*?(\d{1,4}(?:-\d{1,4})*)/i);
    if (startMatch && startMatch[1] && (!cleanFn.slice(startMatch[1].length) || /^[^0-9]/.test(cleanFn.slice(startMatch[1].length)))) {
      detectedKe = startMatch[1];
    } else if (kwMatch && kwMatch[1]) {
      detectedKe = kwMatch[1];
    }
  }

  const result = {
    platform: 'E-Commerce',
    pembelianKe: detectedKe,
    filename: filename,
    invoiceNumber: '',
    transactionDate: '',
    transactionDateText: '',
    sellerName: '',
    buyerName: 'Unit Riset Demo',
    subtotalProducts: 0,
    otherFees: 0,
    totalAmount: null,
    feeAllocationMethod: 'split_equal',

    noBukti: '2.12/PRTP-ORPA/SBKU/KWT/2026',
    tahunAnggaran: '2026',
    mataAnggaran: '521211',
    kodeOutput: '124.01.KB.6692.SDB',
    jenisPengeluaran: 'Belanja Barang Non Operasional Lainnya',
    terimaDari: 'Penanggung Jawab Anggaran SBK Risnov ORPA/Deputi Fasilitas Riset dan Inovasi - BRIN',
    namaKegiatan: 'Pembelian bahan kegiatan risnov  atas nama Peneliti Contoh Laboratorium Perangkat Elektronik CFC 2.12',
    judulPengadaanRekap: 'PENGADAAN BELANJA BAHAN',
    subJudulPengadaanRekap: 'Perancangan  - Tahap 2  a.n. Peneliti Contoh',
    keteranganBarangRekap: 'Peneliti Contoh Laboratorium Perangkat Elektronik CFC 2.12',
    kotaKwitansi: 'Tangerang Selatan',
    kotaRekap: 'Serpong',
    pejabatMenyetujui: 'Penyetuju Demo',
    nipMenyetujui: '000000000000000001',
    pejabatMembayarkan: 'Bendahara Demo',
    nipMembayarkan: '000000000000000002',
    pejabatMenerima: 'Terlampir',

    items: [],
    productDescription: '',
    rawText: rawText
  };

  const lower = (rawText + ' ' + filename).toLowerCase();

  if (lower.includes('tokopedia') || new RegExp('INV/\\d{8}/').test(rawText) || /\b\d{18}\b/.test(rawText) && /ORDER RECEIPT|TOTAL BELANJA/i.test(rawText)) {
    result.platform = 'Tokopedia';
  } else if (lower.includes('shopee') || lower.includes('shopeepay') || new RegExp('INV/SHP/', 'i').test(rawText) || /\b2[3-9][0-1]\d[0-3]\d[A-Z0-9]{6,16}\b/i.test(rawText)) {
    result.platform = 'Shopee';
  } else if (lower.includes('bukalapak') || /BL\d{10,}/.test(rawText)) {
    result.platform = 'Bukalapak';
  } else if (lower.includes('blibli')) {
    result.platform = 'Blibli';
  } else if (rawText.includes('INV/')) {
    result.platform = 'Tokopedia';
  }

  const cancellation = result.platform === 'Shopee' ? parseShopeeCancellation(rawText) : null;
  if (cancellation) {
    result.invoiceNumber = cancellation.invoiceNumber || '';
    result.transactionDate = cancellation.transactionDate || '';
    result.sellerName = cancellation.sellerName || '';
    result.shippingFee = cancellation.shippingFee;
    result.serviceFee = cancellation.serviceFee;
  }

  const shopeeOrderHeader = result.platform === 'Shopee' && rawText.match(/^[^\S\r\n]*No\.?[^\S\r\n]*Pesanan[^\S\r\n]+Tanggal[^\S\r\n]+Transaksi[^\r\n]*\r?\n\s*((?=[A-Z0-9-]*\d)[A-Z0-9-]{6,30})[^\S\r\n]+(\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2}))\b/im);
  if (!result.transactionDate && shopeeOrderHeader) {
    const date = normalizeDate(shopeeOrderHeader[2]);
    if (formatTransactionDate(date)) result.transactionDate = date;
  }

  const datePriorityPatterns = [
    /(?:Waktu\s*Pembayaran|Tanggal\s*Pembayaran|Payment\s*Time|Payment\s*Date)[\s:]+([0-9A-Za-z\s,.\/-]{6,30})/i,
    /(?:Waktu\s*(?:Pemesanan|Pesanan|Dibuat|Pengiriman|Selesai|Transaksi)|Tanggal\s*(?:Pemesanan|Pesanan|Pembelian|Transaksi|Cetak)|Order\s*(?:Time|Date)|Transaction\s*Date)[\s:]+([0-9A-Za-z\s,.\/-]{6,30})/i,
    /(?:Tanggal|Waktu|Tgl|Date)[\s:]+([0-9A-Za-z\s,.\/-]{6,30})/i,
    /(?:Waktu|Tanggal|Payment|Order)[\s\w]*[\s:]*(\d{4}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{1,2})/i,
    /(?:Waktu|Tanggal|Payment|Order)[\s\w]*[\s:]*(\d{1,2}\s*[-/.\s]\s*[A-Za-z]+\s*[-/.\s]\s*\d{2,4})/i,
    /(?:Waktu|Tanggal|Payment|Order)[\s\w]*[\s:]*(\d{1,2}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{2,4})/i
  ];

  for (const pattern of datePriorityPatterns) {
    if (result.transactionDate) break;
    const match = rawText.match(pattern);
    if (match && match[1]) {
      const norm = normalizeDate(match[1]);
      if (/^\d{2}\/\d{2}\/\d{4}$/.test(norm)) {
        result.transactionDate = norm;
        break;
      }
    }
  }

  if (!result.transactionDate) {
    const standalonePatterns = [
      /\b(\d{1,2}\s+(?:Januari|Februari|Maret|April|Mei|Juni|Juli|Agustus|September|Oktober|November|Desember|Jan|Feb|Mar|Apr|Jun|Jul|Agu|Ags|Sep|Okt|Nov|Des)\s+\d{4})\b/i,
      /\b(\d{1,2}[-/.]\d{1,2}[-/.]\d{4})\b/,
      /\b(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})\b/,
      /\b(\d{1,2}[-/.]\d{1,2}[-/.]\d{2})\b/
    ];
    for (const pattern of standalonePatterns) {
      const match = rawText.match(pattern);
      if (match && match[1]) {
        const norm = normalizeDate(match[1]);
        if (/^\d{2}\/\d{2}\/\d{4}$/.test(norm)) {
          result.transactionDate = norm;
          break;
        }
      }
    }
  }

  if (!result.transactionDate) {
    const shopeeDateMatch = rawText.match(/\b(2[3-9])(0[1-9]|1[0-2])([0-2]\d|3[01])[A-Za-z0-9]{6,16}\b/);
    if (shopeeDateMatch) {
      result.transactionDate = `${shopeeDateMatch[3]}/${shopeeDateMatch[2]}/20${shopeeDateMatch[1]}`;
    }
  }

  if (!result.transactionDate && filename) {
    const fnDateMatch = filename.match(/(\d{4})[-_.](\d{1,2})[-_.](\d{1,2})/) ||
                        filename.match(/(\d{1,2})[-_.](\d{1,2})[-_.](\d{4})/);
    if (fnDateMatch) {
      const norm = normalizeDate(fnDateMatch[0]);
      if (/^\d{2}\/\d{2}\/\d{4}$/.test(norm)) {
        result.transactionDate = norm;
      }
    }
  }

  if (!result.transactionDate) {
    result.transactionDate = '27/10/2026';
    result.transactionDateText = '27 Oktober 2026';
    result.transactionDateIsDefault = true;
  }

  result.transactionDateText = formatTransactionDate(result.transactionDate, result.transactionDateText);

  const yearMatch = result.transactionDate.match(/\d{4}/);
  if (yearMatch) {
    result.tahunAnggaran = yearMatch[0];
  }

  const tokpedInv = rawText.match(/\bINV\/\d{8}\/[A-Za-z0-9/_.\-]+\b/);
  if (tokpedInv) {
    result.invoiceNumber = tokpedInv[0];
  }

  if (!result.invoiceNumber) {
    const invExplicitMatch = rawText.match(/\b(?:No\.?[^\S\r\n]*Invoice\b|Nomor[^\S\r\n]*Invoice\b|Invoice[^\S\r\n]*(?:Number|No)\b\.?)[\s:]*(?!(?:Invoice|Nomor|Number|No|Tanggal|Date)(?![A-Za-z0-9/_.\-]))([A-Za-z0-9/_.\-]+)/i);
    if (invExplicitMatch && invExplicitMatch[1] && invExplicitMatch[1].length >= 5) {
      result.invoiceNumber = invExplicitMatch[1].trim();
    }
  }

  if (!result.invoiceNumber) {
    const pesananMatch = shopeeOrderHeader || rawText.match(/(?:No\.?\s*Pesanan|Nomor\s*Pesanan|Kode\s*Pesanan|ID\s*Pesanan|Order\s*SN|Order\s*ID)[\s:\n]*([A-Za-z0-9\-]+)/i);
    if (pesananMatch && pesananMatch[1] && pesananMatch[1].length >= 6) {
      result.invoiceNumber = pesananMatch[1].trim();
    }
  }

  if (!result.invoiceNumber) {
    const transaksiMatch = rawText.match(/(?:No\.?\s*Transaksi|Nomor\s*Transaksi|ID\s*Transaksi|No\.?\s*Tagihan|Nomor\s*Tagihan)[\s:\n]*([A-Za-z0-9\-]+)/i);
    if (transaksiMatch && transaksiMatch[1] && transaksiMatch[1].length >= 6) {
      result.invoiceNumber = transaksiMatch[1].trim();
    }
  }

  if (!result.invoiceNumber) {
    const orderReceiptMatch = rawText.match(/(?:ORDER\s*RECEIPT|Reference\s*No\.?)[\s:\n]*((?=[A-Za-z0-9\-]*\d)[0-9A-Za-z\-]{6,30})/i);
    if (orderReceiptMatch && orderReceiptMatch[1]) {
      result.invoiceNumber = orderReceiptMatch[1].trim();
    }
  }

  if (!result.invoiceNumber) {
    const numMatch = rawText.match(/\b(586\d{10,20})\b/);
    if (numMatch) {
      result.invoiceNumber = numMatch[1];
    }
  }

  if (!result.invoiceNumber && !cancellation) {
    const shopeeSnMatch = rawText.match(/\b(2[3-9][0-1]\d[0-3]\d[A-Za-z0-9]{6,16})\b/);
    if (shopeeSnMatch) {
      result.invoiceNumber = shopeeSnMatch[1];
    }
  }

  if (!result.invoiceNumber && filename) {
    const fnInvMatch = filename.match(/\b(INV[A-Za-z0-9_\-]+)\b/i) ||
                        filename.match(/\b(2[3-9][0-1]\d[0-3]\d[A-Za-z0-9]{6,16})\b/) ||
                        filename.match(/\b(586\d{10,20})\b/);
    if (fnInvMatch && fnInvMatch[1]) {
      result.invoiceNumber = fnInvMatch[1];
    }
  }

  if (!result.invoiceNumber) {
    const cleanDate = (result.transactionDate || '27/10/2026').split('/').reverse().join('');
    const randomDigits = Math.floor(10000000 + Math.random() * 90000000);
    if (result.platform === 'Shopee' || lower.includes('shopee')) {
      result.invoiceNumber = `INV/SHP/${cleanDate}/${randomDigits}`;
    } else {
      result.invoiceNumber = `INV/${cleanDate}/GEN/${randomDigits}`;
    }
  }

  const sellerPatterns = [
    /(?:Penjual\s*:|Nama\s*Penjual\s*:|Nama\s*Toko\s*:|Toko\s*:|Seller\s*:)\s*([A-Za-z0-9\s._\-&]+?)(?=\s*(?:Pembeli|Tanggal|Tujuan|Alamat|\n|$))/i
  ];
  for (const pattern of sellerPatterns) {
    if (result.sellerName) break;
    const match = rawText.match(pattern);
    if (match && match[1]) {
      result.sellerName = match[1].replace(/\s+/g, ' ').trim();
      break;
    }
  }

  if (!result.sellerName) {
    const shopHeading = rawText.split('\n').map(line => line.trim()).find(line => /^(?:TOKO|PT\.?|CV\.?)\s+\S+/i.test(line) && !line.includes(':') && !/tokopedia/i.test(line));
    if (shopHeading) result.sellerName = shopHeading;
  }

  const cfcMatch = rawText.match(/CFC\s*([\d.]+)\s*([^\n\r]+)/i);
  if (cfcMatch) {
    const cfcNum = cfcMatch[1].trim();
    const researcher = cfcMatch[2]
      .replace(new RegExp('(?:Diskon|Total|Biaya|SUBTOTAL).*$', 'i'), '')
      .replace(/(?:(?:di|pada)\s+)?(?:PT\.?\s*)?Shopee(?:\s+International)?(?:\s+Indonesia)?.*$/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    result.noBukti = `${cfcNum}/PRTP-ORPA/SBKU/KWT/${result.tahunAnggaran || '2026'}`;
    result.namaKegiatan = `Pembelian bahan kegiatan risnov atas nama ${researcher} CFC ${cfcNum}`;
    result.keteranganBarangRekap = `${researcher} CFC ${cfcNum}`;
    result.subJudulPengadaanRekap = `Perancangan  - Tahap 2  a.n. ${researcher}`;
  }

  const amountText = normalizeOcrRupiah(rawText);
  const subtotalMatch = amountText.match(/SUBTOTAL\s*HARGA\s*PRODUK[\s:]*(?:Rp\.?|IDR)?\s*([\d.,]+)/i) ||
                        amountText.match(/Subtotal\s*Produk[\s:]*(?:Rp\.?|IDR)?\s*([\d.,]+)/i) ||
                        amountText.match(/Subtotal\s*Pesanan[\s:]*(?:Rp\.?|IDR)?\s*([\d.,]+)/i);
  if (cancellation) {
    result.subtotalProducts = cancellation.subtotalProducts;
  } else if (subtotalMatch) {
    result.subtotalProducts = parseNominal(subtotalMatch[1]);
  }

  const amountAfterLabel = String.raw`[\s:]*(${signedInvoiceAmount.source})`;
  const lines = amountText.split('\n').map(l => l.trim()).filter(Boolean);
  const tableItems = parseShopeeTableItems(lines);
  const isPdf = /\.pdf$/i.test(filename);
  const needsShopeePayment = !cancellation && (result.platform === 'Shopee' || tableItems.length > 0) &&
    (/\.(?:png|jpe?g)$/i.test(filename) && hasShopeePhotoSummary.test(rawText) ||
     isPdf && hasShopeePdfPayment.test(rawText));
  const totalMatch = needsShopeePayment ? findShopeePayment(rawText, { allowNonPositive: isPdf }) :
    amountText.match(new RegExp(String.raw`TOTAL\s*BELANJA(?!\s*\d+\s*INVOICE)` + amountAfterLabel, 'i')) ||
                     amountText.match(new RegExp(String.raw`TOTAL\s*TAGIHAN(?!\s*\d+\s*INVOICE)` + amountAfterLabel, 'i')) ||
                     amountText.match(new RegExp(String.raw`TOTAL\s*PEMBAYARAN(?!\s*\d+\s*INVOICE)` + amountAfterLabel, 'i')) ||
                     amountText.match(new RegExp(String.raw`TOTAL\s*BELANJA` + amountAfterLabel, 'i'));
  if (cancellation) {
    result.totalAmount = cancellation.totalAmount;
  } else if (totalMatch) {
    result.totalAmount = parseNominal(totalMatch[1]);
  }

  const isShopeeOrder = result.platform === 'Shopee' || lines.some(line => /^Total\s+Pesanan\s*\(\d+\s*produk\)/i.test(line));
  const orderItems = !cancellation && tableItems.length === 0 && isShopeeOrder ? parseShopeeOrderItems(lines) : [];
  if (orderItems.length) {
    result.platform = 'Shopee';
    result.subtotalProducts = sumShopeeShopAmounts(lines, shopeeShopSubtotal) || result.subtotalProducts;
    if (needsShopeePayment && !isPdf && !totalMatch) {
      const statedPayment = findShopeePayment(rawText, { allowNonPositive: true });
      if (statedPayment) result.totalAmount = parseNominal(statedPayment[1]);
    }
    result.totalAmount ??= sumShopeeShopAmounts(lines, shopeeShopTotal);
  }
  const detectedItems = cancellation?.items ?? (tableItems.length ? tableItems : orderItems);
  const shouldParseLineByLine = detectedItems.length === 0;
  const itemTitle = (text) => result.platform === 'Shopee' ? stripShopeeVariation(text) : text;
  const minItemNameLength = result.platform === 'Shopee' ? minShopeeNameLength : 3;
  let pendingTitleLines = [];

  for (let i = 0; i < lines.length && shouldParseLineByLine; i++) {
    const rawLine = lines[i];

    if (/^(?:SUBTOTAL\s*HARGA\s*PRODUK|SUBTOTAL\s*PRODUK|SUBTOTAL\b|TOTAL\s*BELANJA|TOTAL\s*PEMBAYARAN|TOTAL\s*TAGIHAN|Detail\s*Pembayaran|Rincian\s*Pembayaran|Ringkasan\s*Pembayaran|Informasi\s*Pembayaran)/i.test(rawLine)) {
      break;
    }

    if (/^(?:INFO\s*PRODUK|RINCIAN\s*BARANG|RINCIAN\s*PESANAN|DAFTAR\s*PESANAN|No\.\s*Nama\s*Produk|No\.?\s*Produk\b.*\bVariasi\b|ORDER\s*RECEIPT|SHIPPING\s*RECEIPT)/i.test(rawLine)) {
      pendingTitleLines = [];
      continue;
    }

    if (/^(?:Catatan\s*Pesanan|Catatan\s*Pembeli|Catatan\b|Proteksi\s*Produk|Asuransi\s*Pengiriman|Total\s*ongkos\s*kirim|Ongkos\s*kirim|Diskon|Biaya\s*jasa|Biaya\s*layanan|Tambahan\s*$)/i.test(rawLine)) {
      pendingTitleLines = [];
      continue;
    }

    if (/^https?:\/\/|^\d+\/\d+\b|^\d{1,2}\/\d{1,2}\/\d{2,4},\s*\d{1,2}[.:]\d{2}/i.test(rawLine)) {
      pendingTitleLines = [];
      continue;
    }

    const splitQtyMatch = rawLine.match(/^(\d{1,4})\s*[x×]\s*(?:Rp\.?|IDR)\s*([\d.,]+)\s+(?:Rp\.?|IDR)?\s*([\d.,]+)$/i);
    if (splitQtyMatch) {
      const name = cleanProductName(pendingTitleLines.at(-1));
      if (name.length >= minItemNameLength && !/^(?:subtotal|total|ongkos|biaya|diskon|layanan)/i.test(name)) {
        detectedItems.push({
          id: `item-${detectedItems.length + 1}`,
          name,
          fullName: name,
          qty: Number(splitQtyMatch[1]),
          unit: 'Pcs',
          basePrice: parseNominal(splitQtyMatch[2]),
          baseTotal: parseNominal(splitQtyMatch[3])
        });
      }
      pendingTitleLines = [];
      continue;
    }

    const qtyXMatch = rawLine.match(/^(\d{1,4})\s*[x×]\s+(.+?)\s+(?:Rp\.?|IDR)?\s*([\d.,]+)\s+(?:Rp\.?|IDR)?\s*([\d.,]+)$/i);
    if (qtyXMatch) {
      const qty = parseInt(qtyXMatch[1], 10) || 1;
      const rawTitle = qtyXMatch[2].trim();
      const basePrice = parseNominal(qtyXMatch[3]);
      const baseTotal = parseNominal(qtyXMatch[4]) || (qty * basePrice);
      const combined = cleanProductName(itemTitle(rawTitle));

      if (combined.length >= minItemNameLength && !/^(?:subtotal|total|ongkos|biaya|diskon|layanan|tambahan|proteksi|asuransi)/i.test(combined)) {
        detectedItems.push({
          id: `item-${detectedItems.length + 1}`,
          name: combined,
          fullName: combined,
          qty,
          unit: 'Pcs',
          basePrice,
          baseTotal
        });
      }
      pendingTitleLines = [];
      continue;
    }

    const priceOnlyMatch = rawLine.match(/^(\d{1,4})\s+(?:Rp\.?|IDR)?\s*([\d.,]+)\s+(?:Rp\.?|IDR)?\s*([\d.,]+)$/i);
    if (priceOnlyMatch) {
      const qty = parseInt(priceOnlyMatch[1], 10) || 1;
      const basePrice = parseNominal(priceOnlyMatch[2]);
      const baseTotal = parseNominal(priceOnlyMatch[3]) || (qty * basePrice);
      const combinedTitle = cleanProductName(pendingTitleLines.join(' '));

      if (combinedTitle.length >= minItemNameLength && !/^(?:subtotal|total|ongkos|biaya|diskon|layanan|tambahan|proteksi|asuransi)/i.test(combinedTitle)) {
        detectedItems.push({
          id: `item-${detectedItems.length + 1}`,
          name: combinedTitle,
          fullName: combinedTitle,
          qty,
          unit: 'Pcs',
          basePrice,
          baseTotal
        });
      }
      pendingTitleLines = [];
      continue;
    }

    const shopeePriceMatch = rawLine.match(/^(?:Rp\.?|IDR)?\s*([\d.,]+)\s+(\d{1,4})\s+(?:Rp\.?|IDR)?\s*([\d.,]+)$/i);
    if (shopeePriceMatch) {
      const basePrice = parseNominal(shopeePriceMatch[1]);
      const qty = parseInt(shopeePriceMatch[2], 10) || 1;
      const baseTotal = parseNominal(shopeePriceMatch[3]) || (qty * basePrice);
      const combinedTitle = cleanProductName(pendingTitleLines.join(' '));

      if (combinedTitle.length >= minItemNameLength && !/^(?:subtotal|total|ongkos|biaya|diskon|layanan|tambahan|proteksi|asuransi)/i.test(combinedTitle)) {
        detectedItems.push({
          id: `item-${detectedItems.length + 1}`,
          name: combinedTitle,
          fullName: combinedTitle,
          qty,
          unit: 'Pcs',
          basePrice,
          baseTotal
        });
      }
      pendingTitleLines = [];
      continue;
    }

    const denseMatch = rawLine.match(/^(.+?)\s+(\d{1,4})\s+(?:Rp\.?|IDR)?\s*([\d.,]+)\s+(?:Rp\.?|IDR)?\s*([\d.,]+)$/i);
    if (denseMatch && !/^(?:subtotal|total|ongkos|biaya|diskon|layanan|info|tambahan|proteksi|asuransi)/i.test(denseMatch[1].trim())) {
      const rawTitle = denseMatch[1].trim();
      const qty = parseInt(denseMatch[2], 10) || 1;
      const basePrice = parseNominal(denseMatch[3]);
      const baseTotal = parseNominal(denseMatch[4]) || (qty * basePrice);

      let continuations = [];
      let j = i + 1;
      while (j < lines.length) {
        const next = lines[j].trim();
        if (/^(?:SUBTOTAL|TOTAL|Catatan|Detail|Diskon|Biaya|Ongkos|Rincian|Tambahan$)/i.test(next)) break;
        if (next.match(/^(\d{1,4})\s+(?:Rp\.?|IDR)?\s*[\d.,]+/i)) break;
        if (next.match(/^(.+?)\s+(\d{1,4})\s+(?:Rp\.?|IDR)?\s*([\d.,]+)/i)) break;
        if (next.match(/^(?:Rp\.?|IDR)?\s*[\d.,]+\s+\d{1,4}\s+(?:Rp\.?|IDR)?\s*([\d.,]+)/i)) break;
        continuations.push(itemTitle(next));
        j++;
      }

      const combined = cleanProductName([itemTitle(rawTitle), ...continuations].join(' '));
      if (combined.length >= minItemNameLength) {
        detectedItems.push({
          id: `item-${detectedItems.length + 1}`,
          name: combined,
          fullName: combined,
          qty,
          unit: 'Pcs',
          basePrice,
          baseTotal
        });
      }
      pendingTitleLines = [];
      i = j - 1;
      continue;
    }

    if (!/^(?:ORDER\s*RECEIPT|INFO\s*PRODUK|JUMLAH|HARGA\s*SATUAN|TOTAL\s*HARGA|No\.\s*Nama\s*Produk|SHIPPING\s*RECEIPT)$/i.test(rawLine)) {
      const titleLine = itemTitle(rawLine);
      if (titleLine) pendingTitleLines.push(titleLine);
    }
  }

  if (detectedItems.length === 0) {
    const itemRows = [...amountText.matchAll(/([A-Za-z0-9\s._\-+|()]{4,120})\s+(\d+)\s+(?:Rp\.?)\s*([\d.,]+)\s+(?:Rp\.?)\s*([\d.,]+)/gi)];
    for (const match of itemRows) {
      const name = cleanProductName(match[1]);
      const qty = parseInt(match[2], 10) || 1;
      const basePrice = parseNominal(match[3]);
      const baseTotal = parseNominal(match[4]) || (qty * basePrice);

      if (name.length >= minItemNameLength && !/^(?:subtotal|total|ongkos|biaya|diskon|layanan|info|tambahan)/i.test(name)) {
        detectedItems.push({
          id: `item-${detectedItems.length + 1}`,
          name: name,
          fullName: name,
          qty,
          unit: 'Pcs',
          basePrice,
          baseTotal
        });
      }
    }
  }

  if (detectedItems.length === 0) {
    let fallbackNames = [];
    if (filename) {
      const cleanFn = filename
        .replace(/\.[^/.]+$/, '')
        .replace(/^\d{1,4}(?:-\d{1,4})*\s*/, '')
        .replace(/^(?:invoice|bukti|kwt|kwitansi|struk|nota)[_\-\s]*/i, '')
        .trim();
      if (cleanFn.includes(' + ')) {
        fallbackNames = cleanFn.split(' + ').map(s => s.trim()).filter(Boolean);
      } else if (cleanFn.length >= 3) {
        fallbackNames = [cleanFn];
      }
    }

    if (fallbackNames.length === 0) {
      fallbackNames = ['Bahan Kegiatan Riset & Pengujian'];
    }

    const itemPrice = result.totalAmount > 0 ? Math.round(result.totalAmount / fallbackNames.length) : 0;
    fallbackNames.forEach((fnName, idx) => {
      detectedItems.push({
        id: `item-default-${idx + 1}`,
        isFallback: true,
        name: fnName,
        fullName: fnName,
        qty: 1,
        unit: 'Pcs',
        basePrice: itemPrice,
        baseTotal: itemPrice
      });
    });
  }

  if (result.platform === 'Shopee' || tableItems.length) {
    for (const item of detectedItems) {
      if (item.qty !== undefined) continue;
      const inferredQty = Math.round(item.baseTotal / item.basePrice);
      item.qty = Number.isSafeInteger(inferredQty) && inferredQty > 1 &&
        compareMoney(inferredQty * item.basePrice, item.baseTotal) === 0 ? inferredQty : 1;
    }
  }
  const baseItemsSum = detectedItems.reduce((acc, it) => acc + (Number(it.baseTotal) || 0), 0);
  if (result.subtotalProducts === 0) {
    result.subtotalProducts = baseItemsSum;
  }
  if (needsShopeePayment && !(result.totalAmount > 0)) result.paymentTotalUnreadable = true;
  result.totalAmount ??= result.subtotalProducts;

  result.otherFees = result.totalAmount - baseItemsSum;
  result.items = allocateOtherFees(detectedItems, result.otherFees, result.feeAllocationMethod);
  result.productDescription = result.items.map(it => it.name).join(', ');

  if (result.namaKegiatan) {
    result.namaKegiatan = result.namaKegiatan
      .replace(/(?:(?:di|pada)\s+)?(?:PT\.?\s*)?Shopee(?:\s+International)?(?:\s+Indonesia)?/gi, '')
      .replace(/\bShopee(?:Pay)?\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
  if (result.keteranganBarangRekap) {
    result.keteranganBarangRekap = result.keteranganBarangRekap
      .replace(/(?:(?:di|pada)\s+)?(?:PT\.?\s*)?Shopee(?:\s+International)?(?:\s+Indonesia)?/gi, '')
      .replace(/\bShopee(?:Pay)?\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
  if (result.subJudulPengadaanRekap) {
    result.subJudulPengadaanRekap = result.subJudulPengadaanRekap
      .replace(/(?:(?:di|pada)\s+)?(?:PT\.?\s*)?Shopee(?:\s+International)?(?:\s+Indonesia)?/gi, '')
      .replace(/\bShopee(?:Pay)?\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  return result;
}

export function prepareSingleSampleInvoice(sample) {
  return mergeInvoiceData([{ ...parseInvoiceData(sample.rawText, sample.filename), ...sample }]);
}

export function mergeInvoiceData(parsedList) {
  if (!parsedList || parsedList.length === 0) return null;
  if (parsedList.length === 1) {
    const first = parsedList[0];
    const items = first.items || [];
    if (items.length === 1) {
      const it = items[0];
      const qty = Number(it.qty) || 1;
      const total = Number(first.totalAmount) || Number(it.total) || 0;
      const unitPrice = Math.round(total / qty);
      const extraFee = total - (Number(it.baseTotal) || 0);
      return {
        ...first,
        items: [{
          ...it,
          invoiceIndex: 0,
          invoiceItemIndex: 0,
          invoiceItemCount: 1,
          invoiceTotalAmount: total,
          invoiceOtherFees: extraFee,
          extraFee,
          total,
          unitPrice
        }]
      };
    } else if (items.length > 1) {
      const baseSum = items.reduce((acc, it) => acc + (Number(it.baseTotal) || 0), 0);
      const otherFees = (Number(first.totalAmount) || 0) - baseSum;
      const allocated = allocateOtherFees(items, otherFees, first.feeAllocationMethod || 'split_equal');
      return {
        ...first,
        items: allocated.map((it, invoiceItemIndex) => ({
          ...it,
          invoiceIndex: 0,
          invoiceItemIndex,
          invoiceItemCount: items.length,
          invoiceTotalAmount: Number(first.totalAmount) || 0,
          invoiceOtherFees: otherFees
        }))
      };
    }
    return first;
  }

  const first = parsedList[0];
  const combinedItems = [];
  let totalSubtotal = 0;
  let totalOtherFees = 0;
  let totalAmount = 0;

  const invoiceNumbers = [];
  const sellerNames = [];
  const platforms = new Set();
  const rawTexts = [];

  let chosenDate = first.transactionDate || '';
  let chosenDateText = first.transactionDateText || '';
  let chosenTahunAnggaran = first.tahunAnggaran || '2026';
  let chosenNoBukti = first.noBukti || '';
  let chosenNamaKegiatan = first.namaKegiatan || '';
  let chosenJudulPengadaan = first.judulPengadaanRekap || 'PENGADAAN BELANJA BAHAN';
  let chosenSubJudul = first.subJudulPengadaanRekap || '';
  let chosenKetBarang = first.keteranganBarangRekap || '';
  let chosenPejabatMenyetujui = first.pejabatMenyetujui || '';
  let chosenNipMenyetujui = first.nipMenyetujui || '';
  let chosenPejabatMembayarkan = first.pejabatMembayarkan || '';
  let chosenNipMembayarkan = first.nipMembayarkan || '';

  parsedList.forEach((inv, invIdx) => {
    rawTexts.push(inv.rawText || '');
    if (inv.invoiceNumber && !invoiceNumbers.includes(inv.invoiceNumber)) {
      invoiceNumbers.push(inv.invoiceNumber);
    }
    if (inv.sellerName && !sellerNames.includes(inv.sellerName)) {
      sellerNames.push(inv.sellerName);
    }
    if (inv.platform) {
      platforms.add(inv.platform);
    }

    const invTotal = Number(inv.totalAmount) || 0;
    const invItems = inv.items || [];
    const invCount = invItems.length;
    const invBaseSum = invItems.reduce((acc, it) => acc + (Number(it.baseTotal) || 0), 0);
    const invOtherFees = invTotal - invBaseSum;

    totalSubtotal += Number(inv.subtotalProducts) || invBaseSum;
    totalOtherFees += invOtherFees;
    totalAmount += invTotal;

    if (invCount === 1) {
      const it = invItems[0];
      const qty = Number(it.qty) || 1;
      const itemTotal = invTotal;
      const unitPrice = Math.round(itemTotal / qty);
      const extraFee = itemTotal - (Number(it.baseTotal) || 0);

      combinedItems.push({
        ...it,
        id: `item-${combinedItems.length + 1}`,
        invoiceIndex: invIdx,
        invoiceItemIndex: 0,
        invoiceItemCount: 1,
        invoiceTotalAmount: invTotal,
        invoiceOtherFees: extraFee,
        sourceFile: inv.filename || `Invoice ${invIdx + 1}`,
        sourceInvoice: inv.invoiceNumber || '',
        invoiceDate: inv.transactionDateIsDefault ? '' : (inv.transactionDate || ''),
        extraFee: extraFee,
        total: itemTotal,
        unitPrice: unitPrice
      });
    } else if (invCount > 1) {
      const allocated = allocateOtherFees(invItems, invOtherFees, 'split_equal');
      allocated.forEach((it, invoiceItemIndex) => {
        combinedItems.push({
          ...it,
          id: `item-${combinedItems.length + 1}`,
          invoiceIndex: invIdx,
          invoiceItemIndex,
          invoiceItemCount: invCount,
          invoiceTotalAmount: invTotal,
          invoiceOtherFees: invOtherFees,
          sourceFile: inv.filename || `Invoice ${invIdx + 1}`,
          sourceInvoice: inv.invoiceNumber || '',
          invoiceDate: inv.transactionDateIsDefault ? '' : (inv.transactionDate || '')
        });
      });
    }

    if (inv.noBukti && inv.noBukti !== '2.12/PRTP-ORPA/SBKU/KWT/2026') {
      chosenNoBukti = inv.noBukti;
    }
    if (inv.namaKegiatan && inv.namaKegiatan !== 'Pembelian bahan kegiatan risnov  atas nama Peneliti Contoh Laboratorium Perangkat Elektronik CFC 2.12') {
      chosenNamaKegiatan = inv.namaKegiatan;
    }
    if (inv.subJudulPengadaanRekap && !chosenSubJudul) {
      chosenSubJudul = inv.subJudulPengadaanRekap;
    }
    if (inv.keteranganBarangRekap && !chosenKetBarang) {
      chosenKetBarang = inv.keteranganBarangRekap;
    }
  });

  const finalPlatform = platforms.size === 1
    ? [...platforms][0]
    : 'E-Commerce (Multi-Invoice)';

  let detectedKe = '1';
  const keList = parsedList.map(p => p.pembelianKe).filter(Boolean);
  if (keList.length > 0) {
    const nums = [];
    keList.forEach(k => {
      const parts = String(k).split('-');
      parts.forEach(p => {
        const n = parseInt(p.trim(), 10);
        if (!isNaN(n)) nums.push(n);
      });
    });
    if (nums.length === 1) {
      detectedKe = String(nums[0]);
    } else if (nums.length > 1) {
      const min = Math.min(...nums);
      const max = Math.max(...nums);
      detectedKe = min === max ? String(min) : `${min}-${max}`;
    }
  }

  const result = {
    platform: finalPlatform,
    pembelianKe: detectedKe,
    invoiceNumber: invoiceNumbers.join(', '),
    transactionDate: chosenDate,
    transactionDateText: chosenDateText,
    sellerName: sellerNames.join(', '),
    buyerName: first.buyerName || 'Unit Riset Demo',
    subtotalProducts: totalSubtotal,
    otherFees: totalOtherFees,
    totalAmount: totalAmount,
    ...(parsedList.some(invoice => invoice.paymentTotalUnreadable) && { paymentTotalUnreadable: true }),
    feeAllocationMethod: first.feeAllocationMethod || 'split_equal',

    noBukti: chosenNoBukti || '2.12/PRTP-ORPA/SBKU/KWT/2026',
    tahunAnggaran: chosenTahunAnggaran,
    mataAnggaran: first.mataAnggaran || '521211',
    kodeOutput: first.kodeOutput || '124.01.KB.6692.SDB',
    jenisPengeluaran: first.jenisPengeluaran || 'Belanja Barang Non Operasional Lainnya',
    terimaDari: first.terimaDari || 'Penanggung Jawab Anggaran SBK Risnov ORPA/Deputi Fasilitas Riset dan Inovasi - BRIN',
    namaKegiatan: chosenNamaKegiatan || first.namaKegiatan,
    judulPengadaanRekap: chosenJudulPengadaan,
    subJudulPengadaanRekap: chosenSubJudul || first.subJudulPengadaanRekap,
    keteranganBarangRekap: chosenKetBarang || first.keteranganBarangRekap,
    kotaKwitansi: first.kotaKwitansi || 'Tangerang Selatan',
    kotaRekap: first.kotaRekap || 'Serpong',
    pejabatMenyetujui: chosenPejabatMenyetujui || first.pejabatMenyetujui,
    nipMenyetujui: chosenNipMenyetujui || first.nipMenyetujui,
    pejabatMembayarkan: chosenPejabatMembayarkan || first.pejabatMembayarkan,
    nipMembayarkan: chosenNipMembayarkan || first.nipMembayarkan,
    pejabatMenerima: first.pejabatMenerima || 'Terlampir',

    items: combinedItems,
    productDescription: combinedItems.map(it => it.name).join(', '),
    rawText: rawTexts.join('\n\n--- INVOICE BARU ---\n\n'),
    sourceFiles: parsedList.map((p, idx) => ({
      name: p.filename || `Invoice ${idx + 1}`,
      pembelianKe: p.pembelianKe,
      invoiceNumber: p.invoiceNumber,
      itemCount: (p.items || []).length,
      totalAmount: p.totalAmount
    }))
  };

  return result;
}

export function removeInvoiceData(current, remainingInvoices, removedIndex, editedFields) {
  const merged = mergeInvoiceData(remainingInvoices);
  if (!merged || !current) return merged;

  const feeAllocationMethod = current.feeAllocationMethod ?? merged.feeAllocationMethod;
  const mergedItems = new Map(merged.items.map(item => [`${item.invoiceIndex}:${item.invoiceItemIndex}`, item]));
  const items = current.items.flatMap(previous => {
    if (previous.invoiceIndex === undefined) return [previous];
    if (previous.invoiceIndex === removedIndex) return [];

    const invoiceIndex = previous.invoiceIndex > removedIndex ? previous.invoiceIndex - 1 : previous.invoiceIndex;
    const item = mergedItems.get(`${invoiceIndex}:${previous.invoiceItemIndex}`);
    if (!item) return [];

    const {
      name, qty, unit, basePrice, baseTotal, extraFee, unitPrice, total, customRekapValues, cancelled, cancellationReason
    } = previous;
    return [{
      ...item, name, qty, unit, basePrice, baseTotal, extraFee, unitPrice, total,
      ...(customRekapValues && { customRekapValues }),
      ...(cancelled !== undefined && { cancelled }),
      ...(cancellationReason !== undefined && { cancellationReason })
    }];
  });
  return {
    ...merged,
    ...(editedFields?.has('keteranganBarangRekap') && { keteranganBarangRekap: current.keteranganBarangRekap }),
    ...(current.omittedRekapColumns && { omittedRekapColumns: current.omittedRekapColumns }),
    ...(current.customRekapColumns && { customRekapColumns: current.customRekapColumns }),
    feeAllocationMethod,
    items,
    ...(items.length === 0 && merged.items.length > 0 && { itemsCleared: true }),
    totalAmount: items.reduce((total, item) => total + (Number(item.total) || 0), 0),
    productDescription: items.map(item => item.name).join(', ')
  };
}

export function appendInvoiceData(current, parsedList, existingCount, editedFields) {
  if (parsedList.length === existingCount) return current;
  const merged = mergeInvoiceData(parsedList);
  if (!current) return merged;

  const overrides = Object.fromEntries([...editedFields].map(field => [field, current[field]]));
  const appendedIdentityParts = {};
  for (const field of ['invoiceNumber', 'sellerName']) {
    if (!editedFields.has(field)) continue;
    const values = new Set(current.appendedIdentityParts?.[field] ?? [current[field]]);
    for (const invoice of parsedList.slice(existingCount)) {
      if (invoice[field]) values.add(invoice[field]);
    }
    appendedIdentityParts[field] = [...values].filter(Boolean);
    overrides[field] = appendedIdentityParts[field].join(', ');
  }
  const feeAllocationMethod = overrides.feeAllocationMethod ?? merged.feeAllocationMethod;
  const addedItems = merged.items.filter(item => item.invoiceIndex >= existingCount);
  const newItems = feeAllocationMethod === 'split_equal'
    ? addedItems
    : allocateOtherFeesPerInvoice(addedItems, feeAllocationMethod);

  let existingItems = current.items;
  const firstInvoiceItem = merged.items[0];
  if (existingCount === 1 && firstInvoiceItem?.invoiceIndex === 0) {
    const firstInvoiceIds = new Set(parsedList[0].items.map(item => item.id));
    existingItems = existingItems.map(item => firstInvoiceIds.has(item.id) ? {
      invoiceIndex: 0,
      invoiceItemCount: firstInvoiceItem.invoiceItemCount,
      invoiceTotalAmount: firstInvoiceItem.invoiceTotalAmount,
      invoiceOtherFees: firstInvoiceItem.invoiceOtherFees,
      sourceFile: firstInvoiceItem.sourceFile,
      sourceInvoice: firstInvoiceItem.sourceInvoice,
      ...item,
      invoiceDate: editedFields.has('transactionDate') ? current.transactionDate : (item.invoiceDate ?? firstInvoiceItem.invoiceDate)
    } : item);
  }

  const items = [...existingItems, ...newItems];
  return {
    ...merged,
    ...overrides,
    ...(current.omittedRekapColumns && { omittedRekapColumns: current.omittedRekapColumns }),
    ...(current.customRekapColumns && { customRekapColumns: current.customRekapColumns }),
    appendedIdentityParts,
    items,
    totalAmount: items.reduce((total, item) => total + (Number(item.total) || 0), 0),
    productDescription: items.map(item => item.name).join(', ')
  };
}
