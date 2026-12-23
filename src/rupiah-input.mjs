// Helpers for rupiah inputs that show thousands separators ("1.500.000") while the form keeps plain digits ("1500000").
export const MAX_RUPIAH_DIGITS = 15

// A value coming from state or the database: a number, plain digits, or a decimal string such as "250000.00".
export function rupiahDigits(value) {
  if (value === null || value === undefined || value === '') return ''
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? String(Math.trunc(value)) : ''
  const text = String(value).trim()
  const match = /^(\d+)(\.\d+)?$/.exec(text)
  return match ? match[1].replace(/^0+(?=\d)/, '') : parseRupiahText(text)
}

// Text typed or pasted into the input: dots are thousands separators and a trailing ",00" is dropped.
export function parseRupiahText(text) {
  const digits = String(text ?? '').replace(/,\d{0,2}\s*$/, '').replace(/\D/g, '')
  return digits.replace(/^0+(?=\d)/, '').slice(0, MAX_RUPIAH_DIGITS)
}

export function formatThousands(digits) {
  return String(digits ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

export function digitsBeforeCaret(text, caret) {
  return String(text ?? '').slice(0, caret).replace(/\D/g, '').length
}

// Caret position in the formatted text right after the given number of digits.
export function caretAfterDigits(formatted, digitCount) {
  if (digitCount <= 0) return 0
  let seen = 0
  for (let index = 0; index < formatted.length; index += 1) {
    if (/\d/.test(formatted[index])) seen += 1
    if (seen === digitCount) return index + 1
  }
  return formatted.length
}
