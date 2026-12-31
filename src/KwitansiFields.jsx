import React from 'react'
import { KWITANSI_SETTING_GROUPS, maxKwitansiSettingLength } from './kwitansi-export.mjs'

// Isian data tetap Kwitansi & Rekap Pembelian; dipakai di Pengaturan Kwitansi dan sebelum unduh kwitansi.
export default function KwitansiFields({ values, onChange, disabled }) {
  const set = (key, value) => onChange({ ...values, [key]: value })
  return <div className="kwitansi-fields">
    {KWITANSI_SETTING_GROUPS.map(([title, fields]) => <fieldset key={title} className="kwitansi-field-group" disabled={disabled}>
      <legend>{title}</legend>
      {fields.map(field => <label key={field.key} className="field"><span>{field.label}</span>
        {field.multiline
          ? <textarea rows={2} value={values[field.key] ?? ''} maxLength={maxKwitansiSettingLength} onChange={event => set(field.key, event.target.value)} />
          : <input value={values[field.key] ?? ''} maxLength={maxKwitansiSettingLength} onChange={event => set(field.key, event.target.value)} />}
      </label>)}
      {title === 'Penanda tangan' && <label className="checkbox-field">
        <input type="checkbox" checked={values.tte !== false} onChange={event => set('tte', event.target.checked)} />
        <span>Pakai gambar TT Elektronik pada penanda tangan</span>
      </label>}
    </fieldset>)}
    <p className="kwitansi-placeholder-help">Placeholder: <code>{'{nama}'}</code> periset, <code>{'{kode}'}</code> kode periset (CFC 2.4),{' '}
      <code>{'{nomor_kode}'}</code> nomor kode (2.4), <code>{'{tahun}'}</code> tahun anggaran, <code>{'{nomor}'}</code> nomor pembelian,{' '}
      <code>{'{judul}'}</code> judul proposal, <code>{'{pusat}'}</code> pusat riset, <code>{'{rpd}'}</code> nomor ajuan RPD.</p>
  </div>
}
