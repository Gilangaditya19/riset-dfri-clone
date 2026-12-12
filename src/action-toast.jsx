import React, { useEffect, useId, useRef, useState } from 'react'
import toast, { Toaster } from 'react-hot-toast'

export function ActionToaster() {
  return <Toaster position="top-center" toastOptions={{
    className: 'dfri-toast',
    duration: 4500,
    success: { iconTheme: { primary: '#1e3a7b', secondary: '#fff' } },
    error: { iconTheme: { primary: '#a7202b', secondary: '#fff' } },
  }} />
}

function Confirmation({ title, detail, label, destructive, noteLabel, initialNote, finish }) {
  const cancel = useRef(null)
  const titleId = useId()
  const [error, setError] = useState('')
  useEffect(() => { cancel.current?.focus() }, [])
  return <form className="toast-confirmation" role="alertdialog" aria-labelledby={titleId}
    onKeyDown={event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        finish(null)
      }
    }}
    onSubmit={event => {
      event.preventDefault()
      const note = noteLabel ? String(new FormData(event.currentTarget).get('note')).trim() : ''
      if (noteLabel && !note) { setError('Isi catatan penolakan.'); return }
      finish({ note })
    }}>
    <strong id={titleId}>{title}</strong>
    {detail && <span>{detail}</span>}
    {noteLabel && <label>{noteLabel}<textarea name="note" defaultValue={initialNote} required rows={3} onChange={() => setError('')} /></label>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="actions">
      <button ref={cancel} type="button" className="button" onClick={() => finish(null)}>Batal</button>
      <button className={'button ' + (destructive ? 'danger' : 'primary')}>{label}</button>
    </div>
  </form>
}

export function useActionConfirmation() {
  const pending = useRef(null)
  useEffect(() => () => pending.current?.(null, false), [])
  return options => new Promise(resolve => {
    pending.current?.(null, false)
    const trigger = document.activeElement
    let id
    const finish = (result, restoreFocus = true) => {
      if (pending.current !== finish) return
      pending.current = null
      toast.remove(id)
      if (restoreFocus && trigger?.isConnected) trigger.focus({ preventScroll: true })
      resolve(result)
    }
    pending.current = finish
    id = toast.custom(<Confirmation {...options} finish={finish} />, { duration: Infinity })
  })
}
