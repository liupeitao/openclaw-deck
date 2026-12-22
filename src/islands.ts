import * as T from 'three'
import { batch, box, canvasMap, disk, group, lit, mat, mesh } from './model'
import { realms } from './realms'

// Keep each island a separate culling unit. Only the armillary rings turn.
export function buildIslands(scene: T.Scene) {
  const rock = mat(0x173245),
    roof = mat(0x12616d),
    jade = mat(0x2d6877),
    ink = mat(0x112036),
    brass = mat(0xb1793f)
  const gold = lit(0xffcd75),
    warm = lit(0xff7143)
  const bounds: { x: number; z: number; radius: number; top: number }[] = []
  const islands = realms.map((d, i) => {
    const root = group(scene, d.x, d.y, d.z),
      base = group(root),
      hue = lit(new T.Color(d.color).getHex())
    const pane = (parent: T.Group, m: T.Material, r: number, top: number, h: number, y: number, n = 8) => {
      const shape = mesh(parent, new T.CylinderGeometry(top, r, h, n), m, 0, y, 0)
      shape.rotation.y = Math.PI / n
      return shape
    }
    const radius = d.radius - 6
    pane(base, rock, 26, radius, 45, -23.4)
    pane(base, brass, radius - 6, radius - 3, 1, -7)
    pane(base, hue, radius - 4, radius - 4, 0.45, -6.2)
    pane(base, ink, radius, radius, 1, -0.5)
    for (let j = 0; j < 20; j++) {
      const a = j * 2.399,
        r = radius - 6 - (j % 3) * 3
      const edge = group(base, Math.sin(a) * r, -6, Math.cos(a) * r)
      pane(edge, j % 2 ? rock : ink, 2, 7 + (j % 5), 16 + (j % 5) * 6, -(j % 5) * 3, 5)
      disk(edge, hue, 0.21, 10, 0, -13, 0, 5)
    }
    for (let k = -6; k <= 6; k++) {
      box(base, rock, 4.92, 0.14, 46, k * 5, 0.05, 30)
      box(base, k % 3 === 0 ? hue : jade, 0.09, 0.04, 41, k * 5, 0.13, 29)
    }
    for (const side of [-1, 1])
      for (let j = 0; j < 5; j++) {
        const x = side * 12,
          z = 14 + j * 8
        box(base, brass, 0.55, 2, 0.55, x, 1, z)
        box(base, hue, 0.76, 1.3, 0.76, x, 2.2, z)
        box(base, ink, 1.2, 0.25, 1.2, x, 3, z)
      }
    function hall(x: number, z: number, levels: number, width: number, trim: T.Material = gold) {
      const building = group(base, x, 0, z)
      bounds.push({ x: d.x + x, z: d.z + z, radius: width * 0.62, top: d.y + levels * 7 + 6 })
      box(building, jade, width + 2, 1.5, width + 2, 0, 0.7, 0)
      let y = 1.5
      for (let f = 0; f < levels; f++) {
        const w = width * (1 - 0.085 * f)
        box(building, rock, w * 0.85, 5, w * 0.85, 0, y + 2, 0)
        box(building, trim, w * 0.87, 1.96, w * 0.87, 0, y + 2.55, 0)
        for (let n = 0; n < 4; n++) {
          const side = group(building)
          side.rotation.y = (n * Math.PI) / 2
          for (let j = -3; j <= 3; j++)
            box(side, ink, j % 3 === 0 ? 0.52 : 0.19, 4.9, 0.45, j * w * 0.141, y + 2.3, w * 0.44)
          box(side, brass, w * 1.25, 0.25, 0.5, 0, y + 4.4, w * 0.61)
          for (const sign of [-1, 1]) {
            box(side, trim, w * 0.21, 0.19, 0.3, sign * w * 0.61, y + 4.85, w * 0.62).rotation.z = sign * 0.39
            disk(side, warm, 0.36, 1.14, sign * w * 0.52, y + 3.66, w * 0.53, 7)
          }
        }
        pane(building, roof, w * 0.89, w * 0.54, 1.45, y + 5.23, 4)
        pane(building, ink, w * 0.55, w * (f === levels - 1 ? 0.08 : 0.42), 1.45, y + 6.6, 4)
        y += 7
      }
      pane(building, brass, 0.72, 0.07, 6, y + 3)
      disk(building, gold, 0.46, 1.25, 0, y + 5, 0, 6)
    }
    const orbit = group(root, 0, i === 0 ? 54 : i === 1 ? 32 : 17, i === 0 ? -14 : 0)
    if (i === 0) {
      hall(0, -14, 6, 25)
      for (const side of [-1, 1]) {
        hall(34 * side, -32, 4, 16)
        hall(side * 41, 4, 2, 19)
        hall(side * 34, 33, 1, 16)
        for (let j = 0; j < 11; j++) {
          const t = group(base, side * (49 + 7 * Math.sin(j * 23)), 0, -32 + j * 6.2)
          disk(t, brass, 0.41, 7, 0, 3.5, 0, 6)
          for (let k = 0; k < 3; k++)
            pane(t, k === 0 ? roof : jade, 4 - k * 0.53, 0.4, 6, 6 + k * 2 + (j % 3), 7)
        }
      }
    } else if (i === 1) {
      for (const side of [-1, 1]) {
        hall(side * 31, -6, side < 0 ? 3 : 4, 17, side < 0 ? hue : gold)
        box(base, rock, 23, 10, 8, side * 19, 5, 0)
        for (let j = 0; j < 8; j++) box(base, brass, 1.6, 1.5, 7.9, side * (9 + j * 2.8), 10.4, 0)
      }
      hall(0, -3, 3, 18, hue)
    } else {
      for (let j = -2; j <= 2; j++) {
        const frame = group(base, j * 16, 9 + Math.abs(j) * 3, -13 - Math.cos(j) * 5)
        for (const r of [2, 4.5, 6.6])
          mesh(frame, new T.TorusGeometry(r, 0.28, 6, 40), r === 4.5 ? warm : hue)
        box(frame, jade, 0.64, 28, 0.64, 0, -15, 0)
      }
      for (const side of [-1, 1]) hall(side * 31, 12, 2, 12, hue)
    }
    // Keep the approach legible at flight height, even with no configured feed.
    const rise = i === 0 ? 2.8 : 0
    const arch = group(base, 0, rise, i === 1 ? 12 : 9)
    const board = canvasMap(768, 192, (c) => {
      c.fillStyle = '#061d2c'
      c.fillRect(0, 0, 768, 192)
      c.strokeStyle = '#e2ac63'
      c.lineWidth = 7
      c.strokeRect(5, 5, 758, 182)
      c.lineWidth = 2
      c.strokeRect(17, 17, 734, 158)
      c.fillStyle = '#ffdc97'
      c.font = 'bold 110px "Noto Serif CJK SC",serif'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(d.name.split('').join(' '), 384, 100)
      for (const x of [65, 703]) {
        c.save()
        c.translate(x, 96)
        c.rotate(Math.PI / 4)
        c.strokeRect(-19, -19, 38, 38)
        c.fillRect(-10, -10, 20, 20)
        c.restore()
      }
    })
    box(arch, brass, 22, 0.6, 1.2, 0, 9.7, 0)
    box(arch, roof, 24, 1.1, 2.4, 0, 12.2, 0)
    box(arch, hue, 24, 0.14, 2.5, 0, 11.74, 0)
    box(arch, brass, 18, 0.3, 1.5, 0, 12.8, 0)
    mesh(arch, new T.PlaneGeometry(10.8, 2.7), new T.MeshBasicMaterial({ map: board }), 0, 10.75, 1.32)
    for (const side of [-1, 1]) {
      const pillar = group(arch, side * 8.6, 0, 0)
      disk(pillar, ink, 0.58, 12 + rise, 0, 6 - rise / 2, 0, 8)
      for (const y of [0.8 - rise, 1.5 - rise, 8.8, 9.5, 11.2]) disk(pillar, brass, 0.71, 0.34, 0, y, 0, 8)
      box(pillar, brass, 5.3, 0.48, 1.5, 0, 11, 0)
      box(pillar, roof, 4, 0.85, 2.3, side * 4.8, 12.83, 0).rotation.z = side * 0.36
      box(pillar, hue, 4, 0.14, 2.4, side * 4.97, 12.41, 0).rotation.z = side * 0.36
      for (const sign of [-1, 1]) {
        const lantern = group(pillar, sign * 1.95, 9.9, 1.65)
        disk(lantern, brass, 0.05, 3, 0, 0.6, 0, 5)
        disk(lantern, warm, 0.45, 1.28, 0, -0.75, 0, 8)
        for (const y of [-0.06, -1.45]) disk(lantern, gold, 0.34, 0.15, 0, y, 0, 7)
        disk(lantern, brass, 0.12, 0.64, 0, -1.84, 0, 6)
      }
    }
    for (let n = 0; n < 3; n++)
      mesh(orbit, new T.TorusGeometry(5 + n * 1.65, 0.13, 5, 48), n === 1 ? hue : gold).rotation.x = 0.74 * n
    mesh(orbit, new T.IcosahedronGeometry(1.7), hue)
    batch(base)
    batch(orbit)
    return { root, orbit }
  })
  return {
    update(camera: T.Camera, t: number) {
      for (const { root, orbit } of islands) {
        root.visible = root.position.distanceToSquared(camera.position) < 310 * 310
        if (root.visible) {
          orbit.rotation.y = t * 0.57
          orbit.rotation.z = t * 0.32
        }
      }
    },
    collide(p: T.Vector3) {
      for (const d of realms) if (Math.hypot(d.x - p.x, d.z - p.z) < d.radius) p.y = Math.max(p.y, d.y + 1.6)
      for (const b of bounds) {
        if (p.y > b.top) continue
        const x = p.x - b.x,
          z = p.z - b.z,
          r = Math.hypot(x, z)
        if (r < b.radius) {
          p.x = b.x + (b.radius * x) / (r || 1)
          p.z = b.z + b.radius * (r ? z / r : 1)
        }
      }
    },
  }
}
