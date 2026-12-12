export function drainSource(source, drop, fraction) {
  if (!source || drop.given >= drop.mass) return
  const step = Math.min(drop.mass * fraction, drop.mass - drop.given)
  source.mass = Math.max(0, source.mass - step)
  source.outgoing = Math.max(0, source.outgoing - step)
  drop.given += step
}
