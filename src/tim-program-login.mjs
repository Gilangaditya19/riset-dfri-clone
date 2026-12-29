// Login dengan akun Web Program (Tim Program). Web Program membuka /masuk-tim-program#token=<access token>;
// bagian # tidak dikirim ke server dan langsung dihapus dari address bar setelah dibaca.
export const timProgramHandoffPath = '/masuk-tim-program'

export function handoffToken(hash) {
  const token = new URLSearchParams(String(hash ?? '').replace(/^#/, '')).get('token')?.trim()
  return token || null
}

// Alamat Web Program dari VITE_TIM_PROGRAM_WEB_URL. Tanpa alamat yang valid, tombol ke Web Program disembunyikan.
export function timProgramWebUrl(value) {
  const text = String(value ?? '').trim()
  if (!text) return null
  try {
    const url = new URL(text)
    if (url.protocol !== 'https:' && url.hostname !== 'localhost') return null
    return (url.origin + url.pathname).replace(/\/+$/, '')
  } catch {
    return null
  }
}

export const timProgramLoginUrl = web => web ? web + '/login?ke=keuangan' : null
