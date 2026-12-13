export function formatSampleInvoiceLabel({ isBundle, invoiceNumber }) {
  if (isBundle) return '(2 Berkas Bundle)';

  const label = invoiceNumber.length > 15
    ? `${invoiceNumber.slice(0, 8)}…${invoiceNumber.slice(-6)}`
    : invoiceNumber;
  return `(${label})`;
}
