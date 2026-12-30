import { normalizeNip } from './rpd.mjs'

function optionalText(value, label, max) {
  const text = String(value ?? '').trim()
  if (text.length > max) throw new Error(label + ' maksimal ' + max + ' karakter.')
  return text || null
}

// Data penanda tangan "Menyetujui" di RPD yang disimpan pada pusat riset.
export function normalizeKapusFields(fields) {
  return {
    head_name: optionalText(fields.head_name, 'Nama Kepala Pusat Riset', 150),
    head_nip: normalizeNip(fields.head_nip),
    head_title: optionalText(fields.head_title, 'Jabatan lengkap', 200),
    head_rank: optionalText(fields.head_rank, 'Pangkat/golongan', 100),
    signature_city: optionalText(fields.signature_city, 'Kota tanda tangan', 80),
  }
}

// Kontak akun sendiri (tidak tercetak di RPD).
export function normalizeContact(fields) {
  const phone = optionalText(fields.phone, 'No. HP', 40)
  if (phone && phone.length < 3) throw new Error('No. HP minimal 3 karakter.')
  const contactEmail = optionalText(fields.contact_email, 'Surel', 150)
  if (contactEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contactEmail)) throw new Error('Isi surel dengan format nama@domain.')
  return { phone, contact_email: contactEmail }
}

// Pusat riset yang dipimpin akun ini, atau null.
export function ownKapusCenter(centers, userId) {
  return centers.find(center => center.head_profile_id === userId) ?? null
}
