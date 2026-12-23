import { normalizeNip } from './rpd.mjs'

export const SPPD_STATUS_LABELS = { DRAFT: 'Draf', PENDING: 'Menunggu Verifikasi', APPROVED: 'Disetujui', REJECTED: 'Perlu Perbaikan' }

// Each transport type names what the detail field should hold, so researchers know what to write.
export const SPPD_TRANSPORT_TYPES = {
  PESAWAT: { label: 'Pesawat', detail: 'Maskapai dan nomor penerbangan', placeholder: 'Garuda Indonesia GA-404 (pergi), GA-405 (pulang)' },
  KERETA: { label: 'Kereta', detail: 'Nama kereta dan kelas', placeholder: 'Argo Bromo Anggrek, Eksekutif' },
  RODA_4: { label: 'Kendaraan roda 4', detail: 'Keterangan kendaraan', placeholder: 'Mobil dinas B 1234 XYZ / sewa / pribadi' },
  RODA_2: { label: 'Kendaraan roda 2', detail: 'Keterangan kendaraan', placeholder: 'Motor pribadi B 5678 ABC' },
}

export const MAX_SPPD_TRAVELERS = 30
const MAX_AMOUNT = 9007199254740991
const DAY_MS = 24 * 60 * 60 * 1000

const text = value => String(value ?? '').trim()
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z'))
const isTime = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value)

// Days are counted inclusively (berangkat and pulang on the same day = 1 day, 0 nights).
export function sppdDuration(departureDate, returnDate) {
  if (!isDate(departureDate) || !isDate(returnDate)) return { days: 0, nights: 0 }
  const days = Math.round((Date.parse(returnDate + 'T00:00:00Z') - Date.parse(departureDate + 'T00:00:00Z')) / DAY_MS) + 1
  return days > 0 ? { days, nights: days - 1 } : { days: 0, nights: 0 }
}

const amount = value => {
  const number = Number(value)
  return Number.isSafeInteger(number) && number >= 0 ? number : 0
}

// Uang harian per orang per hari, penginapan per orang per malam, transport as one total for everyone (pergi-pulang).
export function sppdCosts(request) {
  const travelers = Array.isArray(request.travelers) ? request.travelers.length : 0
  const { days, nights } = sppdDuration(request.departure_date, request.return_date)
  const daily = amount(request.daily_allowance_rate) * travelers * days
  const lodging = amount(request.lodging_rate) * travelers * nights
  const transport = amount(request.transport_cost)
  return { travelers, days, nights, daily, lodging, transport, total: daily + lodging + transport }
}

function rupiahInput(value, label) {
  const raw = String(value ?? '').replace(/[.\s]/g, '')
  if (raw === '') return 0
  const number = Number(raw)
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(number) || number > MAX_AMOUNT) throw new Error(label + ' harus berupa rupiah bulat 0 atau lebih.')
  return number
}

// Validates the form and returns the columns stored in sppd_requests (without researcher/proposal/status).
export function normalizeSppdInput(input) {
  const travelers = (Array.isArray(input.travelers) ? input.travelers : [])
    .map(row => ({ name: text(row?.name), nip: text(row?.nip) }))
    .filter(row => row.name || row.nip)
  if (!travelers.length) throw new Error('Isi minimal satu nama yang berangkat.')
  if (travelers.length > MAX_SPPD_TRAVELERS) throw new Error('Peserta perjalanan maksimal ' + MAX_SPPD_TRAVELERS + ' orang.')
  const normalizedTravelers = travelers.map((row, index) => {
    if (!row.name || row.name.length > 150) throw new Error('Isi nama peserta ke-' + (index + 1) + ' (maksimal 150 karakter).')
    let nip
    try { nip = normalizeNip(row.nip) } catch { throw new Error('NIP peserta ke-' + (index + 1) + ' harus berupa 8–30 digit angka.') }
    return { name: row.name, nip }
  })
  const destination = text(input.destination)
  if (!destination || destination.length > 300) throw new Error('Isi lokasi tujuan (maksimal 300 karakter).')
  const purpose = text(input.purpose)
  if (purpose.length > 2000) throw new Error('Maksud perjalanan maksimal 2000 karakter.')
  const departure_date = text(input.departure_date)
  const return_date = text(input.return_date)
  if (!isDate(departure_date) || !isDate(return_date)) throw new Error('Isi tanggal berangkat dan tanggal pulang.')
  if (return_date < departure_date) throw new Error('Tanggal pulang tidak boleh sebelum tanggal berangkat.')
  if (sppdDuration(departure_date, return_date).days > 366) throw new Error('Lama perjalanan maksimal 366 hari.')
  const transport_type = text(input.transport_type)
  if (!Object.hasOwn(SPPD_TRANSPORT_TYPES, transport_type)) throw new Error('Pilih jenis transportasi.')
  const transport_detail = text(input.transport_detail)
  if (!transport_detail || transport_detail.length > 300) throw new Error('Isi ' + SPPD_TRANSPORT_TYPES[transport_type].detail.toLowerCase() + ' (maksimal 300 karakter).')
  const departure_time = text(input.departure_time) || null
  const return_time = text(input.return_time) || null
  if ((departure_time && !isTime(departure_time)) || (return_time && !isTime(return_time))) throw new Error('Jam berangkat/pulang tidak valid.')
  const lodging = text(input.lodging)
  if (lodging.length > 500) throw new Error('Keterangan penginapan maksimal 500 karakter.')
  const row = {
    travelers: normalizedTravelers, destination, purpose: purpose || null, departure_date, return_date,
    transport_type, transport_detail, departure_time, return_time, lodging: lodging || null,
    daily_allowance_rate: rupiahInput(input.daily_allowance_rate, 'Uang harian'),
    transport_cost: rupiahInput(input.transport_cost, 'Biaya transport'),
    lodging_rate: rupiahInput(input.lodging_rate, 'Biaya penginapan'),
  }
  if (sppdCosts(row).total > MAX_AMOUNT) throw new Error('Total estimasi biaya terlalu besar.')
  return row
}

const folded = value => String(value ?? '').toLocaleLowerCase('id-ID').normalize('NFD').replace(/[\u0300-\u036f]/g, '')

// Researchers from the database to suggest while typing a traveler's name: matches on name or NIP, team members of the
// chosen proposal first, then names that start with the query. With an empty query only the team is suggested.
export function travelerSuggestions(researchers, query, { proposalId = null, exclude = [], limit = 8 } = {}) {
  const needle = folded(query).trim()
  const taken = new Set(exclude.map(name => folded(name).trim()).filter(Boolean))
  const team = researcher => proposalId != null && researcher.proposal_id === Number(proposalId)
  return researchers
    .filter(researcher => !taken.has(folded(researcher.name).trim()))
    .filter(researcher => needle
      ? folded(researcher.name).includes(needle) || String(researcher.nip ?? '').includes(needle.replace(/\s+/g, ''))
      : team(researcher))
    .map(researcher => ({ researcher, team: team(researcher), starts: folded(researcher.name).startsWith(needle) }))
    .sort((a, b) => Number(b.team) - Number(a.team) || Number(b.starts) - Number(a.starts) || a.researcher.name.localeCompare(b.researcher.name, 'id'))
    .slice(0, limit)
}

// The single researcher whose name equals the typed text (case and accents ignored), so a fully typed name still fills the NIP.
export function exactResearcherMatch(researchers, name) {
  const needle = folded(name).trim()
  if (!needle) return null
  const matches = researchers.filter(researcher => folded(researcher.name).trim() === needle)
  return matches.length === 1 ? matches[0] : null
}

export function filterSppdRequests(rows, { status = '', query = '' } = {}) {
  const needle = query.trim().toLocaleLowerCase('id-ID')
  return rows.filter(({ request, researcher, proposal }) => {
    if (status && request.status !== status) return false
    if (!needle) return true
    return ['SPPD #' + request.id, researcher?.name, proposal?.title, proposal?.contract_number, request.destination, request.transport_detail,
      request.lodging, ...(request.travelers ?? []).map(row => row.name)].filter(Boolean).join(' ').toLocaleLowerCase('id-ID').includes(needle)
  })
}
