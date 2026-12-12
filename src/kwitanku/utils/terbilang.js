import { roundMoney } from './money.js';

export function terbilang(bilangan) {
  const nominal = roundMoney(Number(bilangan) || 0);
  const cents = Math.round(Math.abs(nominal) * 100);
  const angka = Math.floor(cents / 100);
  const sen = cents % 100;

  const kata = [
    '', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima',
    'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas'
  ];

  function konversi(n) {
    if (n < 12) {
      return kata[n];
    } else if (n < 20) {
      return kata[n - 10] + ' Belas';
    } else if (n < 100) {
      return kata[Math.floor(n / 10)] + ' Puluh ' + kata[n % 10];
    } else if (n < 200) {
      return 'Seratus ' + konversi(n - 100);
    } else if (n < 1000) {
      return kata[Math.floor(n / 100)] + ' Ratus ' + konversi(n % 100);
    } else if (n < 2000) {
      return 'Seribu ' + konversi(n - 1000);
    } else if (n < 1000000) {
      return konversi(Math.floor(n / 1000)) + ' Ribu ' + konversi(n % 1000);
    } else if (n < 1000000000) {
      return konversi(Math.floor(n / 1000000)) + ' Juta ' + konversi(n % 1000000);
    } else if (n < 1000000000000) {
      return konversi(Math.floor(n / 1000000000)) + ' Miliar ' + konversi(n % 1000000000);
    } else if (n < 1000000000000000) {
      return konversi(Math.floor(n / 1000000000000)) + ' Triliun ' + konversi(n % 1000000000000);
    }
    return '';
  }

  const hasil = `${angka ? konversi(angka) : 'Nol'} Rupiah${sen ? ` ${konversi(sen)} Sen` : ''}`;
  return (nominal < 0 && cents ? 'Minus ' : '') + hasil.replace(/\s+/g, ' ').trim();
}

export function formatRupiah(nominal, includePrefix = true, minimumFractionDigits) {
  const clean = Number(nominal) || 0;
  const formatted = clean.toLocaleString('id-ID', { minimumFractionDigits });
  return includePrefix ? `Rp ${formatted}${Number.isInteger(clean) ? ',-' : ''}` : formatted;
}

export function formatReceiptNominal(nominal, includePrefix = true) {
  const amount = roundMoney(nominal);
  return formatRupiah(amount, includePrefix, Number.isInteger(amount) ? 0 : 2);
}

const unitPriceFormat = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

export function formatUnitPrice(amount) {
  const spreadsheetPrecision = Number(amount.toPrecision(15));
  const halfRupiahTie = Math.abs(spreadsheetPrecision % 1) === 0.5;
  return unitPriceFormat.format(halfRupiahTie ? spreadsheetPrecision : amount);
}
