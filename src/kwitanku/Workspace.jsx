import React, { useCallback, useState } from 'react'
import { createPortal } from 'react-dom'
import '@fontsource/andika/400.css'
import '@fontsource/andika/700.css'
import '@fontsource/trirong/400.css'
import '@fontsource/trirong/600.css'
import '@fontsource/trirong/700.css'
import '@fontsource-variable/source-code-pro'
import App from './App.jsx'
import styles from './index.css?inline'

export default function Workspace() {
  const [shadow, setShadow] = useState(null)
  const mount = useCallback(node => {
    if (node) setShadow(node.shadowRoot ?? node.attachShadow({ mode: 'open' }))
  }, [])

  return <div ref={mount} className="kwitanku-workspace">
    {shadow && createPortal(<><style>{styles}</style><App /></>, shadow)}
  </div>
}
