const formulaReference = /"(?:[^"]|"")*"|(?<![\w.])(?:(?<sheet>(?:\[[^\]]+\])?(?:'(?:[^']|'')+'|[\w.]+)(?::(?:'(?:[^']|'')+'|[\w.]+))?)!)?(?:(?<first>\$?[A-Z]{1,3}\$?\d+)(?::(?<last>\$?[A-Z]{1,3}\$?\d+))?|(?<firstColumn>\$?[A-Z]{1,3}):(?<lastColumn>\$?[A-Z]{1,3}))(?![\w.(])|\[[^\]]*\]/gi;
const maxExcelColumn = 16384;

export function remapRekapReferences(formula, worksheet, omitted, columnAt) {
  if (typeof formula !== 'string') return formula;
  return formula.replace(formulaReference, (...args) => {
    const { sheet, first = args.at(-1).firstColumn, last = args.at(-1).lastColumn } = args.at(-1);
    if (!first || (sheet && sheet.replace(/^'|'$/g, '').replace(/''/g, "'").toLowerCase() !== worksheet.name.toLowerCase())) {
      return args[0];
    }
    function parseAddress(address) {
      const [, absolute, letters, row = ''] = address.match(/^(\$?)([A-Z]+)(\$?\d+)?$/i);
      const column = [...letters.toUpperCase()].reduce((number, letter) => number * 26 + letter.charCodeAt(0) - 64, 0);
      return { absolute, column, row };
    }
    const formatAddress = ({ absolute, column, row }) => `${absolute}${worksheet.getColumn(columnAt(column)).letter}${row}`;
    const qualifier = sheet ? `${sheet}!` : '';
    const left = parseAddress(first);
    if (left.column > maxExcelColumn) return args[0];
    if (!last) return omitted.has(left.column) || columnAt(left.column) > maxExcelColumn
      ? '#REF!' : `${qualifier}${formatAddress(left)}`;

    const right = parseAddress(last);
    if (right.column > maxExcelColumn) return args[0];
    const step = left.column <= right.column ? 1 : -1;
    while (omitted.has(left.column) && left.column !== right.column) left.column += step;
    while (omitted.has(right.column) && right.column !== left.column) right.column -= step;
    if (omitted.has(left.column) || columnAt(left.column) > maxExcelColumn || columnAt(right.column) > maxExcelColumn) return '#REF!';
    return `${qualifier}${formatAddress(left)}:${formatAddress(right)}`;
  });
}
