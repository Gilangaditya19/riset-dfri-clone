// Jenis anggaran riset per Tahun Anggaran (tabel jenis_anggaran, 202612290003_jenis_anggaran.sql).
// Jenis anggaran sekaligus sumber dananya: kode (disimpan di proposal sebagai funding_source) dan nama.
// Sebelum migrasi dipasang state.fundingTypes bernilai null dan pasangan lama BKU/RIIM berlaku di setiap tahun.
export const DEFAULT_FUNDING_CODES = ['BKU', 'RIIM']
export const FUNDING_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{0,19}$/

const proposalSource = proposal => proposal.funding_source ?? 'BKU'

export function fundingTypesForYear(state, year) {
  const fiscalYear = Number(year)
  if (!state.fundingTypes) return DEFAULT_FUNDING_CODES.map(kode => ({ id: kode, fiscal_year: fiscalYear, kode, nama: kode }))
  return state.fundingTypes.filter(type => type.fiscal_year === fiscalYear)
}

// Pilihan filter di dashboard dan laporan: jenis anggaran tahun itu, ditambah kode yang masih dipakai proposal
// tahun itu tetapi tidak ada di daftarnya, agar angkanya tidak hilang dari laporan.
export function fundingOptions(state, year) {
  const types = fundingTypesForYear(state, year)
  const listed = new Set(types.map(type => type.kode))
  const extra = [...new Set(state.proposals.filter(proposal => Number(proposal.fiscal_year) === Number(year)).map(proposalSource))]
    .filter(kode => !listed.has(kode)).sort()
  return [...types.map(({ kode, nama }) => ({ kode, nama })), ...extra.map(kode => ({ kode, nama: kode }))]
}

export function fundingLabel(option) {
  return option.nama && option.nama !== option.kode ? option.kode + ' · ' + option.nama : option.kode
}

export function fundingTypeUsage(state, type) {
  return state.proposals.filter(proposal => Number(proposal.fiscal_year) === Number(type.fiscal_year) && proposalSource(proposal) === type.kode).length
}

// Jenis anggaran tahun sumber yang belum ada di tahun tujuan, untuk tombol "Salin dari TA sebelumnya".
export function missingFundingTypes(state, fromYear, toYear) {
  const existing = new Set(fundingTypesForYear(state, toYear).map(type => type.kode))
  return fundingTypesForYear(state, fromYear).filter(type => !existing.has(type.kode))
}

export function normalizeFundingTypeInput(input) {
  const fiscal_year = Number(input.fiscal_year)
  if (!Number.isSafeInteger(fiscal_year) || fiscal_year < 2000 || fiscal_year > 2100) throw new Error('Tahun anggaran harus antara 2000 dan 2100.')
  const kode = String(input.kode ?? '').trim().toUpperCase()
  if (!FUNDING_CODE_PATTERN.test(kode)) throw new Error('Kode jenis anggaran 1–20 karakter: huruf, angka, atau tanda hubung, diawali huruf atau angka.')
  const nama = String(input.nama ?? '').trim().replace(/\s+/g, ' ') || kode
  if (nama.length > 120) throw new Error('Nama jenis anggaran maksimal 120 karakter.')
  return { fiscal_year, kode, nama }
}
