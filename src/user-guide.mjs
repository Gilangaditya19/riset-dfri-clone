export function normalizeGuidePath(path) {
  return path === '/guide' ? '/user-guide' : path
}

export function guideSectionId(hash) {
  return /^#(panduan-(?:0|[1-9][0-9]*))$/.exec(hash)?.[1] ?? null
}
