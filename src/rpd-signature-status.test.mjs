import assert from 'node:assert/strict'
import test from 'node:test'
import { filterRpdSignatureRows, isOutdatedDocument, rpdSignatureProgress, rpdSignatureRows, rpdSignatureSummary } from './rpd-signature-status.mjs'

const item = (name, quantity, price) => ({ item_name: name, quantity, estimated_unit_price: price })
const fixture = {
  rpdRequests: [
    { id: 1, researcher_id: 10, proposal_id: 100, status: 'APPROVED', reviewed_at: '2026-12-18T00:00:00Z', items: [item('Sensor', 2, 1000)] },
    { id: 2, researcher_id: 11, proposal_id: 100, status: 'APPROVED', reviewed_at: '2026-12-18T00:00:00Z', items: [item('Kabel', 3, 500), item('Baterai', 1, 250)] },
    { id: 3, researcher_id: 10, proposal_id: 100, status: 'PENDING', items: [item('Laptop', 1, 9000)] },
    { id: 4, researcher_id: 12, proposal_id: 101, status: 'APPROVED', items: [item('Motor', 1, 4000)] },
  ],
  signatureStatuses: [
    { rpd_request_id: 1, head_signed: true, head_signed_at: '2026-12-20T03:00:00Z', leader_signed: true, leader_signed_at: '2026-12-19T03:00:00Z', version: 2 },
    { rpd_request_id: '2', head_signed: true, head_signed_at: '2026-12-21T03:00:00Z', leader_signed: false, leader_signed_at: null, version: 1 },
  ],
  signedDocuments: [
    { id: 7, rpd_request_id: '2', original_name: 'rpd-2-ttd.pdf', created_at: '2026-12-21T05:00:00Z' },
    { id: 9, rpd_request_id: 2, original_name: 'rpd-2-ttd-ulang.pdf', created_at: '2026-12-22T05:00:00Z' },
    { id: 8, rpd_request_id: 1, original_name: 'rpd-1-lama.pdf', created_at: '2026-12-10T05:00:00Z' },
  ],
  researchers: [
    { id: 10, name: 'Dony Hidayat', pusat_riset_id: 5 },
    { id: 11, name: 'Kirana', pusat_riset_id: 5 },
    { id: 12, name: 'Damar', pusat_riset_id: null },
  ],
  proposals: [{ id: 100, title: 'Purwarupa Drone', contract_number: 'K/1' }, { id: 101, title: 'Model Energi' }],
  centers: [{ id: 5, name: 'Pusat Riset Teknologi Penerbangan', head_name: 'Fadilah Hasim' }],
}

test('rpdSignatureRows lists only approved RPD requests with their signature status', () => {
  const rows = rpdSignatureRows(fixture)
  assert.deepEqual(rows.map(row => row.request.id), [4, 2, 1])
  const [unsigned, headOnly, complete] = rows
  assert.equal(unsigned.headSigned, false)
  assert.equal(unsigned.leaderSigned, false)
  assert.equal(unsigned.version, null)
  assert.equal(unsigned.progress, 'Belum ditandatangani')
  assert.equal(headOnly.headSigned, true)
  assert.equal(headOnly.leaderSigned, false)
  assert.equal(headOnly.progress, 'Menunggu TTD Ketua Tim')
  assert.equal(headOnly.estimatedTotal, 1750)
  assert.equal(headOnly.itemCount, 2)
  assert.equal(headOnly.center.name, 'Pusat Riset Teknologi Penerbangan')
  assert.equal(complete.complete, true)
  assert.equal(complete.headSignedAt, '2026-12-20T03:00:00Z')
  assert.equal(complete.version, 2)
})

test('rpdSignatureProgress names the missing signature', () => {
  assert.equal(rpdSignatureProgress(false, true), 'Menunggu TTD Kepala Pusat')
  assert.equal(rpdSignatureProgress(true, true), 'Lengkap')
})

test('filterRpdSignatureRows filters by each signature, center and search text', () => {
  const rows = rpdSignatureRows(fixture)
  const ids = filter => filterRpdSignatureRows(rows, filter).map(row => row.request.id)
  assert.deepEqual(ids({ head: 'signed' }), [2, 1])
  assert.deepEqual(ids({ head: 'unsigned' }), [4])
  assert.deepEqual(ids({ leader: 'unsigned' }), [4, 2])
  assert.deepEqual(ids({ head: 'signed', leader: 'unsigned' }), [2])
  assert.deepEqual(ids({ centerId: '5' }), [2, 1])
  assert.deepEqual(ids({ centerId: 'unknown' }), [4])
  assert.deepEqual(ids({ query: 'baterai' }), [2])
  assert.deepEqual(ids({ query: 'rpd #4' }), [4])
  assert.deepEqual(ids({ query: 'fadilah' }), [2, 1])
})

test('rpdSignatureSummary counts signatures and complete requests', () => {
  assert.deepEqual(rpdSignatureSummary(rpdSignatureRows(fixture)), { total: 3, headSigned: 2, leaderSigned: 1, complete: 1, withDocument: 1 })
})

test('attaches signed documents newest first and flags ones uploaded before the latest approval', () => {
  const [unsigned, headOnly, complete] = rpdSignatureRows(fixture)
  assert.deepEqual(unsigned.documents, [])
  assert.equal(unsigned.hasCurrentDocument, false)
  assert.deepEqual(headOnly.documents.map(document => [document.id, document.outdated]), [[9, false], [7, false]])
  assert.equal(headOnly.hasCurrentDocument, true)
  assert.deepEqual(complete.documents.map(document => [document.id, document.outdated]), [[8, true]])
  assert.equal(complete.hasCurrentDocument, false)
  assert.equal(isOutdatedDocument({ created_at: '2026-12-10T00:00:00Z' }, { reviewed_at: null }), false)
})

test('filters by whether a current signed document has been uploaded', () => {
  const rows = rpdSignatureRows(fixture)
  const ids = filter => filterRpdSignatureRows(rows, filter).map(row => row.request.id)
  assert.deepEqual(ids({ document: 'uploaded' }), [2])
  assert.deepEqual(ids({ document: 'missing' }), [4, 1])
  assert.deepEqual(ids({ query: 'ttd-ulang' }), [2])
})
