import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mat, lit, mesh, group, box, disk, batch, canvasMap, type Flare, lobster, tau } from './model'
import { skins, locationOf } from './atlas'
import type { Agent } from './api'
type Vehicle = {
  actor: T.Group
  animate: (t: number, spin: number, mx: number, my: number, active: boolean) => void
}
function automaton(parent: T.Scene, glow: Flare, index: number): Vehicle {
  const type = 1 + ((index - 1) % 6)
  const coat = new T.Color(skins[index % skins.length])
  const shell = mat(coat.getHex(), 0.42, 0.23)
  const trim = mat(coat.clone().multiplyScalar(0.48).getHex(), 0.67, 0.33)
  const edge = mat(0xc8d7e8, 0.78, 0.26),
    carbon = mat(0x121c32, 0.64, 0.34)
  const black = mat(0x010610, 0.32, 0.16)
  black.envMapIntensity = 0.21
  const plasma = lit(coat.clone().lerp(new T.Color(0xffffff), 0.57).getHex()),
    emitter = lit(coat.getHex())
  const actor = group(parent),
    body = group(actor),
    face = group(actor, 0, 0.17, 0.62)
  const joints: T.Group[] = []
  function armor(
    p: T.Group,
    m: T.Material,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    r = 0.09,
  ) {
    return mesh(p, new RoundedBoxGeometry(w, h, d, 2, r), m, x, y, z)
  }
  const width = type === 3 ? 1.54 : type === 4 ? 1.12 : 1.39
  armor(body, shell, width, 1.08, 1.16, 0, 0.17, -0.01, type === 3 ? 0.2 : 0.4)
  armor(body, carbon, width - 0.08, 0.77, 0.78, 0, 0.126, 0.22, 0.33)
  armor(body, black, width - 0.13, 0.68, 0.67, 0, 0.147, 0.31, 0.29)
  armor(body, carbon, 0.79, 0.53, 0.69, 0, -0.47, 0, 0.18)
  armor(body, trim, 0.942, 0.35, 0.735, 0, -0.42, 0.047, 0.147)
  disk(body, edge, 0.24, 0.14, 0, -0.72, 0, 18)
  disk(body, plasma, 0.192, 0.1, 0, -0.82, 0, 18)
  glow(body, coat.getHex(), 0, -0.92, 0.1, 1.07, 0.75)
  for (let j = 0; j < 3; j++)
    box(body, j % 2 ? edge : emitter, 0.37 - j * 0.07, 0.038, 0.045, 0, -0.36 - j * 0.068, 0.433)
  // Vent and tail lights remain visible in chase view.
  for (let j = 0; j < 4; j++)
    armor(body, j === 1 ? plasma : carbon, 0.55, 0.058, 0.068, 0, 0.06 + j * 0.104, -0.583, 0.023)
  for (const side of [-1, 1]) {
    const wing = group(actor, side * (width * 0.5 - 0.05), -0.13, 0)
    joints.push(wing)
    disk(body, edge, 0.19, 0.095, side * width * 0.5, 0.204, -0.045, 16).rotation.z = 1.57
    disk(body, emitter, 0.126, 0.11, side * width * 0.5, 0.204, -0.045, 16).rotation.z = 1.57
    if (type !== 5) {
      const visor = armor(
        face,
        plasma,
        type === 6 ? 0.35 : 0.122,
        type === 6 ? 0.083 : 0.245,
        0.065,
        side * 0.228,
        0,
        0.032,
        0.04,
      )
      visor.rotation.z = type === 6 ? side * 0.37 : 0
      glow(face, coat.getHex(), side * 0.228, 0, 0.08, 0.54, 0.48, 0.56)
    }
    for (let j = 0; j < 2; j++)
      box(face, emitter, 0.044, 0.023, 0.024, side * (0.29 + j * 0.055), -0.155, 0.016)
    const pad = armor(wing, carbon, 0.257, 0.47, 0.47, side * 0.115, -0.16, 0)
    pad.rotation.z = side * 0.51
    if (type === 1) {
      for (let j = 0; j < 3; j++) {
        const fin = armor(
          wing,
          j === 1 ? edge : shell,
          1.02 - 0.14 * j,
          0.21,
          0.24,
          side * (0.59 - j * 0.063),
          0.38 - j * 0.234,
          -0.07 - j * 0.064,
          0.054,
        )
        fin.rotation.z = side * 0.56
      }
      armor(body, trim, 0.115, 0.48, 0.19, side * 0.39, 0.749, 0.02, 0.048).rotation.z = -side * 0.56
    } else if (type === 2) {
      const ear = mesh(body, new T.ConeGeometry(0.328, 0.651, 4), shell, side * 0.473, 0.719, 0)
      ear.rotation.z = -side * 0.32
      mesh(body, new T.ConeGeometry(0.163, 0.342, 4), plasma, side * 0.503, 0.76, 0.14).rotation.z =
        -side * 0.32
      armor(wing, shell, 0.391, 0.395, 0.519, side * 0.264, -0.34, 0.22, 0.153)
      for (let j = 0; j < 3; j++)
        armor(wing, plasma, 0.05, 0.101, 0.038, side * (0.176 + j * 0.088), -0.326, 0.48, 0.016)
    } else if (type === 3) {
      armor(wing, shell, 0.55, 0.58, 0.77, side * 0.297, 0.086, -0.041, 0.083)
      for (let j = 0; j < 3; j++)
        box(wing, j === 0 ? plasma : carbon, 0.342, 0.038, 0.04, side * 0.29, 0.16 - j * 0.079, 0.353)
      armor(wing, edge, 0.438, 0.52, 0.561, side * 0.42, -0.45, 0.107, 0.116)
      armor(wing, carbon, 0.386, 0.3, 0.43, side * 0.42, -0.736, 0.215)
    } else if (type === 4) {
      disk(wing, carbon, 0.28, 0.8, side * 0.311, -0.015, 0, 12)
      disk(wing, shell, 0.307, 0.477, side * 0.311, 0.1, 0, 12)
      disk(wing, plasma, 0.234, 0.1, side * 0.311, -0.422, 0, 12)
      glow(wing, coat.getHex(), side * 0.311, -0.57, 0, 0.75, 1.07)
      armor(wing, edge, 0.114, 1.071, 0.39, side * 0.68, 0.48, 0, 0.055).rotation.z = -side * 0.35
    } else if (type === 5) {
      const paddle = armor(wing, shell, 0.71, 0.22, 0.67, side * 0.36, 0.112, 0, 0.11)
      paddle.rotation.z = side * 0.35
      armor(body, edge, 0.106, 0.76, 0.26, side * 0.431, 0.364, -0.443).rotation.z = -side * 0.52
    } else {
      armor(body, shell, 0.121, 0.91, 0.22, side * 0.48, 0.724, 0.162).rotation.z = -side * 0.824
      armor(body, plasma, 0.068, 0.42, 0.252, side * 0.626, 0.88, 0.15, 0.035).rotation.z = -side * 0.824
      for (let j = 0; j < 4; j++)
        armor(
          wing,
          j % 2 ? shell : trim,
          0.46,
          0.19,
          0.54,
          side * (0.242 + j * 0.046),
          0.014 - 0.18 * j,
          0,
          0.04,
        )
      armor(wing, edge, 0.072, 1.216, 0.099, side * 0.509, 0.048, 0.322, 0.03).rotation.z = -side * 0.43
    }
    batch(wing)
  }
  if (type === 5) {
    disk(face, emitter, 0.222, 0.087, 0, 0, 0.019, 32).rotation.x = Math.PI * 0.5
    disk(face, plasma, 0.152, 0.108, 0, 0, 0.026, 32).rotation.x = Math.PI * 0.5
    disk(face, black, 0.069, 0.121, 0, 0, 0.035, 32).rotation.x = Math.PI * 0.5
    glow(face, coat.getHex(), 0, 0, 0.104, 0.98)
  }
  if (index > 6 || type === 4) {
    const ring = mesh(body, new T.TorusGeometry(0.36 + (index % 3) * 0.1, 0.026, 6, 36), plasma, 0, 1.077, 0)
    ring.rotation.x = Math.PI / 2 + 0.1
    ring.rotation.y = ((index % 4) - 2) * 0.21
  }
  if (index > 12)
    for (const side of [-1, 1])
      armor(body, edge, 0.156, 0.55, 0.24, side * 0.726, 0.37, -0.286).rotation.z = -side * 0.5
  if (index > 18) box(body, emitter, 0.11, 0.73, 0.11, 0, 0.69, -0.27)
  batch(body)
  batch(face)
  return {
    actor,
    animate(t, spin, mx, my, active) {
      const phase = t * 1.93 + index
      actor.position.y = 2.208 + Math.sin(phase) * 0.093
      actor.rotation.set(
        0.113 + my * 0.126 + 0.028 * Math.sin(phase * 0.84),
        mx * 0.284 + Math.cos(phase * 0.51) * 0.122 + spin * tau,
        0.052 * Math.sin(phase * 0.75),
      )
      face.scale.y = 1 - 0.92 * Math.pow(Math.max(Math.sin(phase * 0.85), 0), 190)
      joints.forEach((g, i) => {
        g.rotation.z =
          (i * 2 - 1) *
          (0.18 * Math.sin(t * 2.7 + index + i) +
            Math.sin(spin * Math.PI) * 0.73 +
            (active ? 0.26 * Math.sin(t * 5 + i) : 0))
        g.rotation.x = 0.187 * Math.cos(phase + i)
      })
    },
  }
}
export type Roster = { agents: Agent[]; selected: string; squad: string[]; busyIds: Set<string> }
export function fleet(scene: T.Scene, glow: Flare) {
  const craft = new Map<string, { frame: T.Group; ship: Vehicle; label: T.Sprite }>()
  const ray = new T.Raycaster(),
    uv = new T.Vector2(),
    tmp = new T.Vector3(),
    goal = new T.Vector3()
  const beams = Array.from({ length: 3 }, () => {
    const geo = new T.BufferGeometry()
    const pts = new Float32Array(26 * 3)
    geo.setAttribute('position', new T.BufferAttribute(pts, 3))
    const line = new T.Line(
      geo,
      new T.LineBasicMaterial({
        color: 0x50caff,
        transparent: true,
        opacity: 0.7,
        blending: T.AdditiveBlending,
      }),
    )
    line.frustumCulled = false
    scene.add(line)
    const signal = glow(scene, 0x39e9ff, 0, 0, 0, 0.52)
    return { line, signal }
  })
  const tails = Array.from({ length: 2 }, () => glow(scene, 0x07dfff, 0, 0, 0, 0.62, 1.03))
  let leader = '',
    lastPointed = '',
    wasFlying = false
  const shown: T.Object3D[] = []
  function ensure(a: Agent, index: number) {
    let c = craft.get(a.id)
    if (c) return c
    const frame = group(scene)
    const ship = index === 0 ? lobster(scene, glow) : automaton(scene, glow, index)
    frame.add(ship.actor)
    frame.userData.agent = a.id
    const map = canvasMap(512, 80, (ctx) => {
      ctx.font = '600 35px sans-serif'
      ctx.textAlign = 'center'
      const width = Math.min(504, ctx.measureText(a.name).width + 67)
      ctx.fillStyle = '#06132bcc'
      ctx.beginPath()
      ctx.roundRect(256 - width * 0.5, 4, width, 70, 19)
      ctx.fill()
      ctx.strokeStyle = skins[index % skins.length]
      ctx.lineWidth = 3
      ctx.stroke()
      ctx.fillStyle = '#e2f5ff'
      ctx.fillText(a.name, 256, 51, 444)
    })
    const label = new T.Sprite(new T.SpriteMaterial({ map, transparent: true, depthWrite: false }))
    label.scale.set(6.4, 1, 1)
    label.position.y = 4.2
    frame.add(label)
    c = { frame, ship, label }
    craft.set(a.id, c)
    return c
  }
  function pick(camera: T.Camera, x: number, y: number) {
    ray.setFromCamera(uv.set(x, -y), camera)
    let node: T.Object3D | null =
      ray.intersectObjects(shown, true).find((h) => h.object instanceof T.Mesh || h.object.userData.nameTag)
        ?.object || null
    while (node && !node.userData.agent) node = node.parent
    lastPointed = node?.userData.agent || ''
    return lastPointed
  }
  function animate(
    roster: Roster,
    t: number,
    dt: number,
    spin: number,
    eye: T.Camera,
    point: T.Vector3,
    angle: number,
    flight: boolean,
    mx: number,
    my: number,
    speed: number,
    roll: number,
  ) {
    const { agents, selected, squad, busyIds } = roster
    shown.length = 0
    beams.forEach((b) => (b.line.visible = b.signal.visible = false))
    tails.forEach((g) => (g.visible = false))
    const members = squad.filter((id) => id !== selected)
    let near = '',
      distance = Infinity
    const changed = leader !== selected || wasFlying !== flight
    leader = selected
    wasFlying = flight
    craft.forEach((c) => (c.frame.visible = false))
    agents.forEach((agent, i) => {
      const main = agent.id === leader
      const slot = members.indexOf(agent.id)
      const assigned = slot >= 0
      const loc = locationOf(i)
      goal.set(loc.x, loc.y - 2, loc.z)
      if (!main && !assigned && goal.distanceTo(eye.position) > 104) return
      if (main) goal.copy(point)
      if (assigned) {
        const side = [-1, 1, 0][slot]
        goal.set(
          side *
            (flight
              ? Math.min(3.22, (innerWidth / innerHeight) * 2.39)
              : Math.min(
                  2.49,
                  (innerWidth / innerHeight) *
                    (innerWidth > 860 && innerWidth / innerHeight < 1.38 ? 1.39 : 1.83),
                )),
          slot === 2
            ? flight
              ? 2.18
              : -1.72
            : Math.sin(t * 1.28 + i) * 0.18 - (!flight && innerWidth / innerHeight < 1.38 ? 1.03 : 0.48),
          slot === 2 ? -3.2 : flight ? -0.9 : -1.55,
        )
        goal.applyAxisAngle(up, angle).add(point)
      }
      const narrow = !flight && innerWidth / innerHeight < 1.38
      const size =
        flight && (main || assigned)
          ? innerWidth < 740
            ? 0.59
            : 0.84
          : main
            ? members.length && !flight
              ? narrow
                ? 0.62
                : 0.78
              : 1
            : assigned && !flight
              ? narrow
                ? 0.42
                : 0.52
              : 1
      if (size < 1) goal.y += 2.21 * (1 - size)
      const fresh = !craft.has(agent.id)
      const { ship, frame, label } = ensure(agent, i)
      frame.visible = true
      if (
        main ||
        fresh ||
        goal.distanceTo(frame.position) > 40 ||
        changed ||
        dt === 0 ||
        (assigned && flight)
      )
        frame.position.copy(goal)
      else frame.position.lerp(goal, 1 - Math.exp(-dt * 5))
      frame.scale.setScalar(size)
      frame.rotation.y =
        main || assigned
          ? angle + (flight ? Math.PI : 0)
          : Math.atan2(point.x - frame.position.x, point.z - frame.position.z)
      const active = busyIds.has(agent.id)
      ship.animate(t, main ? spin : 0, main ? mx : 0, main ? my : 0, active || lastPointed === agent.id)
      if (flight && (main || assigned)) {
        ship.actor.rotation.z += roll
        ship.actor.rotation.x += Math.min(0.46, speed * 0.012)
      }
      const d = point.distanceTo(goal)
      if (!assigned && !main && d < distance) {
        near = agent.id
        distance = d
      }
      label.visible = !main && (d < 41 || assigned)
      label.userData.nameTag = true
      if (!main && label.visible) {
        label.material.depthTest = !(assigned && !flight)
        label.renderOrder = assigned && !flight ? 4 : 0
        const factor = T.MathUtils.clamp(frame.position.distanceTo(eye.position) * 0.042, 0.34, 1.3) / size
        label.scale.set(5.2 * factor, 0.81 * factor, 1)
        label.position.y = assigned && !flight ? (slot === 2 ? -0.72 : 0.17) : 4.2
      }
      if (frame.position.distanceTo(eye.position) < 50) shown.push(frame)
      if (assigned && !flight) {
        ship.actor.rotation.y += slot === 0 ? 0.37 : slot === 1 ? -0.37 : 0
        ship.actor.rotation.x += slot === 2 ? -0.26 : 0
      }
      if (assigned && beams[slot]) {
        const { line, signal } = beams[slot]
        const pos = line.geometry.getAttribute('position')
        line.visible = signal.visible = true
        line.material.color.set(skins[i % skins.length])
        line.material.opacity = active ? 0.98 : 0.72
        function curve(f: number) {
          tmp.copy(point).lerp(frame.position, f)
          tmp.y +=
            1.93 + f * (1.85 * size - 1.93) + Math.sin(f * Math.PI) * (0.62 + 0.16 * Math.sin(t * 2 + slot))
          return tmp
        }
        for (let j = 0; j < 26; j++) {
          curve(j / 25)
          pos.setXYZ(j, tmp.x, tmp.y, tmp.z)
        }
        pos.needsUpdate = true
        signal.position.copy(curve((t * (active ? 1.3 : 0.44) + slot * 0.37) % 1))
        signal.material.color.copy(line.material.color)
      }
      if (main && flight && speed > 1)
        tails.forEach((g, n) => {
          g.visible = true
          g.position
            .set(n ? 0.3 : -0.3, 1.77, 0.68)
            .applyAxisAngle(up, angle)
            .add(point)
          g.scale.set(0.74, Math.min(1.48, 0.55 + speed * 0.021), 1)
        })
    })
    return { near, range: distance }
  }
  return { pick, animate }
}
const up = new T.Vector3(0, 1, 0)
