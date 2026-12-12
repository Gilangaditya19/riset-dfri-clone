export const optionalRekapColumns = [
  { key: 'kodeOutput', label: 'Kode Output', column: 2 },
  { key: 'mataAnggaran', label: 'Kode Akun', column: 3 },
  { key: 'transactionDate', label: 'Tanggal Pembelian', column: 9 },
  { key: 'keteranganBarangRekap', label: 'Keterangan', column: 10 }
];

export function getOmittedRekapColumns(data) {
  return new Set(optionalRekapColumns
    .filter(({ key }) => data?.omittedRekapColumns?.includes(key))
    .map(({ column }) => column));
}

export function getCustomRekapColumnLabel(column) {
  return column.label.trim() || 'Kolom Tambahan';
}
