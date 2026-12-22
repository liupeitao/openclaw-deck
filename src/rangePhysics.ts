export const duration = 45
export type Disc = {
  x: number
  y: number
  vx: number
  vy: number
  g: number
  radius: number
  gold: boolean
  id: number
  born: number
}
export type Round = {
  time: number
  shots: number
  score: number
  hits: number
  streak: number
  longest: number
  perfect: number
  next: number
  serial: number
  discs: Disc[]
}
export function round(): Round {
  return {
    time: 0,
    shots: 0,
    score: 0,
    hits: 0,
    streak: 0,
    longest: 0,
    perfect: 0,
    next: 0,
    serial: 0,
    discs: [],
  }
}
// Distances are fractions of the playfield. Solve the arc from the peak and flight time.
export function step(r: Round, dt: number, w: number, h: number, rng = Math.random) {
  if (r.time >= duration) return
  r.time = Math.min(duration, r.time + dt)
  for (const d of r.discs) {
    d.x += d.vx * dt
    d.y += d.vy * dt + 0.5 * d.g * dt * dt
    d.vy += d.g * dt
  }
  for (let i = r.discs.length - 1; i >= 0; i--) {
    const d = r.discs[i]
    if (d.y > 1.12 || d.x > 1.16 || d.x < -0.16) {
      r.discs.splice(i, 1)
      r.streak = 0
    }
  }
  if (r.time >= r.next && r.time < duration - 1.05) {
    const id = ++r.serial
    const gold = id % 5 === 0,
      side = id % 2 ? 1 : -1
    const span = (gold ? 2.45 : 3.36) - (0.75 * r.time) / duration + rng() * 0.65
    const peak = 0.23 + rng() * 0.3
    const g = (8 * (0.91 - peak)) / (span * span)
    const start = 0.04 + rng() * 0.17
    const radius = Math.min(
      0.09,
      (Math.max(20, Math.min(47, Math.min(w, h) * 0.053)) * (gold ? 0.86 : 1)) / Math.min(w, h),
    )
    r.discs.push({
      id,
      gold,
      x: side === 1 ? start : 1 - start,
      y: 0.91,
      vx: (side * (0.83 - start + rng() * 0.13)) / span,
      vy: -g * span * 0.5,
      g,
      radius,
      born: r.time,
    })
    r.next = r.time + 1.31 - (r.time / duration) * 0.59 + rng() * 0.28
  }
}
export function shoot(r: Round, x: number, y: number, w: number, h: number) {
  if (r.time >= duration) return null
  r.shots++
  let hit: Disc | undefined,
    ratio = 1.04
  for (const d of r.discs) {
    const distance = Math.hypot((d.x - x) * w, (d.y - y) * h) / (d.radius * Math.min(w, h))
    if (distance <= ratio) {
      hit = d
      ratio = distance
    }
  }
  if (!hit) {
    r.streak = 0
    return null
  }
  const center = ratio < 0.34
  r.hits++
  if (center) r.perfect++
  r.streak++
  r.longest = Math.max(r.longest, r.streak)
  const points = (hit.gold ? 250 : 100) + (center ? 50 : 0) + Math.min(10, r.streak - 1) * 15
  r.score += points
  r.discs.splice(r.discs.indexOf(hit), 1)
  return { disc: hit, points, center }
}
