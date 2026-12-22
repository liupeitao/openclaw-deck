import type { Disc } from './rangePhysics'
type Ink = CanvasRenderingContext2D
const tau = Math.PI * 2
function gradient(c: Ink, y: number, end: number, colors: string[]) {
  const g = c.createLinearGradient(0, y, 0, end)
  colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v))
  return g
}
function line(c: Ink, x: number, y: number, X: number, Y: number) {
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(X, Y)
  c.stroke()
}
function circle(c: Ink, x: number, y: number, r: number) {
  c.beginPath()
  c.arc(x, y, r, 0, tau)
}
function pavilion(c: Ink, x: number, y: number, scale: number, n: number) {
  c.save()
  c.translate(x, y)
  c.scale(scale, scale)
  for (let i = 0; i < n; i++) {
    c.fillStyle = '#192e43'
    c.fillRect(-18, -16, 36, 17)
    c.fillStyle = '#ffc179'
    for (let k = -2; k <= 2; k++) c.fillRect(k * 6 - 1, -12, 2, 6)
    c.fillStyle = '#182a41'
    c.beginPath()
    c.moveTo(-32, -21)
    c.quadraticCurveTo(-22, -13, 0, -29)
    c.quadraticCurveTo(22, -13, 32, -21)
    c.lineTo(22, -14)
    c.lineTo(-22, -14)
    c.closePath()
    c.fill()
    c.translate(0, -21)
    c.scale(0.91, 0.97)
  }
  c.fillRect(-0.85, -23, 1.7, 22)
  c.restore()
}
// Static landscape painted once per resize. Reflections, birds and flight trails are separate.
export function lake(c: Ink, w: number, h: number) {
  let seed = 127
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const horizon = 0.693 * h,
    sun = w * 0.65,
    sy = h * 0.365,
    r = Math.min(w, h) * 0.123
  c.fillStyle = gradient(c, 0, horizon, ['#101939', '#564273', '#d26c78', '#ffad72', '#ffe8a6'])
  c.fillRect(0, 0, w, h)
  const glow = c.createRadialGradient(sun, sy, r * 0.7, sun, sy, h * 0.7)
  glow.addColorStop(0, '#ffb059b0')
  glow.addColorStop(1, '#ff565100')
  c.fillStyle = glow
  c.fillRect(0, 0, w, horizon)
  circle(c, sun, sy, r)
  c.fillStyle = gradient(c, sy - r, sy + r, ['#fff6bd', '#ffca72'])
  c.fill()
  for (let n = 0; n < 160; n++) {
    c.fillStyle = 'rgba(255,230,177,' + rnd() * 0.6 + ')'
    c.fillRect(rnd() * w, rnd() * sy, 1 + rnd() * 1.5, 1.5)
  }
  for (let n = 0; n < 25; n++) {
    const x = rnd() * w,
      y = h * (0.12 + rnd() * 0.41)
    for (let j = 0; j < 14; j++) {
      c.fillStyle = 'rgba(255,205,158,' + rnd() * 0.095 + ')'
      c.beginPath()
      c.ellipse(x + (rnd() - 0.5) * w * 0.16, y + rnd() * 9, rnd() * w * 0.125, rnd() * 3, 0, 0, tau)
      c.fill()
    }
  }
  // Layered ridges with a distinct silhouette at each depth.
  for (let layer = 0; layer < 5; layer++) {
    const gap = w / 230
    const heights: number[] = []
    let noise = 0
    c.beginPath()
    c.moveTo(0, horizon)
    for (let j = 0; j <= 231; j++) {
      const x = j * gap,
        u = x / w
      noise = noise * 0.8 + (rnd() - 0.5) * 0.021
      const top = Math.max(
        0.15,
        0.43 +
          layer * 0.052 -
          Math.abs(u - 0.6) * 0.24 +
          0.044 * Math.sin(u * 19 + layer * 7) +
          0.026 * Math.cos(u * 32 + layer) +
          0.018 * Math.sin(u * 59 + layer * 2) +
          noise,
      )
      const y = Math.min(horizon - 2, h * top)
      heights.push(y)
      c.lineTo(x, y)
    }
    c.lineTo(w, horizon)
    c.closePath()
    const shades = ['#c86974', '#a6536b', '#73405d', '#403955', '#1e3348']
    c.fillStyle = gradient(c, h * (0.35 + 0.042 * layer), horizon, [
      shades[layer],
      layer < 4 ? '#fca37f' : '#394957',
    ])
    c.fill()
    if (layer < 3) continue
    for (let j = 0; j < 230; j++) {
      if (rnd() < 0.42) continue
      const x = j * gap,
        y = heights[j]
      c.fillStyle = layer === 4 ? '#203447' : '#553e55'
      const height = rnd() * h * 0.04
      for (let k = 0; k < 4; k++) {
        const width = (k + 1) * height * 0.055
        c.beginPath()
        c.moveTo(x, y - height + height * 0.18 * k)
        c.lineTo(x - width, y - height * 0.57 + height * 0.21 * k)
        c.lineTo(x + width, y - height * 0.57 + height * 0.21 * k)
        c.fill()
      }
    }
    if (layer === 4)
      for (const [i, n] of [
        [22, 2],
        [36, 5],
        [49, 3],
        [197, 3],
        [209, 2],
      ])
        pavilion(c, i * gap, heights[i] + 6, Math.min(w, h) / 860, n)
  }
  c.fillStyle = gradient(c, horizon, h, ['#ee9673', '#784562', '#29304d', '#111c36'])
  c.fillRect(0, horizon, w, h - horizon)
  for (let j = 0; j < 750; j++) {
    const s = rnd(),
      x = rnd() * w,
      y = horizon + s * (h - horizon)
    const bright = Math.abs(x - sun) < r * (0.2 + 0.67 * rnd())
    c.fillStyle = bright ? '#ffd2828a' : rnd() < 0.35 ? '#f4af8344' : '#162f4b52'
    c.fillRect(x, y, 3 + rnd() * (15 + 42 * s), 0.45 + rnd() * 1.6)
  }
  for (const side of [-1, 1]) {
    c.save()
    c.translate(side === 1 ? 0 : w, h)
    c.scale(side, 1)
    for (let j = 0; j < 135; j++) {
      const x = w * rnd() * 0.22,
        y = -h * (0.065 + rnd() * 0.24) * (1 - x / (w * 0.24)),
        bend = (rnd() - 0.38) * 32
      c.strokeStyle = rnd() > 0.58 ? '#0c2032' : '#192539'
      c.lineWidth = 1 + rnd() * 2
      c.beginPath()
      c.moveTo(x, 0)
      c.quadraticCurveTo(x, y * 0.66, x + bend, y)
      c.stroke()
      c.fillStyle = c.strokeStyle
      c.beginPath()
      c.ellipse(x + bend, y, 2.2, rnd() * 17 + 3, bend * 0.014, 0, tau)
      c.fill()
    }
    c.restore()
  }
  const vignette = c.createRadialGradient(
    w / 2,
    h * 0.45,
    h * 0.17,
    w / 2,
    h * 0.45,
    Math.hypot(w * 0.53, h * 0.59),
  )
  vignette.addColorStop(0, '#08101d00')
  vignette.addColorStop(1, '#030e24bb')
  c.fillStyle = vignette
  c.fillRect(0, 0, w, h)
  c.fillStyle = gradient(c, h * 0.77, h, ['#08112400', '#05101cd9'])
  c.fillRect(0, h * 0.77, w, h * 0.23)
}

export function birds(c: Ink, w: number, h: number, t: number) {
  c.strokeStyle = '#251f36ad'
  c.lineWidth = 1.6
  for (let j = 0; j < 9; j++) {
    const x = w * (((t * 0.022 + 0.12) % 1.36) - 0.15) + j * 21,
      y = h * (0.33 + 0.033 * Math.sin(j * 12.23)) + 6 * Math.sin(t * 0.8 + j)
    const wing = 5 * Math.sin(t * 4 + j * 0.7)
    c.beginPath()
    c.moveTo(x - 8, y - wing)
    c.quadraticCurveTo(x - 4, y - 5, x, y)
    c.quadraticCurveTo(x + 4, y - 5, x + 8, y - wing)
    c.stroke()
  }
  for (let i = 0; i < 32; i++) {
    c.strokeStyle = '#ffe1a966'
    const x = w * 0.65 + Math.sin(i * 12) * w * 0.046 + Math.cos(t + i) * 9,
      y = h * (0.704 + i * 0.004)
    line(c, x, y, x + 12 * (1 + Math.sin(i + t)), y)
  }
}
export function paintDisc(c: Ink, d: Disc, w: number, h: number, t: number) {
  const r = d.radius * Math.min(w, h),
    x = d.x * w,
    y = d.y * h,
    color = d.gold ? '#ffde68' : '#80fff0',
    rim = d.gold ? '#ee660f' : '#036990'
  for (let i = 1; i <= 16; i++) {
    const dt = i * 0.017,
      oldX = x - d.vx * dt * w,
      oldY = y + (d.g * dt * dt * 0.5 - d.vy * dt) * h
    c.globalAlpha = (17 - i) * 0.024
    c.fillStyle = color
    circle(c, oldX, oldY, r * (17 - i) * 0.027)
    c.fill()
  }
  c.globalAlpha = 1
  c.save()
  c.translate(x, y)
  c.rotate(Math.sin(t * 3 + d.id) * 0.25)
  c.scale(1, 0.93 + 0.07 * Math.sin(t * 4 + d.id))
  c.fillStyle = '#091826'
  circle(c, 0, 4, r)
  c.fill()
  const shine = c.createRadialGradient(-r * 0.21, -r * 0.31, 2, 0, 0, r)
  shine.addColorStop(0, rim)
  shine.addColorStop(0.9, '#041c35')
  shine.addColorStop(1, rim)
  c.fillStyle = shine
  c.shadowColor = color
  c.shadowBlur = 14
  circle(c, 0, 0, r)
  c.fill()
  c.lineWidth = r * 0.067
  c.strokeStyle = color
  c.stroke()
  c.shadowBlur = 0
  c.save()
  c.rotate(t * (d.gold ? -2 : 1.55))
  for (let i = 0; i < 8; i++) {
    c.lineWidth = r * 0.146
    c.beginPath()
    c.arc(0, 0, r * 0.78, (i * tau) / 8 + 0.04, ((i + 1) * tau) / 8 - 0.04)
    c.stroke()
  }
  c.restore()
  circle(c, 0, 0, r * 0.54)
  c.lineWidth = 1.4
  c.stroke()
  circle(c, 0, 0, r * 0.33)
  c.fillStyle = d.gold ? '#fffbd9' : '#ff8454'
  c.fill()
  if (d.gold) {
    c.fillStyle = '#b76615'
    c.rotate(t)
    c.fillRect(-r * 0.15, -r * 0.15, r * 0.3, r * 0.3)
  }
  c.restore()
}
