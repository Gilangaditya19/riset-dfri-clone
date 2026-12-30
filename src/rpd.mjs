export function createRpdId(cryptoApi = globalThis.crypto) {
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID()

  const bytes = new Uint8Array(16)
  if (typeof cryptoApi?.getRandomValues === 'function') {
    cryptoApi.getRandomValues(bytes)
  } else {
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256)
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80

  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export const RPD_RECEIVING_LOCATIONS = [
  'Pusat Riset Teknologi Satelit',
  'Kawasan Sains Ibnoe Soebroto, Rancabungur Bogor',
  'KST Jacob Salatun, Rumpin',
  'KST BJ Habibie Serpong',
  'Pusat Riset Teknologi Penerbangan',
]

export const RPD_HPS_ORIGINS = {
  domestic: { label: 'Dalam negeri / e-commerce', factor: 1.25 },
  foreign: { label: 'Luar negeri', factor: 1.7 },
}

// Tanda verifikasi per barang (diisi operator/admin/PIC): dapat dibeli atau tidak, dan jenis modal/bahan.
export const RPD_ITEM_CATEGORIES = { modal: 'Modal', bahan: 'Bahan' }

export const isRpdItemPurchasable = item => item?.purchasable !== false

export function rpdItemMarks(item) {
  const marks = {}
  if (typeof item?.purchasable === 'boolean') marks.purchasable = item.purchasable
  if (Object.hasOwn(RPD_ITEM_CATEGORIES, item?.category ?? '')) marks.category = item.category
  return marks
}

// marks: { [item_id]: { purchasable, category } }. Barang tanpa tanda dianggap dapat dibeli.
export function applyRpdItemMarks(items, marks = {}) {
  return items.map(item => {
    const mark = { ...rpdItemMarks(item), ...marks[item.item_id] }
    const next = { ...item, purchasable: mark.purchasable !== false }
    delete next.category
    if (Object.hasOwn(RPD_ITEM_CATEGORIES, mark.category ?? '')) next.category = mark.category
    return next
  })
}

export function rpdPurchasableTotal(items) {
  return rpdItemsTotal(items.filter(isRpdItemPurchasable))
}

export function rpdHpsOrigin(value) {
  return String(value ?? '').trim() || 'domestic'
}

export function rpdExportRows(requests, researchers, proposals, centers) {
  return requests.flatMap(request => {
    const researcher = researchers.find(row => row.id === request.researcher_id)
    const proposal = proposals.find(row => row.id === request.proposal_id)
    const center = centers.find(row => row.id === researcher?.pusat_riset_id)
    // Barang yang ditolak saat verifikasi (tidak dapat dibeli) tidak ikut diekspor; nomor urut dihitung ulang.
    return request.items.filter(isRpdItemPurchasable).map((item, index) => ({
      request_id: request.id,
      status: request.status,
      updated_at: request.updated_at,
      center_name: center?.name ?? '',
      contract_number: proposal?.contract_number ?? '',
      proposal_title: proposal?.title ?? '',
      researcher_name: researcher?.name ?? proposal?.researcher_name ?? '',
      contact: researcher?.phone ?? '',
      reviewer_note: request.reviewer_note ?? '',
      item_number: index + 1,
      item_name: item.item_name,
      image_path: item.image_path ?? '',
      origin: rpdHpsOrigin(item.origin),
      technical_specification: item.technical_specification,
      brand_type: item.brand_type,
      justification: item.justification,
      quantity: Number(item.quantity),
      unit: item.unit,
      estimated_unit_price: Number(item.estimated_unit_price),
      estimated_total: Math.round(Number(item.quantity) * Number(item.estimated_unit_price)),
      receiving_location: item.receiving_location,
      reference_url: item.reference_url ?? '',
      output_description: item.output_description ?? '',
      output_image_path: item.output_image_path ?? '',
    }))
  })
}

export function rpdItemsTotal(items) {
  return items.reduce((total, item) =>
    total + Math.round(Number(item.quantity) * Number(item.estimated_unit_price)), 0)
}

export function rpdHpsItemAmounts(item) {
  const originKey = rpdHpsOrigin(item.origin)
  const origin = Object.hasOwn(RPD_HPS_ORIGINS, originKey) ? RPD_HPS_ORIGINS[originKey] : null
  if (!origin) throw new Error('Tentukan asal barang sebelum mengekspor HPS.')
  const unitPrice = Math.round(Number(item.estimated_unit_price) * origin.factor * 100) / 100
  const total = Math.round(Number(item.quantity) * unitPrice * 100) / 100
  if (!Number.isFinite(unitPrice) || unitPrice > Number.MAX_SAFE_INTEGER
    || !Number.isFinite(total) || total > Number.MAX_SAFE_INTEGER) {
    throw new Error('Harga HPS melebihi batas nilai yang didukung.')
  }
  return { hps_unit_price: unitPrice, hps_total: total }
}

export function normalizeRpdItems(items, receivingLocation) {
  if (!Array.isArray(items) || items.length === 0) throw new Error('Tambahkan minimal satu barang RPD.')
  const ids = new Set()
  const normalizedItems = items.map(item => {
    const itemId = String(item.item_id ?? '').trim()
    const itemName = String(item.item_name ?? '').trim()
    const specification = String(item.technical_specification ?? '').trim()
    const brandType = String(item.brand_type ?? '').trim()
    const justification = String(item.justification ?? '').trim()
    const quantityText = String(item.quantity ?? '').trim()
    const quantity = Number(quantityText)
    const unit = String(item.unit ?? '').trim()
    const priceText = String(item.estimated_unit_price ?? '').trim()
    const estimatedUnitPrice = Number(priceText)
    const origin = String(item.origin ?? '').trim()
    const location = String(receivingLocation ?? item.receiving_location ?? '').trim()
    const reference = String(item.reference_url ?? '').trim()
    const imagePath = String(item.image_path ?? '').trim() || null
    const outputDescription = String(item.output_description ?? '').trim()
    const outputImagePath = String(item.output_image_path ?? '').trim()

    if (!itemId || ids.has(itemId)) throw new Error('Setiap barang RPD harus memiliki ID unik.')
    if (!itemName || itemName.length > 200) throw new Error('Isi nama barang (maksimal 200 karakter).')
    if (!specification || specification.length > 2000) throw new Error('Isi spesifikasi teknis (maksimal 2000 karakter).')
    if (!brandType || brandType.length > 200) throw new Error('Isi merek dan tipe (maksimal 200 karakter).')
    if (!justification || justification.length > 2000) throw new Error('Isi justifikasi/urgensi kebutuhan (maksimal 2000 karakter).')
    if (!quantityText || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000_000) throw new Error('Isi jumlah barang yang valid.')
    if (!unit || unit.length > 40) throw new Error('Isi satuan barang (maksimal 40 karakter).')
    if (!priceText || !Number.isSafeInteger(estimatedUnitPrice) || estimatedUnitPrice <= 0) throw new Error('Isi perkiraan harga satuan berupa rupiah bulat lebih dari nol.')
    if (!Object.hasOwn(RPD_HPS_ORIGINS, origin)) throw new Error('Pilih asal barang untuk perhitungan HPS.')
    if (!Number.isSafeInteger(Math.round(quantity * estimatedUnitPrice)) || Math.round(quantity * estimatedUnitPrice) <= 0) throw new Error('Perkiraan harga total melebihi batas nilai yang didukung.')
    if (!location || location.length > 500) throw new Error('Isi lokasi penerimaan barang (maksimal 500 karakter).')
    if (outputDescription.length > 2000) throw new Error('Keluaran/peruntukan barang maksimal 2000 karakter.')
    if (reference && (reference.length > 2000 || !/^https?:\/\//i.test(reference))) throw new Error('Link referensi harus berupa URL HTTP atau HTTPS.')

    ids.add(itemId)
    return {
      item_id: itemId,
      item_name: itemName,
      image_path: imagePath,
      technical_specification: specification,
      brand_type: brandType,
      justification,
      quantity,
      unit,
      estimated_unit_price: estimatedUnitPrice,
      estimated_total: Math.round(quantity * estimatedUnitPrice),
      origin,
      receiving_location: location,
      reference_url: reference || null,
      ...(outputDescription ? { output_description: outputDescription } : {}),
      ...(outputImagePath ? { output_image_path: outputImagePath } : {}),
      ...rpdItemMarks(item),
    }
  })
  if (!Number.isSafeInteger(rpdItemsTotal(normalizedItems))) {
    throw new Error('Total perkiraan harga RPD melebihi batas nilai yang didukung.')
  }
  return normalizedItems
}

export function normalizeNip(value) {
  const nip = String(value ?? '').replace(/\s+/g, '')
  if (!nip) return null
  if (!/^[0-9]{8,30}$/.test(nip)) throw new Error('NIP harus berupa 8–30 digit angka.')
  return nip
}

const signatureDate = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' })

// Jangkar ExcelJS (kolom dihitung dari 0, offset dalam EMU) agar gambar selebar imageWidth px berada di tengah
// rentang count kolom mulai dari first. Lebar kolom Excel w karakter kira-kira w × 7 + 5 px; 1 px = 9525 EMU.
// Kolom pecahan ExcelJS ({ col }) tidak dipakai karena ExcelJS menghitungnya dari lebar × 10000 EMU.
// Biaya admin pembelian satu ajuan RPD (rpd_admin_fees). Kosong/0 berarti tidak ada biaya admin.
export const maxRpdAdminFee = 1000000000000
export function parseRpdAdminFee(value) {
  const text = String(value ?? '').trim()
  if (!text) return null
  if (!/^\d+$/.test(text)) throw new Error('Biaya admin harus berupa angka rupiah bulat.')
  const amount = Number(text)
  if (amount > maxRpdAdminFee) throw new Error('Biaya admin maksimal Rp1.000.000.000.000.')
  return amount || null
}
export function rpdAdminFeeFor(fees, requestId) {
  const amount = (fees ?? []).find(fee => fee.rpd_request_id === Number(requestId))?.amount
  return amount > 0 ? Number(amount) : null
}

export const EMU_PER_PIXEL = 9525
export function excelCenteredAnchor(columns, first, count, imageWidth) {
  const widths = columns.slice(first, first + count).map(column => Math.round(Number(column.width ?? 9) * 7 + 5))
  let offset = Math.max(0, (widths.reduce((sum, width) => sum + width, 0) - imageWidth) / 2)
  for (const [index, width] of widths.entries()) {
    if (offset < width) return { nativeCol: first + index, nativeColOff: Math.round(offset * EMU_PER_PIXEL) }
    offset -= width
  }
  return { nativeCol: first, nativeColOff: 0 }
}

// Signature block of an RPD document: the center head approves, the team leader proposes.
export function rpdSignatures({ request, researcher, proposal, center }, today = new Date()) {
  const submitted = request?.submitted_at ?? (request?.status && request.status !== 'DRAFT' ? request.updated_at : null)
  // Jabatan lengkap dari profil Kepala Pusat Riset (mis. Plt.) menggantikan "Kepala <pusat riset>".
  const approver = { role: 'Menyetujui,', title: center?.head_title || (center ? 'Kepala ' + center.name : 'Kepala Pusat Riset'),
    name: center?.head_name || '', nip: center?.head_nip || '', rank: center?.head_rank || '' }
  const proposer = { role: 'Pengusul,', name: researcher?.name || proposal?.researcher_name || '', nip: researcher?.nip || '' }
  const missing = [
    !approver.name && 'nama Kepala Pusat Riset',
    !approver.nip && 'NIP Kepala Pusat Riset',
    !center?.signature_city && 'kota tanda tangan',
    !proposer.nip && 'NIP Ketua Tim Periset',
  ].filter(Boolean)
  // Tanda "TT ELEKTRONIK" (public/tt-elektronik.png) dipasang di kedua kolom tanda tangan setelah ajuan disetujui.
  const electronicSignature = request?.status === 'APPROVED'
  return { place: center?.signature_city || '', date: signatureDate.format(submitted ? new Date(submitted) : today), approver, proposer, missing, electronicSignature }
}
