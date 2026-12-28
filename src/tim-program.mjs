// Direktori Tim Program: periset read from Tim Program's database (one-way sync, see
// supabase/migrations/202612280001_tim_program_people.sql). A linked DFRI researcher follows its NIP and
// pusat riset; the name stays editable for academic titles.

export function timProgramPersonLabel(person) {
  return person.full_name + ' — ' + (person.unit_kerja || 'Tanpa unit kerja') + (person.nip ? ' · NIP ' + person.nip : ' · tanpa NIP')
}

export function sortedTimProgramPeople(people) {
  return [...people].sort((a, b) => a.full_name.localeCompare(b.full_name, 'id') || String(a.id).localeCompare(String(b.id)))
}

// Mirrors dfri_private.follow_tim_program: the NIP when Tim Program has one, the pusat riset when it is
// matched and the proposal funds it (or names no centers).
export function linkedResearcherFields(person, proposal) {
  if (!person) return { nip: null, pusat_riset_id: null }
  const centers = proposal?.pusat_riset_ids ?? []
  const center = person.pusat_riset_id != null && (!centers.length || centers.includes(person.pusat_riset_id)) ? person.pusat_riset_id : null
  return { nip: person.nip || null, pusat_riset_id: center }
}

export function timProgramStatus(people, researchers) {
  const times = people.map(person => Date.parse(person.synced_at)).filter(Number.isFinite)
  return {
    people: people.length,
    linked: researchers.filter(researcher => researcher.tim_program_id).length,
    lastSync: times.length ? new Date(Math.max(...times)) : null,
  }
}

export function timProgramSummaryLines(summary) {
  const lines = [summary.people + ' periset dibaca dari Tim Program; ' + summary.new_links + ' periset DFRI baru tertaut lewat NIP ('
    + summary.linked + ' tertaut, ' + summary.unlinked + ' belum).']
  if (summary.without_nip) lines.push(summary.without_nip + ' periset Tim Program tanpa NIP: tautkan manual di form periset bila perlu.')
  if (summary.unmatched_centers?.length) lines.push('Unit kerja tanpa pusat riset yang sama namanya di DFRI: ' + summary.unmatched_centers.join(', ') + '.')
  if (summary.center_mismatches) lines.push(summary.center_mismatches + ' periset tertaut berada di pusat riset lain dari Tim Program karena proposalnya tidak mendanai pusat tersebut.')
  return lines
}
