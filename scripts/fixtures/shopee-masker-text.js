const titleLines = [
  'Masker 9502+ Particulate Respirator N95 Ma',
  'sker Harga Tercantum per BOX (isi 50 Pcs)Or',
  'iginal'
];

export const maskerTitle = 'Masker 9502+ Particulate Respirator N95 Masker Harga Tercantum per BOX (isi 50 Pcs)Original';

export function makeShopeePdfPage(productLines, glyphText) {
  const items = [
    ['Shopee', 80, 600],
    ['Subtotal Pesanan Rp1.728.000', 80, 590],
    ['Total Pembayaran Rp1.745.500', 80, 580],
    ['No.', 81, 481], ['Produk', 113, 481], ['Variasi', 296, 481],
    ['Harga Produk', 352, 481], ['Kuantitas', 413, 481], ['Subtotal', 461, 481],
    ['1', 81, 455],
    ...productLines.map(([text, width], i) => [text, 113, 466 - 11 * i, width]),
    ['3M', 296, 466], ['9502+ Bo', 296, 455], ['x', 296, 444],
    ['Rp432.000', 357, 455], ['4', 428, 455], ['Rp1.728.000', 453, 455],
    ['Nota Pesanan', 80, 663],
    ['[redacted footer]', 80, 450],
    ['End of receipt', 80, 400]
  ];

  return {
    getTextContent: async () => ({
      items: items.map(([str, x, y, width]) => ({ str, transform: [1, 0, 0, 1, x, y], width, height: 7.3 }))
    }),
    getOperatorList: async () => ({
      fnArray: [44],
      argsArray: [[Array.from(glyphText, unicode => ({ unicode }))]]
    })
  };
}

export const maskerPage = makeShopeePdfPage(titleLines.map((line, i) => [line, [165, 165, 20][i]]), titleLines.join(''));
