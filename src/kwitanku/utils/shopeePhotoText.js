const itemTableHeader = /^No Produk Variasi (Kuantitas Harga(?: Produk)?|Harga(?: Produk)? Kuantitas) Subtotal$/i;
const centerY = ({ y0, y1 }) => (y0 + y1) / 2;
const headerText = ({ words }) => words.map(word => word.text.replace(/[^\p{L}]/gu, '')).join(' ');

function rowBoundary(lines, first, second, firstProductLine) {
  let boundary = first;
  let largestGap = -Infinity;
  const expectedLastLine = firstProductLine
    ? 2 * centerY(lines[first].bbox) - centerY(firstProductLine.bbox)
    : (centerY(lines[first].bbox) + centerY(lines[second].bbox)) / 2;
  for (let i = first; i < second; i++) {
    const gap = lines[i + 1].bbox.y0 - lines[i].bbox.y1;
    if (gap > largestGap || (gap === largestGap &&
        Math.abs(centerY(lines[i].bbox) - expectedLastLine) < Math.abs(centerY(lines[boundary].bbox) - expectedLastLine))) {
      largestGap = gap;
      boundary = i;
    }
  }
  return boundary;
}

function joinProductLines(lines, variationX, textHeight) {
  let previous;
  return lines.map((words, i) => {
    const first = words[0];
    const splitWord = previous && variationX - previous.bbox.x1 <= 4 * textHeight &&
      (/\p{Ll}$/u.test(previous.text) && /^\p{Ll}/u.test(first.text) && first.in_dictionary === false ||
        /[\p{L}\p{N}]-$/u.test(previous.text) && /^[\p{L}\p{N}]/u.test(first.text));
    previous = words.at(-1);
    return (i && !splitWord ? ' ' : '') + words.map(word => word.text).join(' ');
  }).join('');
}

export function normalizeShopeePhotoText({ text, lines }, isTableEnd, findAmounts, normalizeAmounts) {
  if (!lines?.length) return text;
  const headerIndex = lines.findIndex(line => itemTableHeader.test(headerText(line)));
  if (headerIndex < 0) return text;

  const header = lines[headerIndex];
  const [number, product, variation, firstAmount] = header.words;
  const [numberX, productX, variationX, amountX] =
    [number, product, variation, firstAmount].map(word => word.bbox.x0);
  if (!(numberX < productX && productX < variationX && variationX < amountX)) return text;

  const rawLines = text.split('\n');
  const rawHeaderIndex = rawLines.findIndex(line => line.trim() === header.text.trim());
  if (rawHeaderIndex < 0) return text;
  const body = [];
  let rawEnd = rawHeaderIndex + 1;
  for (const line of lines.slice(headerIndex + 1)) {
    if (isTableEnd(line.text.trim())) break;
    while (rawEnd < rawLines.length && !rawLines[rawEnd].trim()) rawEnd++;
    if (rawEnd >= rawLines.length || rawLines[rawEnd].trim() !== line.text.trim()) return text;
    body.push(line);
    rawEnd++;
  }

  const numberEnd = (numberX + productX) / 2;
  const amountStart = (variationX + amountX) / 2;
  const textHeight = product.bbox.y1 - product.bbox.y0;
  const quantityFirst = /^\P{L}*Kuantitas/iu.test(firstAmount.text);
  const rows = [];
  for (const [lineIndex, line] of body.entries()) {
    const rowNumber = line.words.find(word => word.bbox.x0 < numberEnd);
    if (!rowNumber) continue;
    if (!/^\d{1,3}[.)]?$/.test(rowNumber.text) || parseInt(rowNumber.text, 10) !== rows.length + 1) return text;
    const amountText = normalizeAmounts(line.words.filter(word => word.bbox.x0 >= amountStart).map(word => word.text).join(' '));
    const amounts = findAmounts(amountText, quantityFirst);
    if (!amounts?.qty) return text;
    rows.push({
      lineIndex, title: [],
      amounts: amountText.slice(amounts.index, amounts.index + amounts.length).trim()
    });
  }
  if (!rows.length) return text;

  const productWords = body.map(line => line.words.filter(word => word.bbox.x0 >= numberEnd &&
    word.bbox.x0 < variationX - textHeight / 2));
  const boundaries = [];
  let start = 0;
  for (let i = 1; i < rows.length; i++) {
    const first = rows[i - 1].lineIndex;
    const productStart = body.slice(start, first + 1).find((_, j) => productWords[start + j].length);
    const boundary = rowBoundary(body, first, rows[i].lineIndex, productStart);
    boundaries.push(boundary);
    start = boundary + 1;
  }
  let rowIndex = 0;
  for (const [lineIndex, words] of productWords.entries()) {
    if (lineIndex > boundaries[rowIndex]) rowIndex++;
    if (words.length) rows[rowIndex].title.push(words);
  }
  if (rows.some(row => !row.title.length)) return text;

  const items = rows.map((row, i) => `${i + 1} ${joinProductLines(row.title, variationX, textHeight)} ${row.amounts}`);
  return [...rawLines.slice(0, rawHeaderIndex), headerText(header), ...items, ...rawLines.slice(rawEnd)].join('\n');
}
