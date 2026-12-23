import { isEngineer } from '../server/codex.mjs'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mat, lit, mesh, group, box, disk, batch, canvasMap, type Flare, lobster, tau } from './model'
import { GroundPose, surface, thigh, shin } from './gait'
import { consoleRig } from './engineer'
import { suit, locationOf } from './atlas'
import type { Agent } from './api'
type Vehicle = {
  actor: T.Group
  arms: T.Group[]
  jets: T.Sprite[]
  animate: (t: number, spin: number, mx: number, my: number, active: boolean) => void
}
function automaton(parent: T.Scene, glow: Flare, index: number, id: string): Vehicle {
  const engineer = isEngineer(id)
  const teacher = id === 'yanzhou'
  const type = teacher ? 8 : engineer ? 7 : 1 + ((index - 1) % 6)
  const coat = new T.Color(suit(id, index))
  const shell = mat(engineer ? 0xe9f3ff : coat.getHex(), 0.42, 0.23)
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
  const jets = [glow(body, coat.getHex(), 0, -0.92, 0.1, 1.07, 0.75)]
  for (let j = 0; j < 3; j++)
    box(body, j % 2 ? edge : emitter, 0.37 - j * 0.07, 0.038, 0.045, 0, -0.36 - j * 0.068, 0.433)
  // Vent and tail lights remain visible in chase view.
  if (!engineer)
    for (let j = 0; j < 4; j++)
      armor(body, j === 1 ? plasma : carbon, 0.55, 0.058, 0.068, 0, 0.06 + j * 0.104, -0.583, 0.023)
  for (const side of [-1, 1]) {
    const wing = group(actor, side * (width * 0.5 - 0.05), -0.13, 0)
    joints.push(wing)
    disk(body, edge, 0.19, 0.095, side * width * 0.5, 0.204, -0.045, 16).rotation.z = 1.57
    disk(body, emitter, 0.126, 0.11, side * width * 0.5, 0.204, -0.045, 16).rotation.z = 1.57
    if (type !== 5 && !engineer) {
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
    if (teacher) {
      armor(wing, shell, 0.38, 0.54, 0.49, side * 0.17, -0.18, 0.06, 0.12)
      const scroll = group(wing, side * 0.24, -0.26, 0.32)
      scroll.rotation.z = side * 0.28
      disk(scroll, mat(0xe9be78), 0.12, 0.71, 0, 0, 0, 14)
      for (const end of [-1, 1]) disk(scroll, carbon, 0.14, 0.08, 0, end * 0.32, 0, 14)
      disk(scroll, plasma, 0.126, 0.055, 0, 0, 0, 14)
    } else if (engineer) {
      armor(wing, shell, 0.4, 0.41, 0.54, side * 0.21, 0.035, -0.095, 0.13)
      armor(wing, carbon, 0.32, 0.43, 0.38, side * 0.292, -0.329, 0.065, 0.126)
      armor(wing, shell, 0.37, 0.224, 0.48, side * 0.29, -0.41, 0.09)
      box(wing, plasma, 0.24, 0.046, 0.042, side * 0.29, -0.404, 0.32)
      armor(body, trim, 0.134, 0.454, 0.35, side * 0.653, 0.385, -0.102, 0.05).rotation.z = -side * 0.16
    } else if (type === 1) {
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
  if (teacher) {
    const gold = lit(0xffcc75)
    const hat = group(body, 0, 0.68, 0)
    hat.rotation.x = -0.07
    mesh(hat, new T.ConeGeometry(1.09, 0.49, 32), mat(0xc78235, 0.25, 0.42), 0, 0.22)
    disk(hat, gold, 1.08, 0.04, 0, -0.015, 0, 32)
    disk(hat, carbon, 1.02, 0.04, 0, -0.045, 0, 32)
    for (let i = 0; i < 16; i++) {
      const rib = group(hat)
      rib.rotation.y = (i * Math.PI) / 8
      box(rib, gold, 0.016, 0.018, 1.15, 0, 0.23, 0.514).rotation.x = 0.424
    }
    disk(hat, carbon, 0.11, 0.08, 0, 0.49, 0, 10)
    disk(hat, gold, 0.014, 0.38, 0.975, -0.201, 0.13, 5)
    disk(hat, lit(0xff6042), 0.056, 0.21, 0.975, -0.41, 0.13, 9)
  }
  if (!teacher && !engineer && (index > 6 || type === 4)) {
    const ring = mesh(body, new T.TorusGeometry(0.36 + (index % 3) * 0.1, 0.026, 6, 36), plasma, 0, 1.077, 0)
    ring.rotation.x = Math.PI / 2 + 0.1
    ring.rotation.y = ((index % 4) - 2) * 0.21
  }
  if (!teacher && !engineer && index > 12)
    for (const side of [-1, 1])
      armor(body, edge, 0.156, 0.55, 0.24, side * 0.726, 0.37, -0.286).rotation.z = -side * 0.5
  if (!teacher && !engineer && index > 18) box(body, emitter, 0.11, 0.73, 0.11, 0, 0.69, -0.27)
  const rig = engineer ? consoleRig(actor, body, face, glow) : undefined
  batch(body)
  batch(face)
  return {
    actor,
    arms: joints,
    jets,
    animate(t, spin, mx, my, active) {
      rig?.(t, active)
      for (const jet of jets) jet.visible = true
      actor.position.x = actor.position.z = 0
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
    const ship =
      index === 0 && !isEngineer(a.id) && a.id !== 'yanzhou'
        ? lobster(scene, glow)
        : automaton(scene, glow, index, a.id)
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
      ctx.strokeStyle = suit(a.id, index)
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
  const pointerCenter = new T.Vector3(),
    bubbleHit = new T.Sphere(pointerCenter, 1)
  function hover(camera: T.Camera, x: number, y: number) {
    ray.setFromCamera(uv.set(x, -y), camera)
    lastPointed = ''
    for (const frame of shown) {
      pointerCenter.set(0, 2.24, 0).applyMatrix4(frame.matrixWorld)
      bubbleHit.radius = frame.scale.x * 1.35
      if (ray.ray.intersectsSphere(bubbleHit)) {
        lastPointed = frame.userData.agent
        break
      }
    }
    return !!lastPointed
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
    visitor?: string,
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
      if (!main && (visitor === agent.id || (visitor && visitor !== selected && squad.includes(agent.id))))
        return
      const slot = members.indexOf(agent.id)
      const assigned = slot >= 0
      const loc = locationOf(i, agent.id)
      goal.set(loc.x, loc.y - 0.85, loc.z)
      if (!main && !assigned && goal.distanceTo(eye.position) > 59) return
      // Local patrols settle back on the map pin before a pilot can interact.
      if (
        dt &&
        !main &&
        !assigned &&
        !visitor &&
        !busyIds.has(agent.id) &&
        !isEngineer(agent.id) &&
        agent.id !== 'yanzhou'
      ) {
        const glide = T.MathUtils.smoothstep(goal.distanceTo(point), 9, 24)
        const phase = t * 0.35 + i * 2.39
        goal.x += 3.8 * glide * Math.sin(phase)
        goal.y += 0.65 * glide * Math.cos(phase)
        goal.z += 1.8 * glide * Math.sin(phase * 2)
      }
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
            ? (members.length || (visitor && visitor !== selected)) && !flight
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
        returning === agent.id ||
        dt === 0 ||
        (assigned && flight)
      )
        frame.position.copy(goal)
      else frame.position.lerp(goal, 1 - Math.exp(-dt * 5))
      frame.scale.setScalar(size)
      frame.rotation.set(
        0,
        main || assigned
          ? angle + (flight ? Math.PI : 0)
          : Math.atan2(point.x - frame.position.x, point.z - frame.position.z),
        0,
      )
      const active = busyIds.has(agent.id)
      ship.animate(
        t,
        main ? spin : 0,
        main ? mx : 0,
        main ? my : 0,
        active || (!isEngineer(agent.id) && lastPointed === agent.id),
      )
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
        signal.scale.set(1, 1, 1)
        const pos = line.geometry.getAttribute('position')
        line.visible = signal.visible = true
        line.material.color.set(suit(agent.id, i))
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
  // Folding shock absorbers and articulated foot pads for ground travel.
  const carriage = group(scene)
  const soles = [-1, 1].map((side) => {
    const root = group(carriage, side * 0.305, 0, 0)
    const upper = group(root),
      lower = group(upper, 0, -thigh, 0),
      foot = group(lower, 0, -shin, 0)
    const iron = mat(0x243b52),
      rail = mat(0x8cb5c9),
      light = lit(0x80eaff)
    box(upper, iron, 0.25, 0.5, 0.26, 0, -0.18, 0, 0.065)
    disk(lower, rail, 0.138, 0.31, 0, 0, 0, 12).rotation.z = Math.PI / 2
    box(lower, rail, 0.17, 0.42, 0.18, 0, -0.2, 0)
    box(foot, iron, 0.39, 0.255, 0.61, 0, 0, 0.085, 0.07)
    box(foot, light, 0.32, 0.045, 0.58, 0, -0.098, 0.114)
    box(foot, rail, 0.388, 0.065, 0.19, 0, 0.043, 0.348, 0.028)
    box(foot, light, 0.252, 0.04, 0.045, 0, 0.01, -0.22)
    disk(upper, rail, 0.12, 0.27, 0, 0, 0, 12).rotation.z = Math.PI / 2
    disk(lower, light, 0.071, 0.025, side * 0.16, 0, 0, 12).rotation.z = Math.PI / 2
    batch(foot)
    return { upper, lower, foot, side }
  })
  const hips = mat(0x263954)
  box(carriage, hips, 0.83, 0.21, 0.48, 0, 0.055, 0, 0.087)
  const contact = new T.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    map: canvasMap(96, 96, (ctx) => {
      const shadow = ctx.createRadialGradient(48, 48, 1, 48, 48, 48)
      shadow.addColorStop(0, '#000611ec')
      shadow.addColorStop(0.5, '#01061387')
      shadow.addColorStop(1, '#01061300')
      ctx.fillStyle = shadow
      ctx.fillRect(0, 0, 96, 96)
    }),
  })
  const shade = mesh(scene, new T.PlaneGeometry(2.42, 1.68), contact)
  shade.rotation.order = 'YXZ'
  shade.rotation.x = -Math.PI / 2
  const walkPose = new GroundPose()
  let walker = ''
  function walk(
    id: string,
    dt: number,
    point: T.Vector3,
    angle: number,
    dx: number,
    dz: number,
    grounded: boolean,
    jump: number,
    reduced: boolean,
  ) {
    const c = craft.get(id)
    shade.visible = carriage.visible = grounded && !!c
    if (!grounded || !c) {
      walker = ''
      return
    }
    if (walker !== id) walkPose.reset(angle + Math.PI)
    walker = id
    walkPose.update(point.x, point.z, dx, dz, dt, jump, reduced)
    const { frame, ship } = c
    const { body, drive, twist, sway, yaw, run, air, boost } = walkPose
    for (const jet of ship.jets) jet.visible = boost > 0.1 && !reduced
    const motion = reduced ? 0 : 1
    carriage.position.set(point.x, point.y + body, point.z)
    carriage.rotation.y = yaw
    shade.position.set(point.x, point.y + surface(point.x, point.z) + 0.018, point.z)
    shade.rotation.y = yaw
    contact.opacity = 0.93 - air * 0.54 - boost * 0.22
    frame.rotation.set(0, yaw, 0)
    frame.scale.setScalar(0.89)
    frame.position.set(point.x, point.y + body + 0.627 - 2.208 * 0.89, point.z)
    ship.actor.position.set(sway * 0.042 * motion, 2.208, 0.038 * drive)
    ship.actor.rotation.set(
      (0.025 + drive * (0.075 + run * 0.115) + boost * 0.14) * motion,
      twist * 0.115 * motion,
      -sway * 0.065 * motion,
    )
    for (let i = 0; i < 2; i++) {
      const leg = walkPose.legs[i],
        joint = soles[i]
      joint.upper.rotation.x = leg.upper
      joint.lower.rotation.x = leg.lower
      joint.foot.rotation.x = leg.ankle
      const arm = ship.arms[i]
      arm.rotation.x =
        (arm.rotation.x * (1 - drive) * 0.45 - leg.side * twist * (0.31 + run * 0.21) + boost * 0.35) * motion
      arm.rotation.z = leg.side * (0.05 + air * 0.64 + drive * 0.19) * motion
    }
    tails.forEach((g, i) => {
      g.visible = boost > 0.1 && !reduced
      if (g.visible) {
        g.position
          .set(i ? 0.31 : -0.31, body + 0.3, -0.8)
          .applyAxisAngle(up, yaw)
          .add(point)
        g.scale.set(0.62, boost, 1)
      }
    })
  }
  // Convert the speech anchor to camera space. Reuse the active character rig.
  const emitter = new T.Group()
  scene.add(emitter)
  const orbits: T.Group[] = []
  const ink = new T.MeshBasicMaterial({
    color: 0x45e9ff,
    transparent: true,
    opacity: 0.66,
    side: T.DoubleSide,
    depthWrite: false,
    blending: T.AdditiveBlending,
  })
  for (let i = 0; i < 2; i++) {
    const ring = group(emitter)
    orbits.push(ring)
    for (let n = 0; n < 6; n++) {
      const r = 1.89 + i * 0.16
      mesh(
        ring,
        new T.RingGeometry(r, r + (i ? 0.011 : 0.029), 24, 1, (n * Math.PI) / 3, i ? 0.94 : 0.65),
        ink,
      )
    }
    for (let n = 0; n < 36; n++) {
      const a = (n * Math.PI) / 18
      const mark = box(
        ring,
        ink,
        0.012,
        n % 6 ? 0.047 : 0.121,
        0.014,
        Math.sin(a) * 2.12,
        Math.cos(a) * 2.12,
        0,
      )
      mark.rotation.z = -a
    }
  }
  // Two draw calls for the segmented holographic rings.
  ink.transparent = false
  for (const g of orbits) batch(g)
  ink.transparent = true
  const beam = glow(emitter, 0x1269ff, 0, 0, -0.8, 6.3, 6.3, 0.57)
  const facing = new T.Quaternion(),
    offset = new T.Vector3(),
    pose = new T.Vector3()
  let reveal = 0
  function project(
    id: string,
    eye: T.PerspectiveCamera,
    t: number,
    dt: number,
    active: boolean,
    dialogue: boolean,
    mx: number,
    my: number,
  ) {
    const c = craft.get(id)
    emitter.visible = !!(dialogue && c)
    if (!c || !dialogue) {
      reveal = 0
      return
    }
    reveal = dt ? Math.min(1, reveal + dt * 2.7) : 1
    const f = T.MathUtils.smootherstep(reveal, 0, 1)
    const compact = innerWidth <= 820 || innerWidth / innerHeight < 0.81
    const x = compact ? 0.25 : 0.194,
      y = compact ? 0.126 : 0.434
    const depth = 3.1
    const h = 2 * depth * Math.tan((eye.fov * Math.PI) / 360)
    const scale = compact
      ? Math.min(h * 0.063, h * eye.aspect * 0.109)
      : Math.min(h * 0.118, h * eye.aspect * 0.087)
    const center = pose
      .set((x - 0.5) * h * eye.aspect, (0.5 - y) * h, -depth)
      .applyQuaternion(eye.quaternion)
      .add(eye.position)
    const { frame, ship } = c
    const aim = Math.atan(((0.5 - x) * h * eye.aspect) / depth) + 0.16
    facing
      .copy(eye.quaternion)
      .multiply(new T.Quaternion().setFromEuler(new T.Euler(compact ? 0.24 : 0.02, aim, 0)))
    frame.quaternion.slerp(facing, f)
    offset.set(0, 2.2 * scale, 0).applyQuaternion(facing)
    frame.position.lerp(center.clone().sub(offset), f)
    frame.scale.lerp(offset.setScalar(scale), f)
    if (dt) {
      ship.actor.rotation.y += 0.19 * mx
      ship.actor.rotation.x += 0.12 * my + (active ? 0.086 * Math.sin(7 * t) : 0)
      ship.actor.position.y += active ? 0.052 * Math.sin(7 * t) : 0
    }
    emitter.quaternion.copy(eye.quaternion)
    emitter.position.copy(center).add(offset.set(0, 0, -0.65 * scale).applyQuaternion(eye.quaternion))
    emitter.scale.setScalar(scale * f)
    orbits[0].rotation.z = t * 0.13
    orbits[1].rotation.z = -t * (active ? 0.51 : 0.09)
    ink.opacity = active ? 0.8 : 0.43
    beam.material.opacity = (active ? 0.72 : 0.58) + 0.08 * Math.sin(t * 2.4)
    for (const [key, other] of craft) if (key !== id) other.frame.visible = false
    tails.forEach((g) => (g.visible = false))
    beams.forEach((b) => (b.line.visible = b.signal.visible = false))
  }
  // The relay is composed in camera space. The second rig shares the same world lighting.
  const linkPos = [new T.Vector3(), new T.Vector3()]
  const linkQuat = new T.Quaternion(),
    tilt = new T.Euler()
  function link(roster: Roster, peer: string, eye: T.PerspectiveCamera, t: number, spin: number) {
    const from = craft.get(roster.selected),
      index = roster.agents.findIndex((a) => a.id === peer)
    if (!from || index < 0 || peer === roster.selected) return
    const to = ensure(roster.agents[index], index)
    if (innerWidth <= 820 || innerWidth / innerHeight < 0.81) return
    const depth = 3.24,
      h = 2 * depth * Math.tan((eye.fov * Math.PI) / 360)
    const scale = Math.min(h * 0.074, h * eye.aspect * 0.046)
    emitter.position
      .copy(eye.position)
      .add(
        offset.set(-0.315 * h * eye.aspect, 0.061 * h, -depth - 1.6 * scale).applyQuaternion(eye.quaternion),
      )
    emitter.scale.setScalar(Math.min(h * 0.141, h * eye.aspect * 0.084))
    for (const [i, c] of [from, to].entries()) {
      const x = i ? 0.265 : 0.097
      const center = linkPos[i]
        .set((x - 0.5) * h * eye.aspect, (0.06 + 0.012 * Math.sin(1.7 * t + i * 2)) * h, -depth)
        .applyQuaternion(eye.quaternion)
        .add(eye.position)
      c.frame.visible = true
      c.label.visible = false
      c.frame.scale.setScalar(scale)
      c.frame.quaternion
        .copy(eye.quaternion)
        .multiply(
          linkQuat.setFromEuler(
            tilt.set(0.07, Math.atan(((0.5 - x) * h * eye.aspect) / depth) + (i ? -0.59 : 0.59), 0),
          ),
        )
      c.frame.position.copy(center).sub(offset.set(0, 2.2 * scale, 0).applyQuaternion(c.frame.quaternion))
      c.ship.animate(t, i ? 0 : spin, 0, 0, roster.busyIds.has(i ? peer : roster.selected))
    }
    for (let i = 0; i < 2; i++) {
      const { line, signal } = beams[i]
      line.visible = signal.visible = true
      line.frustumCulled = false
      line.material.color.set(i ? 0x97afff : 0x61e8ff)
      signal.material.color.copy(line.material.color)
      const curve = (u: number) =>
        tmp
          .copy(linkPos[i])
          .lerp(linkPos[1 - i], u)
          .add(
            offset
              .set(0, (i ? -1 : 1) * Math.sin(Math.PI * u) * scale * 1.83, -0.2 * scale)
              .applyQuaternion(eye.quaternion),
          )
      const pos = line.geometry.getAttribute('position')
      for (let j = 0; j < 26; j++) {
        curve(j / 25)
        pos.setXYZ(j, tmp.x, tmp.y, tmp.z)
      }
      pos.needsUpdate = true
      signal.position.copy(curve((t * 0.5 + i * 0.4) % 1))
      signal.scale.setScalar(scale * 1.8)
    }
  }
  function hide() {
    craft.forEach((c) => (c.frame.visible = false))
    tails.forEach((g) => (g.visible = false))
    beams.forEach((b) => (b.line.visible = b.signal.visible = false))
  }
  function escort(id: string, eye: T.PerspectiveCamera, t: number) {
    hide()
    if (innerWidth <= 820 || innerWidth / innerHeight < 0.81) return
    const c = craft.get(id)
    if (!c) return
    const depth = 3.9
    const h = 2 * depth * Math.tan((eye.fov * Math.PI) / 360)
    const scale = Math.min(h * 0.062, h * eye.aspect * 0.065)
    const f = c.frame
    f.visible = true
    f.scale.setScalar(scale)
    f.quaternion
      .copy(eye.quaternion)
      .multiply(new T.Quaternion().setFromEuler(new T.Euler(0.12, 0.86, 0.053 * Math.cos(t))))
    f.position
      .set(-0.379 * h * eye.aspect, -0.23 * h, -depth)
      .applyQuaternion(eye.quaternion)
      .add(eye.position)
    f.position.sub(offset.set(0, 2.2 * scale, 0).applyQuaternion(f.quaternion))
    c.ship.actor.rotation.set(0.16, -0.16 + 0.13 * Math.cos(t), 0.037 * Math.sin(t))
  }
  // The visiting ship is the same rig used at its station. Fly in along a
  // cambered approach and keep its meeting point in camera space during travel.
  let returning = '',
    progress = 0,
    receipt = ''
  const center = new T.Vector3(),
    face = new T.Euler(0, 0, 0, 'YXZ')
  const halo = new T.Group()
  scene.add(halo)
  halo.visible = false
  const rim = new T.MeshBasicMaterial({
    color: 0x74ffe1,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  })
  const pulse = rim.clone()
  const orbit = new T.Mesh(new T.RingGeometry(1.43, 1.48, 64), rim)
  const ripple = new T.Mesh(new T.RingGeometry(1.48, 1.51, 64), pulse)
  halo.add(orbit, ripple)
  const wake = glow(halo, 0x21abfa, 0, 0, 0, 4.7, 4.7, 0.5)
  function report(
    roster: Roster,
    eye: T.PerspectiveCamera,
    t: number,
    dt: number,
    el?: HTMLDivElement | null,
  ) {
    const id = el?.dataset.agent
    const index = id ? roster.agents.findIndex((a) => a.id === id) : -1
    halo.visible = false
    if (!el || !id || index < 0) {
      returning = ''
      receipt = ''
      return
    }
    const self = id === roster.selected
    if (receipt !== el.dataset.report) {
      progress = 0
      receipt = el.dataset.report || ''
    }
    returning = id
    progress = dt ? Math.min(1, progress + dt / (self ? 0.48 : 1.32)) : 1
    const a = progress,
      ease = 1 - Math.pow(1 - a, 3)
    const { frame, ship, label } = ensure(roster.agents[index], index)
    if (!self) {
      label.visible = false
      frame.visible = true
      const depth = 4.25 + (1 - ease) * 12
      const height = 2 * depth * Math.tan((eye.fov * Math.PI) / 360)
      const scale = height * Math.min(0.086, eye.aspect * 0.098) * (0.18 + 0.82 * ease)
      const x =
        (innerWidth <= 760 ? 0.276 : 0.373) - 0.53 * (1 - ease) + 0.027 * Math.sin(a * Math.PI * 2) * (1 - a)
      const y = 0.596 - 0.31 * (1 - ease) - 0.17 * Math.sin(a * Math.PI) + 0.015 * Math.sin(a * 2 * Math.PI)
      center
        .set((x - 0.5) * height * eye.aspect, (0.5 - y) * height, -depth)
        .applyQuaternion(eye.quaternion)
        .add(eye.position)
      frame.quaternion
        .copy(eye.quaternion)
        .multiply(
          facing.setFromEuler(
            face.set(0.03, 0.61 + 1.06 * (1 - ease), -0.52 * Math.sin(a * Math.PI * 1.6) * (1 - a)),
          ),
        )
      frame.scale.setScalar(scale)
      frame.position.copy(center).sub(offset.set(0, 2.2 * scale, 0).applyQuaternion(frame.quaternion))
      ship.animate(t, 0, 0, 0, false)
      ship.actor.rotation.x += 0.22 * (1 - ease)
      ship.actor.position.y += Math.sin(a * Math.PI) * 0.34
      shown.push(frame)
    }
    if (dt) ship.actor.rotation.z += 0.08 * Math.sin(a * Math.PI * 4) * (1 - a)
    const ready = a > 0.58
    if (el.hasAttribute('data-landed') !== ready) el.toggleAttribute('data-landed', ready)
    halo.visible = ready
    if (!ready) return
    const sz = frame.scale.x
    halo.position.copy(frame.position).add(offset.set(0, 0.88 * sz, 0).applyQuaternion(frame.quaternion))
    halo.quaternion.copy(eye.quaternion).multiply(facing.setFromEuler(face.set(-1.35, 0, 0)))
    halo.scale.setScalar(sz)
    const f = dt ? (t * 0.56) % 1 : 0.38
    pulse.opacity = (1 - f) * 0.73
    ripple.scale.setScalar(1 + f * 0.42)
    rim.opacity = 0.72 + 0.12 * Math.sin(t * 4)
    wake.material.opacity = 0.32 + 0.06 * Math.sin(t * 3)
  }
  function head(id: string, eye: T.Camera, hideName = false) {
    const c = craft.get(id)
    if (!c || !c.frame.visible) return
    if (hideName) c.label.visible = false
    c.frame.updateWorldMatrix(true, false)
    return offset.set(0, 3.97, 0).applyMatrix4(c.frame.matrixWorld).project(eye)
  }
  return { pick, hover, link, animate, project, walk, escort, head, report }
}
const up = new T.Vector3(0, 1, 0)
