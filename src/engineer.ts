import * as T from 'three'
import { batch, box, canvasMap, disk, group, lit, mesh, tau, type Flare } from './model'

// Only decorative strokes go on the displays. No transcript ever enters a texture.
export function consoleRig(actor: T.Group, body: T.Group, face: T.Group, glow: Flare) {
  const ice = lit(0x71efff),
    violet = lit(0x997dff),
    light = lit(0xdffaff)
  for (const side of [-1, 1]) {
    for (const direction of [-1, 1]) {
      const stroke = box(face, ice, 0.188, 0.056, 0.05, side * 0.254, direction * 0.055, 0.04)
      stroke.rotation.z = -side * direction * 0.73
    }
    glow(face, 0x379cff, side * 0.25, 0, 0.081, 0.53, 0.57)
  }
  box(face, light, 0.048, 0.26, 0.054, 0, 0, 0.041).rotation.z = -0.37
  // Rear power cell, visible when walking or flying.
  disk(body, violet, 0.247, 0.087, 0, 0.17, -0.565, 6).rotation.x = Math.PI / 2
  disk(body, light, 0.136, 0.105, 0, 0.17, -0.569, 6).rotation.x = Math.PI / 2
  const crown = group(actor, 0, 0.99, -0.045)
  crown.rotation.x = 1.77
  for (let i = 0; i < 6; i++) {
    mesh(crown, new T.TorusGeometry(0.52, 0.027, 5, 12, 0.84), i % 2 ? ice : violet).rotation.z =
      (i * tau) / 6
  }
  batch(crown)
  const map = canvasMap(256, 172, (c) => {
    c.fillStyle = '#0a1539ee'
    c.strokeStyle = '#78eeff'
    c.lineWidth = 5
    c.beginPath()
    c.roundRect(4, 4, 248, 164, 18)
    c.fill()
    c.stroke()
    for (let i = 0; i < 3; i++) {
      c.fillStyle = ['#b3a5ff', '#71eaff', '#f8fbff'][i]
      c.fillRect(22 + i * 21, 19, 12, 10)
    }
    for (let i = 0; i < 5; i++) {
      const x = i === 0 || i === 4 ? 23 : 48
      c.fillStyle = i % 2 ? '#c1abff' : '#6defff'
      c.fillRect(x, 50 + i * 21, [108, 60, 127, 81, 35][i], 10)
      if (i < 4) {
        c.fillStyle = '#edfaff'
        c.fillRect(x + [120, 72, 139, 93][i], 50 + i * 21, 36, 10)
      }
    }
  })
  const panel = new T.MeshBasicMaterial({ map, side: T.DoubleSide, transparent: true, depthWrite: false })
  const displays = [-1, 1].map((side) => {
    const display = mesh(actor, new T.PlaneGeometry(0.79, 0.53), panel, side * 1.12, 0.3, 0.48)
    display.rotation.set(-0.2, -side * 0.48, side * 0.085)
    return display
  })
  const pulse = new T.MeshBasicMaterial({
    color: 0x72eaff,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
  })
  const scan = mesh(actor, new T.RingGeometry(1.11, 1.145, 48), pulse, 0, -0.77, 0)
  scan.rotation.x = Math.PI / 2
  return (t: number, working: boolean) => {
    crown.rotation.z = t * (working ? 1.9 : 0.37)
    scan.visible = working
    if (working) {
      const f = t % 1
      scan.scale.setScalar(0.62 + f * 0.52)
      pulse.opacity = (1 - f) * 0.82
    }
    displays.forEach((screen, i) => {
      screen.position.y = (working ? 0.36 : 0.55) + Math.sin(t * 1.79 + i * 2) * 0.06
      screen.position.z = working ? 0.83 : -0.12
      screen.scale.setScalar(working ? 1 : 0.72)
    })
  }
}
