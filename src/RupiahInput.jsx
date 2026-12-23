import React, { useEffect, useLayoutEffect, useRef } from 'react'
import { caretAfterDigits, digitsBeforeCaret, formatThousands, parseRupiahText, rupiahDigits } from './rupiah-input.mjs'

// Text input for whole rupiah that shows thousands separators while typing ("1.500.000").
// onValueChange receives plain digits ("1500000"); with `name`, a hidden input submits the same digits in FormData.
export default function RupiahInput({ value, onValueChange, name, min, required, readOnly, placeholder = '0', ...rest }) {
  const input = useRef(null)
  const pendingCaret = useRef(null)
  const digits = rupiahDigits(value)
  const display = formatThousands(digits)

  useLayoutEffect(() => {
    const element = input.current
    if (pendingCaret.current === null || !element || element.ownerDocument.activeElement !== element) return
    const position = caretAfterDigits(display, pendingCaret.current)
    pendingCaret.current = null
    element.setSelectionRange(position, position)
  }, [display])

  useEffect(() => {
    const element = input.current
    if (!element) return
    const tooSmall = min !== undefined && digits !== '' && Number(digits) < Number(min)
    element.setCustomValidity(tooSmall ? 'Nominal minimal Rp' + formatThousands(String(min)) + '.' : '')
  }, [digits, min])

  return <span className="rupiah-input">
    <span className="rupiah-prefix" aria-hidden="true">Rp</span>
    <input {...rest} ref={input} type="text" inputMode="numeric" autoComplete="off" value={display} placeholder={placeholder}
      required={required} readOnly={readOnly}
      onKeyDown={event => {
        rest.onKeyDown?.(event)
        // Backspace/Delete next to a separator would only remove the dot, which formatting puts back: skip over it.
        const element = event.currentTarget
        const { selectionStart: start, selectionEnd: end } = element
        if (readOnly || start === null || start !== end) return
        if (event.key === 'Backspace' && element.value[start - 1] === '.') element.setSelectionRange(start - 1, start - 1)
        if (event.key === 'Delete' && element.value[start] === '.') element.setSelectionRange(start + 1, start + 1)
      }}
      onChange={event => {
        const element = event.target
        pendingCaret.current = digitsBeforeCaret(element.value, element.selectionStart ?? element.value.length)
        onValueChange?.(parseRupiahText(element.value))
      }} />
    {name && <input type="hidden" name={name} value={digits} />}
  </span>
}
