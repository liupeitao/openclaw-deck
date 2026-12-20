import * as T from 'three'
import { group, mesh, box, disk, mat, lit, canvasMap, batch, type Flare, tau } from './model'
import { hubs, type WorkSite } from './atlas'
const dark = 0x071327
export function campus(scene: T.Scene, glow: Flare) {
  const ground = group(scene),
    doors: T.Group[] = [],
    icons: T.Group[] = [],
    pads: T.Mesh[] = []
  const alloy = mat(0x273b57, 0.55, 0.42),
    ink = mat(dark, 0.51, 0.5),
    silver = mat(0x728199, 0.69, 0.34),
    blue = lit(0x28bbff),
    white = lit(0xdffaff)
  const violet = lit(0x927eff)
  // Building facades face the west end of the causeway.
  function sign(
    p: T.Group,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    text: string,
    color: string,
    font = 70,
  ) {
    const map = canvasMap(1024, 176, (c) => {
      c.font = 'bold ' + font + 'px "Space Grotesk",sans-serif'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillStyle = color
      c.shadowColor = color
      c.shadowBlur = 12
      c.fillText(text, 512, 90, 970)
    })
    mesh(
      p,
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
      x,
      y,
      z,
    )
  }
  const pave = canvasMap(1024, 1024, (c) => {
    for (let x = 0; x < 8; x++)
      for (let y = 0; y < 8; y++) {
        c.fillStyle = ['#354259', '#29374c', '#303e55'][(x * y + y) % 3]
        c.fillRect(x * 128, y * 128, 128, 128)
        c.strokeStyle = '#152237'
        c.lineWidth = 3
        c.strokeRect(x * 128, y * 128, 128, 128)
        c.fillStyle = '#8495b1'
        for (const i of [6, 119]) for (const j of [6, 119]) c.fillRect(128 * x + i, 128 * y + j, 2, 2)
        if (y % 3 === 0) for (let i = 0; i < 5; i++) c.fillRect(128 * x + 13 + 5 * i, y * 128 + 110, 2, 6)
      }
  })
  pave.wrapS = pave.wrapT = T.RepeatWrapping
  pave.repeat.set(5, 6)
  const plazaFloor = new T.MeshStandardMaterial({
    map: pave,
    metalness: 0.37,
    roughness: 0.48,
    envMapIntensity: 0.35,
  })
  box(ground, ink, 58, 4, 81, 82, -2.36, 0)
  box(ground, plazaFloor, 57.8, 0.12, 80.8, 82, -0.37, 0)
  for (let i = 0; i < 7; i++) {
    box(ground, alloy, 56, 35, 3.8, 82, -18, -37 + i * 12)
    box(ground, blue, 0.12, 31, 0.46, 53.96, -18, -37 + i * 12)
  }
  box(ground, blue, 1, 0.12, 80.8, 53.2, -1.03, 0)
  box(ground, ink, 41, 0.93, 9.4, 33.4, -0.92, 0)
  // The round deck is scaled to 86%. Cover the chord between its rim and
  // the first bridge panel, including both outer edges of the walkway.
  box(ground, ink, 2.38, 0.45, 9.4, 11.88, -0.572, 0)
  for (let j = 0; j < 4; j++) box(ground, alloy, 0.51, 0.052, 9.34, 11.02 + j * 0.55, -0.36, 0)
  for (const d of [-1, 1]) {
    box(ground, blue, 2.24, 0.035, 0.1, 11.88, -0.31, d * 3.96)
    box(ground, blue, 0.063, 0.045, 1.12, 11.92, -0.29, d * 0.46).rotation.y = -d * 0.63
    box(ground, alloy, 2.33, 0.21, 0.19, 11.94, 0.32, d * 4.54)
    box(ground, blue, 2.33, 0.06, 0.044, 11.94, 0.76, d * 4.52)
  }
  for (let i = 0; i < 55; i++) {
    const x = 13.1 + i * 0.747
    box(ground, i % 6 === 0 ? alloy : ink, 0.73, 0.11, 9.4, x, -0.38, 0)
    if (i % 5 === 0)
      for (const d of [-1, 1]) {
        box(ground, blue, 0.063, 0.045, 1.12, x, -0.29, d * 0.46).rotation.y = -d * 0.63
        box(ground, silver, 0.16, 1.04, 0.18, x, 0.21, d * 4.54)
        box(ground, white, 0.21, 0.18, 0.21, x, 0.76, d * 4.54)
        glow(ground, 0x33caff, x, 0.72, d * 4.54, 1.5, 1.4, 0.65)
      }
  }
  for (const d of [-1, 1]) {
    box(ground, blue, 41, 0.06, 0.044, 33.35, 0.76, 4.52 * d)
    box(ground, alloy, 41, 0.21, 0.19, 33.35, 0.32, 4.54 * d)
    box(ground, blue, 41, 0.05, 0.12, 33.35, -0.28, 3.96 * d)
    box(ground, alloy, 40, 0.06, 0.28, 33.35, -0.29, 3.09 * d)
    for (let i = 0; i < 4; i++) {
      const column = group(ground, 18.3 + 10 * i, 0, d * 4)
      box(column, alloy, 0.56, 6.6, 0.47, 0, 2.7, 0.95 * d).rotation.x = 0.17 * d
      box(column, blue, 0.58, 5.9, 0.05, 0, 2.83, 0.705 * d).rotation.x = 0.17 * d
      box(column, silver, 0.54, 0.35, 4.16, 0, 6.1, -0.38 * d)
      box(column, white, 0.48, 0.09, 2.77, 0, 5.9, -1.06 * d)
      glow(ground, 0x6eedff, 18.3 + 10 * i, 5.9, 2.5 * d, 2.6, 0.51, 0.8)
    }
  }
  // Street furniture, lamp clusters and bioluminescent trees.
  const branch = mat(0x4c4468),
    leaf = mat(0x1e6984, 0.16, 0.53),
    bloom = mat(0xa34d94, 0.12, 0.58)
  for (const d of [-1, 1]) {
    for (const z of [8, 17, 31, 37]) {
      const tree = group(ground, 56.5, 0, z * d)
      box(tree, alloy, 4.2, 0.72, 4.2, 0, 0.03, 0)
      box(tree, ink, 3.94, 0.96, 3.94, 0, 0.1, 0)
      disk(tree, branch, 0.21, 4.5, 0, 2.6, 0, 7)
      for (let j = 0; j < 11; j++) {
        const a = j * 2.399,
          r = 1.6 * Math.cos(j * 0.46)
        const f = mesh(
          tree,
          new T.IcosahedronGeometry(1, 1),
          z % 2 ? leaf : bloom,
          r * Math.sin(a),
          4.4 + j * 0.18,
          r * Math.cos(a),
        )
        f.scale.set(1.38, 0.68, 1.21)
        box(tree, j % 2 ? blue : violet, 0.046, 0.68, 0.046, r * Math.sin(a), 3.7 + 0.17 * j, r * Math.cos(a))
      }
      box(tree, white, 0.04, 0.06, 2.46, 2.12, 0.19, 0)
      glow(tree, z % 2 ? 0x06cdff : 0xf56fff, 0, 4.26, 0, 8.5, 6, 0.46)
    }
    for (let i = 0; i < 3; i++) {
      const x = 61 + i * 4
      for (const z of [11.8, 36]) {
        box(ground, ink, 3.26, 0.4, 0.92, x, -0.02, d * z)
        box(ground, silver, 3.3, 0.15, 1, x, 0.25, d * z)
        box(ground, blue, 2.91, 0.068, 0.04, x, 0.18, d * z - 0.48)
      }
    }
  }
  const windows = canvasMap(1024, 1024, (ctx) => {
    ctx.fillStyle = '#0c172d'
    ctx.fillRect(0, 0, 1024, 1024)
    for (let j = 0; j < 16; j++)
      for (let k = 0; k < 8; k++) {
        const pct = Math.abs(Math.sin(j * 23.37 + k * 193.152))
        ctx.fillStyle = pct > 0.92 ? '#ffd19a' : pct > 0.68 ? '#73b3ed' : pct > 0.6 ? '#3589b7' : '#142b47'
        ctx.fillRect(j * 64 + 3, k * 128 + 8, 58, 89)
        ctx.fillStyle = '#071426a3'
        ctx.fillRect(j * 64 + 3, k * 128 + 8, 58, 10 + k * 1.6)
        ctx.fillStyle = '#233853'
        ctx.fillRect(j * 64 + 3, k * 128 + 101, 58, 18)
      }
  })
  windows.wrapS = windows.wrapT = T.RepeatWrapping
  windows.repeat.set(1.5, 2)
  const glass = new T.MeshBasicMaterial({ map: windows, color: 0xb8cdef })
  hubs.forEach((h, i) => {
    const g = group(scene, h.x + 14, 0, h.z)
    g.rotation.y = -Math.PI / 2
    const neon = lit(Number.parseInt(h.color.slice(1), 16))
    const levels = [19, 10, 14][i],
      w = i ? 19 : 22
    const base = group(g)
    box(base, ink, w, 10, 17, 0, 4.64, 0)
    box(base, alloy, w + 0.7, 0.7, 18.5, 0, 9.2, 0)
    box(base, glass, w - 2, levels * 3.1, 14, 0, 9 + levels * 1.55, 0)
    for (let j = 0; j < levels; j++) {
      const y = 10 + j * 3.1
      box(base, alloy, w - 0.28, 0.24, 15, 0, y, 0)
      box(base, neon, i === 1 ? w - 1 : 5, 0.083, 15.11, i === 1 ? 0 : (j % 2 ? 1 : -1) * 4.52, y + 0.18, 0)
    }
    for (const d of [-1, 1]) {
      box(base, alloy, 1.83, levels * 3.1 + 3, 16, d * (w / 2 - 0.68), 9 + levels * 1.55, 0)
      box(base, neon, 0.114, levels * 3.1 + 2, 0.26, d * (w / 2 - 0.68), 9 + levels * 1.55, 8.16)
      box(base, alloy, 2.34, 10.6, 1.9, d * (w / 2 - 0.8), 4.99, 8.71)
      for (let j = 0; j < 4; j++) box(base, neon, 0.12, 6, 0.096, d * (w / 2 - 1.42 + j * 0.36), 4.65, 9.7)
      box(base, alloy, 0.63, 6.46, 2.2, d * 3.87, 2.8, 8.93)
      box(base, neon, 0.1, 6.21, 0.13, d * 3.64, 2.75, 10.06)
      box(base, glass, 3.86, 4.82, 0.15, d * 6.37, 2.55, 8.6)
      const door = group(g, d * 1.75, 0, 8.6)
      door.userData = { side: d, hub: i }
      box(door, alloy, 3.46, 5.55, 0.55, 0, 2.38, 0)
      box(door, neon, 0.07, 5, 0.06, -d * 1.69, 2.38, 0.3)
      for (let r = 0; r < 4; r++) box(door, ink, 2.9, 0.07, 0.07, 0, 0.9 + r, 0.28)
      batch(door)
      doors.push(door)
      for (let k = 0; k < 10; k++) {
        box(
          ground,
          k % 3 === 0 ? neon : silver,
          0.87,
          0.018,
          0.112,
          h.x - 2.6 - k * 1.45,
          -0.29,
          h.z + d * 3.3,
        )
      }
    }
    box(base, ink, 13.3, 2.76, 0.46, 0, 7.53, 9)
    sign(
      g,
      0,
      7.53,
      9.26,
      13,
      2.24,
      (i + 1).toString().padStart(2, '0') + '    ' + h.name + '    /    ' + h.en,
      h.color,
      71,
    )
    box(base, alloy, 9.6, 0.41, 4.8, 0, 5.86, 10.6)
    box(base, neon, 9.66, 0.089, 0.076, 0, 5.82, 13.01)
    disk(base, alloy, 3.35, 0.14, 0, -0.214, 14, 48)
    for (const r of [2.91, 3.24])
      mesh(base, new T.TorusGeometry(r, 0.039, 6, 56), neon, 0, -0.12, 14).rotation.x = Math.PI / 2
    glow(g, neon.color.getHex(), 0, 0.07, 14, 7, 1.4, 0.61)
    const icon = group(g, 0, 3.05, 12.7)
    if (i === 2) {
      mesh(
        icon,
        new T.IcosahedronGeometry(1.17, 1),
        new T.MeshBasicMaterial({ color: h.color, wireframe: true }),
      )
      for (let j = 0; j < 3; j++)
        mesh(icon, new T.TorusGeometry(1.38, 0.025, 6, 40), neon).rotation.x = j * 1.04
    } else if (i === 1) {
      for (let j = 0; j < 3; j++) disk(icon, neon, 0.91, 0.27, 0, j * 0.57 - 0.57, 0, 32)
    } else {
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          box(icon, neon, 0.062, 1.55, 0.062, a * 0.75, 0, b * 0.75)
          box(icon, neon, 1.55, 0.062, 0.062, 0, a * 0.75, b * 0.75)
          box(icon, neon, 0.062, 0.062, 1.55, a * 0.75, b * 0.75, 0)
        }
      box(icon, white, 0.64, 0.64, 0.64, 0, 0, 0)
    }
    icons.push(icon)
    batch(icon)
    glow(g, neon.color.getHex(), 0, 3.16, 12.6, 5.7, 5.7, 0.75)
    const hit = box(g, new T.MeshBasicMaterial({ visible: false }), w, 10, 8, 0, 4.7, 10)
    hit.userData.hub = i
    pads.push(hit)
    batch(base)
  })
  batch(ground)
  const lift = group(scene)
  lift.rotation.y = -Math.PI / 2
  const wall = canvasMap(1024, 512, () => {})
  const screen = mesh(
    lift,
    new T.PlaneGeometry(7.7, 3.85),
    new T.MeshBasicMaterial({ map: wall }),
    0,
    3.26,
    -1.4,
  )
  screen.renderOrder = 2
  box(lift, ink, 8.2, 4.28, 0.15, 0, 3.27, -1.61)
  box(lift, blue, 7.6, 0.047, 0.09, 0, 1.19, -1.49)
  for (const dir of [-1, 1]) {
    box(lift, alloy, 0.32, 5.86, 0.82, 4.18 * dir, 2.77, -1.57)
    for (const dy of [1.32, 5.18]) box(lift, white, 0.43, 0.09, 0.08, 4.18 * dir, dy, -1.12)
    box(lift, blue, 0.12, 3.25, 0.083, 4.18 * dir, 3.25, -1.12)
    for (let i = 0; i < 5; i++) box(lift, silver, 0.46, 0.085, 0.098, 4.18 * dir, 0.26 + i * 0.145, -1.13)
  }
  disk(lift, alloy, 5.34, 0.4, 0, -0.07, 0)
  disk(lift, ink, 5.1, 0.1, 0, 0.16, 0)
  const holo = lit(0x5df2ff)
  const sweep = group(lift, 0, 0.26, 0)
  for (const r of [2.67, 2.77, 4.92]) {
    const arc = mesh(sweep, new T.TorusGeometry(r, 0.024, 6, 72, r === 4.92 ? tau : tau * 0.83), holo)
    arc.rotation.x = -Math.PI / 2
    arc.rotation.z = r * 15
  }
  for (let i = 0; i < 36; i++) {
    const tick = group(sweep)
    tick.rotation.y = (i * tau) / 36
    box(tick, holo, 0.067, 0.024, i % 3 ? 0.18 : 0.37, 0, 0, 3.52)
  }
  batch(sweep)
  for (let j = 0; j < 18; j++) {
    const a = group(lift)
    a.rotation.y = (tau * j) / 18
    box(a, white, 0.16, 0.03, 0.67, 0, 0.23, 4.17)
  }
  let label = '',
    height = 0
  const ray = new T.Raycaster()
  function pick(eye: T.Camera, x: number, y: number) {
    ray.setFromCamera(new T.Vector2(x, -y), eye)
    const hit = ray.intersectObjects(pads, false)[0]
    return hit && hit.distance < 122 ? (hit.object.userData.hub as number) : -1
  }
  function touch(eye: T.Camera, x: number, y: number) {
    if (!lift.visible) return
    ray.setFromCamera(new T.Vector2(x, -y), eye)
    const uv = ray.intersectObject(screen, false)[0]?.uv
    if (!uv) return
    return uv.x < 0.19 ? -1 : uv.x > 0.81 ? 1 : 0
  }
  function animate(t: number, dt: number, point: T.Vector3, site?: WorkSite) {
    const h = site && hubs[site.hub]
    const goal = site && site.floor ? 3 + 56 * (1 - Math.exp(-(site.floor - 1) / 23)) : 0
    height += (goal - height) * (dt ? 1 - Math.exp(-dt * 3.6) : 1)
    lift.visible = !!site
    if (site && h) {
      sweep.rotation.y = t * 0.27
      holo.color.set(h.color)
      lift.position.set(h.x - 4, height, h.z)
      const key = JSON.stringify(site)
      if (key !== label) {
        label = key
        const c = (wall.image as HTMLCanvasElement).getContext('2d')!
        const bg = c.createLinearGradient(0, 0, 960, 530)
        bg.addColorStop(0, '#112b43')
        bg.addColorStop(0.8, '#061124')
        c.fillStyle = bg
        c.fillRect(0, 0, 1024, 512)
        for (let x = 28; x < 1024; x += 28)
          for (let y = 28; y < 512; y += 28) {
            c.fillStyle = '#749eef44'
            c.fillRect(x, y, 2, 2)
          }
        c.textAlign = 'left'
        c.fillStyle = h.color
        c.fillRect(0, 0, 12, 512)
        c.font = '600 35px sans-serif'
        c.fillText(
          h.en + '   /   ' + (site.floor ? 'F' + String(site.floor).padStart(2, '0') : 'LOBBY'),
          64,
          84,
        )
        c.fillStyle = '#f3fcff'
        c.font = 'bold 76px sans-serif'
        c.fillText(site.title || h.name, 64, 184, 898)
        c.font = '43px sans-serif'
        c.fillStyle = h.color
        c.fillText(site.focus || h.desc, 64, 252, 890)
        if (site.item) {
          c.textAlign = 'right'
          c.font = 'bold 34px monospace'
          c.fillText((site.cursor || 0) + 1 + ' / ' + site.count, 953, 84)
          c.fillStyle = h.color + '1e'
          c.fillRect(192, 298, 638, 144)
          c.fillStyle = h.color
          c.fillRect(194, 298, 638, 3)
          c.textAlign = 'center'
          c.font = 'bold 78px sans-serif'
          c.fillText('‹', 119, 389)
          c.fillText('›', 904, 389)
          c.fillStyle = '#ffffff'
          c.font = 'bold 46px sans-serif'
          c.fillText(site.item, 512, 364, 602)
          c.fillStyle = h.color
          c.font = '34px sans-serif'
          c.fillText('点击' + site.action, 512, 419)
        }
        const pct = ((site.cursor || 0) + 1) / Math.max(1, site.count)
        for (let i = 0; i < 47; i++) {
          c.fillStyle = i < pct * 47 ? h.color : '#1e3649'
          c.fillRect(64 + 19 * i, 466, 10, 9)
        }
        wall.needsUpdate = true
      }
    }
    doors.forEach((g) => {
      const h = hubs[g.userData.hub]
      const open = Math.hypot(point.x - h.x, point.z - h.z, point.y) < 6.4
      g.position.x +=
        (g.userData.side * (open ? 4.8 : 1.75) - g.position.x) * (dt ? 1 - Math.exp(-dt * 5) : 1)
    })
    icons.forEach((g, i) => {
      g.visible = site?.hub !== i
      g.rotation.y = t * 0.66
      g.position.y = 3 + 0.24 * Math.cos(t * 2 + i)
      g.rotation.x = 0.3 + 0.27 * Math.sin(t + i)
    })
    return height
  }
  return { pick, touch, animate }
}
