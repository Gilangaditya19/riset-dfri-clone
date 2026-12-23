// Filters for the Data Periset list: first by research center, then by one researcher in that center.
export const NO_CENTER = 'none'

const centerKey = researcher => researcher.pusat_riset_id == null ? NO_CENTER : String(researcher.pusat_riset_id)

// Centers that have researchers, with counts, sorted by name; researchers without a center come last.
export function researcherCenterOptions(researchers, centers) {
  const counts = new Map()
  for (const researcher of researchers) counts.set(centerKey(researcher), (counts.get(centerKey(researcher)) ?? 0) + 1)
  const names = new Map(centers.map(center => [String(center.id), center.name]))
  const options = [...counts].filter(([key]) => key !== NO_CENTER)
    .map(([key, count]) => ({ key, name: names.get(key) ?? 'Pusat riset #' + key, count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'id'))
  if (counts.has(NO_CENTER)) options.push({ key: NO_CENTER, name: 'Tanpa pusat riset', count: counts.get(NO_CENTER) })
  return options
}

export function researchersInCenter(researchers, centerId) {
  return centerId ? researchers.filter(researcher => centerKey(researcher) === String(centerId)) : researchers
}

export function filterResearchers(researchers, { centerId = '', researcherId = '' } = {}) {
  const inCenter = researchersInCenter(researchers, centerId)
  return researcherId ? inCenter.filter(researcher => String(researcher.id) === String(researcherId)) : inCenter
}
