import assert from 'node:assert/strict'
import test from 'node:test'
import { caretAfterDigits, digitsBeforeCaret, formatThousands, parseRupiahText, rupiahDigits } from './rupiah-input.mjs'

test('formatThousands puts a dot every three digits', () => {
  assert.equal(formatThousands(''), '')
  assert.equal(formatThousands('0'), '0')
  assert.equal(formatThousands('999'), '999')
  assert.equal(formatThousands('1000'), '1.000')
  assert.equal(formatThousands('1500000'), '1.500.000')
  assert.equal(formatThousands('123456789012'), '123.456.789.012')
})

test('parseRupiahText reads typed or pasted text as whole rupiah', () => {
  assert.equal(parseRupiahText('1.500.000'), '1500000')
  assert.equal(parseRupiahText('Rp 1.500.000,00'), '1500000')
  assert.equal(parseRupiahText('Rp1.250,5'), '1250')
  assert.equal(parseRupiahText('0005'), '5')
  assert.equal(parseRupiahText('0'), '0')
  assert.equal(parseRupiahText('abc'), '')
  assert.equal(parseRupiahText('9'.repeat(20)), '9'.repeat(15))
})

test('rupiahDigits accepts numbers, digit strings and decimal strings from the database', () => {
  assert.equal(rupiahDigits(null), '')
  assert.equal(rupiahDigits(''), '')
  assert.equal(rupiahDigits(250000), '250000')
  assert.equal(rupiahDigits(0), '0')
  assert.equal(rupiahDigits('250000.00'), '250000')
  assert.equal(rupiahDigits('410000'), '410000')
  assert.equal(rupiahDigits(-5), '')
})

test('caret stays after the same digit when dots are added or removed', () => {
  // Typing "5" after "1.000|" gives "1.0005" (caret 6): 5 digits before the caret, shown as "10.005".
  const digits = digitsBeforeCaret('1.0005', 6)
  assert.equal(digits, 5)
  assert.equal(caretAfterDigits('10.005', digits), 6)
  // Caret in the middle: "1.5|00.000" -> after the 2nd digit.
  assert.equal(caretAfterDigits('1.500.000', 2), 3)
  assert.equal(caretAfterDigits('1.500.000', 0), 0)
  assert.equal(caretAfterDigits('1.500', 9), 5)
})
