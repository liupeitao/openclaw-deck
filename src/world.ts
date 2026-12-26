import { skyAt, type SkyMode } from './skyTime'
import { realms, gateZ, nearGate, type Realm } from './realms'
import { campus } from './campus'
import { berthZ, dockAt, type Dock, hubs, type WorkSite } from './atlas'
import { frames as sceneStats } from './renderStats'
import { paintingText } from './streamPace'
import { batchLights } from './sceneLights'
import { optics } from './optics'
import * as T from 'three'
import { deck, sky, traffic } from './deck'
import { lights, studio } from './model'
import { metropolis } from './city'
import { fleet, type Roster } from './fleet'
import { districts, locationOf, gates, type Flight, type Trial } from './atlas'

export type WorldControls = {
  enterNearby: () => boolean
  brake: () => boolean
  launch: (target?: number, agent?: number) => void
  street: (hub?: number) => void
  touch: (x: number, y: number) => number | undefined
  home: () => void
  station: (i: number) => void
  jump: () => void
  dispose: () => void
}
export type Options = {
  roster?: Roster
  onFlight?: (state: Flight | null) => void
  interact?: (id: string) => void
  busy: boolean
  paused: boolean
  reduced: boolean
  quality: number
  light?: SkyMode
  dock?: (dest: Dock) => void
  fromSite?: boolean
  site?: WorkSite
  enter?: (id: Realm) => void
  arrive?: (n: number) => void
  dialogue?: boolean
  partner?: string
  voice?: boolean
  field?: () => HTMLDivElement | null
  companion?: () => HTMLDivElement | null
  panel: boolean
  staticPanel?: boolean
}
export function world(
  canvas: HTMLCanvasElement,
  opts: Options,
  move: (free: boolean) => void,
  select: () => void,
  onLoss: () => void,
): WorldControls {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  })
  renderer.info.autoReset = false
  const compositor = optics(renderer)
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(40, 1, 0.08, 1800)
  const glow = lights(),
    env = studio(scene),
    daylight = new T.Vector4(),
    bg = sky(scene, daylight)
  const animateDeck = deck(scene, glow),
    animateTraffic = traffic(scene, glow)
  scene.fog = new T.FogExp2(0x102955, 0.0039)
  const city = metropolis(scene, glow, (bg.material as T.ShaderMaterial).uniforms.tex.value, daylight)
  const ambient = scene.children.find((n) => n instanceof T.HemisphereLight) as T.HemisphereLight
  const night = new T.Color(0x102955),
    gold = new T.Color(0xc67670),
    duskColor = new T.Color(0xa05695),
    noon = new T.Color(0x90c6eb)
  let lastSky = '',
    lastTick = -1
  function illuminate() {
    const mode = opts.light || 'local'
    const now = Date.now()
    const tick = mode === 'local' ? Math.floor(now / 60000) : mode === 'cycle' ? Math.floor(now / 125) : 0
    if (mode === lastSky && tick === lastTick) return
    lastSky = mode
    lastTick = tick
    const { day, twilight: rose, dusk, azimuth } = skyAt(mode, now)
    if (daylight.x === day && daylight.y === rose && daylight.z === dusk && daylight.w === azimuth) return
    daylight.set(day, rose, dusk, azimuth)
    scene.fog!.color.copy(night).lerp(noon, day).lerp(gold, rose).lerp(duskColor, dusk)
    ambient.intensity = 1 + day * 1.35 + rose * 0.4
    ambient.color
      .set(0xfff0f3)
      .lerp(noon, day * 0.5)
      .lerp(gold, rose * 0.5)
      .lerp(duskColor, dusk * 0.45)
    if (cached) invalidate()
  }
  const district = campus(scene, glow)
  const scenery = new T.Group()
  scenery.add(...scene.children.filter((n) => !(n instanceof T.Light)))
  scene.add(scenery)
  batchLights(scene, scenery)
  const ships = fleet(scene, glow)
  // After the close-up settles, reuse the city view behind the live character.
  const plate = new T.WebGLRenderTarget(1, 1, { colorSpace: T.SRGBColorSpace })
  let cached = false,
    portraitAge = 0,
    scale = 1,
    frames = 0,
    spent = 0
  function invalidate() {
    if (cached) {
      scene.background = null
      scenery.visible = true
      plate.setSize(1, 1)
    }
    cached = false
    portraitAge = 0
  }
  function freezeCity() {
    const hidden = scene.children.filter((n) => n.visible && n !== scenery && !(n instanceof T.Light))
    for (const n of hidden) n.visible = false
    plate.setSize(canvas.width, canvas.height)
    renderer.setRenderTarget(plate)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    for (const n of hidden) n.visible = true
    scene.background = plate.texture
    scenery.visible = false
    cached = true
  }
  const pilot = new T.Vector3(),
    velocity = new T.Vector3(),
    up = new T.Vector3(0, 1, 0),
    heading = new T.Vector3()
  let reported: Flight | undefined
  let flight = false,
    lookYaw = 0,
    holdLook = 0,
    yaw = 0,
    pitch = 0.165,
    zoom = 8,
    homeFov = 40,
    roll = 0,
    nearest = '',
    lastHud = 0
  let walking = false,
    walkTo = -1,
    nearHub = -1,
    bounce = 0,
    fall = 0
  function street(hub = -1) {
    const fromPlaza =
      flight && pilot.x >= 0 && pilot.x < 80 && Math.abs(pilot.z) < 40 && (pilot.y < 6 || walking)
    const wasAway = pilot.length() > 110
    stop()
    keys.clear()
    freeMode(true)
    flight = true
    walking = true
    trial = undefined
    walkTo = hub
    yaw = hub < 0 && pilot.x > 52 ? Math.PI * 0.5 : -Math.PI * 0.5
    pitch = 0.083
    zoom = 6.85
    bounce = 0
    fall = 0
    roll = 0
    if (!fromPlaza) pilot.set(0, 0, 0)
    if (hub < 0 && pilot.x > 52) pilot.x = Math.min(pilot.x, Math.abs(pilot.z) < 11 ? 68 : 64)
    pilot.y = 0
    if (wasAway) camera.position.copy(pilot).add(new T.Vector3(-8, 3.8, 0))
    lastHud = -1000
  }
  let waypoint: { point: T.Vector3; name: string; encounter?: string } | undefined

  const tour = new T.CatmullRomCurve3(
    [
      [0, 76, -133],
      [72, 83, -241],
      [278, 97, -175],
      [347, 92, -13],
      [265, 80, 170],
      [126, 87, 272],
      [-128, 91, 254],
      [-258, 76, 151],
      [-343, 107, -51],
      [-228, 106, -201],
      [-52, 83, -241],
      [-11, 66, 33],
    ].map(([x, y, z]) => new T.Vector3(x, y, z)),
    true,
  )
  const tourLength = tour.getLength()
  let cruise = false,
    route = 0,
    joining = false
  let trial: Trial | undefined
  const bestKey = 'oc.deck:gate.best'
  function raceStep(dt: number) {
    if (!trial || trial.count === gates.length) return
    if (trial.seconds || velocity.length() > 0.05) trial.seconds += dt
    const g = gates[trial.count],
      dx = g.x - pilot.x,
      dy = g.y - pilot.y - 2.2,
      dz = pilot.z - g.z
    if (Math.abs(dz) < 2.6 && Math.hypot(dx, dy) < 8.7) {
      trial.count++
      if (trial.count === gates.length) {
        trial.guide = '完成'
        if (!trial.best || trial.seconds < trial.best) {
          trial.guide = '个人最佳'
          trial.best = trial.seconds
          try {
            localStorage.setItem(bestKey, String(trial.seconds))
          } catch {}
        }
        return
      }
    }
    trial.guide = !trial.seconds
      ? '按 W 出发 · Q 降低高度'
      : dz < -2
        ? '按 S 回到上一道环'
        : (Math.abs(dx) > 3 ? (dx > 0 ? 'D 向右 ' : 'A 向左 ') : '') +
          (Math.abs(dy) > 3 ? (dy > 0 ? 'E 上升 ' : 'Q 下降 ') : '') +
          Math.round(Math.max(0, dz)) +
          ' m'
  }
  const lead = new T.Vector3()
  // Frame both actors after autopilot arrives. Player input releases the camera.
  let pair = '',
    blend = 0
  const framing = new T.Quaternion(),
    rise = new T.Quaternion(),
    rightAxis = new T.Vector3(1, 0, 0)
  function currentGate() {
    return flight && !trial && !waypoint && !walking ? nearGate(pilot.x, pilot.y, pilot.z) : undefined
  }
  function currentDock() {
    return flight && !walking && !waypoint && !trial ? dockAt(pilot.x, pilot.y, pilot.z) : undefined
  }
  function stop() {
    lookYaw = holdLook = 0
    pair = ''
    blend = 0
    cruise = false
    waypoint = undefined
    velocity.set(0, 0, 0)
  }
  function leave() {
    trial = undefined
    walking = false
    walkTo = -1
    nearHub = -1
    stop()
    flight = false
    pilot.set(0, 0, 0)
    velocity.set(0, 0, 0)
    waypoint = undefined
    roll = 0
    lastHud = 0
    reported = undefined
    opts.onFlight?.(null)
  }
  function launch(target?: number, agent?: number) {
    pair = ''
    walking = false
    walkTo = -1
    nearHub = -1
    if (!flight) {
      freeMode(true)
      flight = true
      pitch = 0.165
      yaw = 0
      zoom = 8
    }
    trial = undefined
    if (target === -2) {
      stop()
      keys.clear()
      pilot.set(0, 1.8, -19)
      pitch = 0.19
      yaw = 0
      zoom = 8
      camera.position.set(0, 6.1, -11)
      camera.lookAt(0, 4.9, -19)
      let best = 0
      try {
        best = Number(localStorage.getItem(bestKey)) || 0
      } catch {}
      trial = { count: 0, seconds: 0, guide: '按 W 出发', best }
      return
    }
    if (target === -1) {
      if (cruise) {
        stop()
        return
      }
      let nearest = Infinity
      for (let j = 0; j < 90; j++) {
        const d = tour.getPointAt(j / 90, lead).distanceTo(pilot)
        if (d < nearest) {
          nearest = d
          route = j / 90
        }
      }
      if (pilot.length() < 10) route = 0
      cruise = true
      joining = true
      pitch = 0.37
      waypoint = { point: tour.getPointAt(route), name: '巡航' }
      return
    }
    cruise = false
    const a = agent != null ? opts.roster?.agents[agent] : undefined
    const realm = target != null ? realms[target - districts.length] : undefined
    const to =
      agent != null ? locationOf(agent, a?.id) : target != null ? realm || districts[target] : undefined
    if (to) {
      pitch = 0.19
      waypoint = {
        point: new T.Vector3(
          to.x + (a ? 3.5 : 0),
          to.y + (a ? 0 : 4),
          to.z + (a ? 4.2 : realm ? gateZ : berthZ),
        ),
        encounter: a?.id,
        name: a?.name || realm?.name || districts[target!].name,
      }
    }
    lastHud = -1000
  }
  const homePos = new T.Vector3(0, 3.36, 9.5),
    dest = homePos.clone(),
    look = new T.Vector3(0, 1.9, 0)
  const rot = new T.Euler(0, 0, 0, 'YXZ')
  const target = new T.Quaternion(),
    tmp = new T.Vector3()
  camera.position.copy(homePos)
  camera.lookAt(look)
  target.copy(camera.quaternion)
  let free = false,
    mx = 0,
    my = 0,
    px = 0,
    py = 0,
    drag = false,
    pressed = false,
    hover = false
  const keys = new Set<string>()
  let last = 0,
    t = 0,
    turn = 3,
    id = 0,
    lastPaint = 0,
    lastFrame = 0,
    lastSlowFrame = 0,
    slowUntil = 0,
    lastQ = 0,
    ratio = 1
  const anchors = [...document.querySelectorAll<HTMLElement>('[data-station]')]
  const anchorPos: T.Vector3[] = []
  const scope = new AbortController(),
    signal = scope.signal
  let staticFrame = false
  function resize() {
    staticFrame = false
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    lastQ = opts.quality
    invalidate()
    if (lastQ !== 1.2) scale = 1
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, lastQ, Math.sqrt((lastQ === 1.2 ? 1850000 : 6200000) / (w * h))) *
        scale,
    )
    renderer.setSize(w, h, false)
    ratio = w / h
    camera.aspect = ratio
    camera.fov = w > 860 ? Math.max(40, Math.min(56, 41 / ratio)) : Math.max(40, Math.min(67, 33.6 / ratio))
    homeFov = camera.fov
    camera.updateProjectionMatrix()
    anchors.forEach((a, i) => {
      const r = +a.dataset.station!
      const side = r === 0 ? -1 : r === 1 ? 1 : 0
      const center = side * (w * 0.5 - a.offsetWidth * 0.5 - Math.min(0.041 * w, 81))
      const halfH = Math.tan((camera.fov * Math.PI) / 360) * 8
      anchorPos[i] = new T.Vector3((center / h) * halfH * 2, 2.52, 1.5)
      if (r > 1) anchorPos[i].set(r === 2 ? -8 : 8, 2.48, 4.4)
    })
  }
  function freeMode(v: boolean) {
    if (free === v) return
    free = v
    move(v)
    if (v) {
      rot.setFromQuaternion(target)
      dest.copy(camera.position)
    }
  }
  function home() {
    if (pilot.length() > 24) {
      camera.position.copy(homePos)
      camera.lookAt(look)
    }
    leave()
    freeMode(false)
    dest.copy(homePos)
    keys.clear()
    target.setFromRotationMatrix(new T.Matrix4().lookAt(homePos, look, camera.up))
  }
  function station(i: number) {
    leave()
    if (camera.position.length() > 30) {
      camera.position.copy(homePos)
      camera.lookAt(look)
    }
    const p = anchorPos[i]
    if (!p) return
    freeMode(true)
    dest.set(p.x, 2.76, p.z + 6.6)
    if (i > 1) dest.set(p.x * 0.31, 2.75, p.z - 3.85)
    target.setFromRotationMatrix(new T.Matrix4().lookAt(dest, p, camera.up))
    rot.setFromQuaternion(target)
  }
  function jump() {
    if (!opts.reduced) turn = 0
  }
  const pick = () => ships.pick(camera, mx, my)
  function onMove(e: PointerEvent) {
    if (opts.dialogue) {
      mx = e.clientX / innerWidth - 0.5
      my = e.clientY / innerHeight - 0.5
      return
    }
    if (opts.panel) return
    mx = (e.clientX / innerWidth) * 2 - 1
    my = (e.clientY / innerHeight) * 2 - 1
    if (pressed) {
      if (!drag && Math.hypot(e.clientX - px, e.clientY - py) < 4) return
      drag = true
      if (flight) {
        pair = ''
        if (waypoint || walkTo >= 0) {
          lookYaw -= (e.clientX - px) * 0.004
          lookYaw = Math.atan2(Math.sin(lookYaw), Math.cos(lookYaw))
          holdLook = 1.25
        } else yaw -= (e.clientX - px) * 0.004
        pitch = T.MathUtils.clamp(pitch + (e.clientY - py) * 0.003, -0.56, 1.14)
        px = e.clientX
        py = e.clientY
        return
      }
      freeMode(true)
      rot.y -= (e.clientX - px) * 0.003
      rot.x = T.MathUtils.clamp(rot.x - (e.clientY - py) * 0.0027, -1.34, 0.9)
      target.setFromEuler(rot)
      px = e.clientX
      py = e.clientY
    } else if (e.target === canvas) {
      hover = ships.hover(camera, mx, my) || district.pick(camera, mx, my) >= 0
      canvas.style.cursor = hover ? 'pointer' : 'grab'
    }
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return
      px = e.clientX
      py = e.clientY
      drag = false
      pressed = true
      canvas.setPointerCapture(e.pointerId)
    },
    { signal },
  )
  window.addEventListener('pointermove', onMove, { signal })
  canvas.addEventListener(
    'pointerup',
    (e) => {
      if (pressed && !drag) {
        onMove(e)
        const id = pick()
        const building = district.pick(camera, mx, my)
        if (building >= 0 && !id) {
          street(building)
          pressed = false
          drag = false
          return
        }
        if (id) {
          jump()
          if (opts.field?.()?.dataset.report && id === opts.field?.()?.dataset.agent) opts.interact?.(id)
          else if (id === opts.roster?.selected || !opts.roster?.agents.length) select()
          else opts.interact?.(id)
        }
      }
      pressed = false
      drag = false
    },
    { signal },
  )
  canvas.addEventListener(
    'pointercancel',
    () => {
      pressed = false
      drag = false
    },
    { signal },
  )
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (opts.panel) return
      e.preventDefault()
      if (flight) {
        zoom = T.MathUtils.clamp(zoom + e.deltaY * 0.008, 4.2, 24)
        return
      }
      freeMode(true)
      dest.addScaledVector(camera.getWorldDirection(tmp), T.MathUtils.clamp(-e.deltaY * 0.006, -1, 1))
    },
    { passive: false, signal },
  )
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.isComposing ||
        opts.panel ||
        (e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')
      )
        return
      if (
        [
          'KeyW',
          'KeyS',
          'KeyA',
          'KeyD',
          'KeyE',
          'KeyQ',
          'ShiftLeft',
          'ShiftRight',
          'ArrowUp',
          'ArrowDown',
          'ArrowRight',
          'ArrowLeft',
        ].includes(e.code)
      ) {
        if (!e.code.startsWith('Shift')) {
          if (!flight) launch()
          e.preventDefault()
        }
        keys.add(e.code)
      }
      if (e.code === 'Space' && flight && (waypoint || !(e.target as HTMLElement)?.closest('button'))) {
        e.preventDefault()
        if (walking && walkTo === -1) {
          if (!e.repeat && bounce <= 0) fall = 7.4
        } else {
          stop()
          walkTo = -1
        }
      }
    },
    { signal },
  )
  window.addEventListener('keyup', (e) => keys.delete(e.code), { signal })
  window.addEventListener(
    'blur',
    () => {
      keys.clear()
      pressed = false
    },
    { signal },
  )
  window.addEventListener('resize', resize, { signal })
  canvas.addEventListener('webglcontextlost', onLoss, { signal })
  resize()
  scene.add(camera)
  const tracers = Array.from({ length: 122 }, (_, i) => {
    const a = i * 2.399,
      r = 3.6 + Math.random() * 9
    return [r * Math.cos(a), r * Math.sin(a), Math.random() * 27]
  })
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(tracers.length * 6), 3))
  const streaks = new T.LineSegments(
    geometry,
    new T.LineBasicMaterial({
      color: 0x98caff,
      blending: T.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  )
  streaks.frustumCulled = false
  camera.add(streaks)
  const down = (key: string) => Number(keys.has(key))
  function frame(now: number) {
    id = requestAnimationFrame(frame)
    if (lastFrame && now - lastFrame > 50) {
      if (lastSlowFrame && now - lastSlowFrame < 1200) slowUntil = now + 1200
      lastSlowFrame = now
    }
    lastFrame = now
    if (lastQ !== opts.quality) resize()
    if (opts.panel) keys.clear()
    // Keep a single composed frame behind the visor, chat or session tree. Redraw only on
    // entry or resize, so switching tabs and scrolling submit no city draws.
    if (!opts.staticPanel) staticFrame = false
    else if (staticFrame) return
    if (!opts.dialogue && cached) invalidate()
    // On slow renderers a single city draw can swallow an entire text burst.
    // Reuse the last portrait during output, then resume on the first pause.
    if (opts.dialogue && portraitAge > 0 && now < slowUntil) {
      if (paintingText(now)) {
        slowUntil = Math.max(slowUntil, now + 500)
        return
      }
      // A stalled GPU can have several draws queued even after text arrives.
      // Let the compositor drain before submitting another portrait.
      if (opts.voice && now - lastSlowFrame < 140 && now - lastPaint < 1500) return
    }
    if (opts.panel && document.querySelector('dialog.preview[open],dialog.archery[open]')) return
    if (
      document.hidden ||
      now - lastPaint <
        (opts.panel
          ? opts.dialogue
            ? 31
            : opts.site
              ? 48
              : 128
          : opts.reduced && !free
            ? 50
            : opts.quality < 1
              ? 32
              : 15)
    )
      return
    if (!opts.panel && lastQ === 1.2 && now - last < 1000 && last > 0) {
      spent += now - last
      frames++
      if (frames >= 34) {
        const avg = spent / frames
        const next = avg > 29 ? Math.max(0.67, scale - 0.11) : avg < 19 ? Math.min(1, scale + 0.04) : scale
        frames = 0
        spent = 0
        if (Math.abs(next - scale) > 0.01) {
          scale = next
          renderer.setPixelRatio(
            Math.min(window.devicePixelRatio, 1.2, Math.sqrt(1850000 / (innerWidth * innerHeight))) * scale,
          )
        }
      }
    }
    const dt = Math.min(walking ? 0.108 : 0.066, (now - last) / 1000)
    last = now
    lastPaint = now
    illuminate()
    if (!opts.reduced && !opts.paused) t += dt
    if (opts.panel) keys.clear()
    const sprint = down('ShiftLeft') || down('ShiftRight')
    const lift = district.animate(t, opts.reduced ? 0 : dt, pilot, opts.site)
    if (opts.site) {
      const h = hubs[opts.site.hub]
      pilot.set(h.x, lift, h.z)
      const distance = Math.max(14.2, 19.5 / ratio)
      dest.set(h.x - 4 - distance, lift + 4.35, h.z)
      const aim = new T.Vector3(h.x - 4, lift + 3.05, h.z + Math.min(7.7, ratio * distance * 0.212))
      if (innerWidth < 820 || ratio < 0.81) {
        const d = Math.max(22, 12.4 / ratio)
        dest.set(h.x - 4 - d, lift + 3.1, h.z)
        aim.set(h.x - 4, lift + 3.1 - d * 0.286, h.z)
      }
      target.setFromRotationMatrix(new T.Matrix4().lookAt(dest, aim, up))
    }
    if (opts.fromSite && opts.dialogue) {
      dest.set(pilot.x - 1, pilot.y + 6.32, pilot.z)
      target.setFromRotationMatrix(
        new T.Matrix4().lookAt(dest, new T.Vector3(pilot.x - 32, pilot.y + 7, pilot.z - 14), up),
      )
    }
    const oldX = pilot.x,
      oldZ = pilot.z
    if (flight && !opts.panel) {
      const strafe = down('KeyD') - down('KeyA'),
        forward = down('KeyW') - down('KeyS'),
        lift = down('KeyE') - (walking ? 0 : down('KeyQ'))
      yaw += dt * 1.72 * (down('ArrowLeft') - down('ArrowRight'))
      pitch = T.MathUtils.clamp(pitch + dt * (down('ArrowDown') - down('ArrowUp')), -0.56, 1.14)
      if (
        strafe ||
        forward ||
        lift ||
        down('ArrowUp') ||
        down('ArrowDown') ||
        down('ArrowLeft') ||
        down('ArrowRight')
      ) {
        yaw += lookYaw
        lookYaw = holdLook = 0
        waypoint = undefined
        pair = ''
        cruise = false
        walkTo = -1
      }
      if (walking && lift) walking = false
      const top = walking ? (sprint ? 8.4 : 2.85) : sprint ? 62 : 20
      heading.set(strafe, lift, -forward).applyAxisAngle(up, yaw).normalize().multiplyScalar(top)
      if (walking && walkTo >= 0) {
        const d = hubs[walkTo]
        const targetZ = pilot.x < 48 ? 0 : d.z
        const dist = Math.hypot(d.x - pilot.x, d.z - pilot.z)
        heading
          .set(d.x - pilot.x, 0, targetZ - pilot.z)
          .normalize()
          .multiplyScalar(Math.min(38, dist * 3.25))
        if (dist < 0.9) {
          const hub = walkTo
          walkTo = -1
          stop()
          heading.set(0, 0, 0)
          opts.arrive?.(hub)
        }
      } else if (cruise && waypoint) {
        if (joining && pilot.distanceTo(waypoint.point) < 14) joining = false
        if (!joining) {
          route = (route + (dt * 47) / tourLength) % 1
          tour.getPointAt((route + 27 / tourLength) % 1, waypoint.point)
        }
        heading.copy(waypoint.point).sub(pilot)
        if (joining && heading.length() > 22) heading.y *= Math.max(1, Math.hypot(heading.x, heading.z) / 24)
        const angle = Math.atan2(-heading.x, -heading.z) - yaw
        const turnAngle = Math.atan2(Math.sin(angle), Math.cos(angle))
        yaw += turnAngle * (1 - Math.exp(-dt * 4))
        roll += (T.MathUtils.clamp(turnAngle, -0.46, 0.46) - roll) * (1 - Math.exp(-dt * 4))
        heading
          .normalize()
          .multiplyScalar(joining ? 62 : Math.min(68, pilot.distanceTo(waypoint.point) * 1.8))
      } else if (waypoint) {
        heading.copy(waypoint.point).sub(pilot)
        const distance = heading.length(),
          along = Math.hypot(heading.x, heading.z)
        if (distance < 0.85) {
          const encounter = waypoint.encounter
          waypoint = undefined
          heading.set(0, 0, 0)
          velocity.set(0, 0, 0)
          pair = encounter || ''
          yaw = encounter ? -0.49 : 0
          pitch = encounter ? 0.16 : 0.03
        } else {
          if (along > 22) {
            const angle = Math.atan2(-heading.x, -heading.z) - yaw
            yaw += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-dt * 5))
          }
          // Clear the skyline on longer routes and descend on final approach.
          if (along > 31) {
            const level = T.MathUtils.lerp(
              waypoint.point.y,
              Math.max(88, waypoint.point.y + 30),
              T.MathUtils.smoothstep(along, 31, 77),
            )
            heading.y = (level - pilot.y) * Math.max(1, along / 23)
          }
          heading.normalize().multiplyScalar(Math.min(96, distance * 2.15))
        }
      }
      if (waypoint && !cruise && Math.hypot(waypoint.point.x - pilot.x, waypoint.point.z - pilot.z) < 22)
        yaw += Math.atan2(-Math.sin(yaw), Math.cos(yaw)) * (1 - Math.exp(-dt * 5))
      velocity.lerp(heading, 1 - Math.exp(-dt * (walking ? 14 : waypoint ? 7.2 : 5.2)))
      if (!cruise) roll += (-strafe * 0.36 - roll) * (1 - Math.exp(-dt * 5))
      pilot.addScaledVector(velocity, dt)
      if (walking) {
        const z = pilot.z
        pilot.y = 0
        if (
          pilot.x < 53 &&
          pilot.x > 12 &&
          Math.abs(z) > 3.6 &&
          velocity.x < 0 &&
          Math.abs(z - velocity.z * dt) > 3.6
        )
          pilot.x = 53
        if (pilot.x >= 53) {
          pilot.z = T.MathUtils.clamp(z, -38, 38)
          pilot.x = Math.min(pilot.x, Math.abs(z) < 11 ? 79 : 75)
        } else if (pilot.x > 12) pilot.z = T.MathUtils.clamp(z, -3.6, 3.6)
        else if (pilot.length() > 12.1) pilot.setLength(12.1)
        // Use the distance remaining after rail and plaza collisions for
        // animation and telemetry. A blocked foot must come to a stop.
        if (dt > 0) {
          velocity.x = (pilot.x - oldX) / dt
          velocity.z = (pilot.z - oldZ) / dt
        }
        bounce = Math.max(0, bounce + (fall - 8 * dt) * dt)
        fall -= dt * 16
        if (bounce === 0) fall = 0
      } else city.collide(pilot)
      nearHub = hubs.findIndex((h) => Math.hypot(h.x - pilot.x, h.z - pilot.z, pilot.y) < 7.4)
      raceStep(dt)
      if (pair && (pair === opts.roster?.selected || opts.roster?.squad.includes(pair))) pair = ''
      blend += ((pair ? 1 : 0) - blend) * (opts.reduced ? 1 : 1 - Math.exp(-dt * 7))
      look.copy(pilot)
      look.x -= blend * 1.52
      look.z -= blend * 1.9
      look.y += walking ? 2.03 + bounce * 0.45 : 3.14
      if (!pressed) {
        holdLook = Math.max(0, holdLook - dt)
        if (!holdLook) lookYaw *= Math.exp(-dt * 3.6)
      }
      dest
        .set(0, Math.sin(pitch), Math.cos(pitch))
        .multiplyScalar(zoom + blend * T.MathUtils.clamp((1 - ratio) * 10, 0, 6))
        .applyAxisAngle(up, yaw + lookYaw)
        .add(look)
      dest.y = Math.max(-32, dest.y)
      city.cameraClearance(look, dest)
      if (walking) {
        dest.x = Math.min(dest.x, Math.abs(dest.z) < 11 ? 81 : 77)
        dest.y = Math.max(0.62, dest.y)
      }
      target.setFromRotationMatrix(new T.Matrix4().lookAt(dest, look, up))
      look.set(0, 1.9, 0)
    }
    const fov = opts.site
      ? 47
      : flight
        ? Math.max(homeFov, 55) + Math.min(11, velocity.length() * 0.18)
        : homeFov
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov += (fov - camera.fov) * (opts.reduced ? 1 : 1 - Math.exp(-dt * 6))
      camera.updateProjectionMatrix()
    }
    const k = opts.reduced ? 1 : 1 - Math.exp(-dt * 12)
    camera.position.lerp(dest, flight ? Math.max(k, Math.min(1, dt * 22)) : k)
    const speech = opts.field?.()
    const visitor = speech?.dataset.report ? speech.dataset.agent : undefined
    const meeting = visitor && visitor !== opts.roster?.selected
    const offsetAngle =
      speech && !meeting && !flight && !free && !opts.panel
        ? (T.MathUtils.clamp((speech.offsetHeight + 88) / innerHeight - 0.18, 0.015, 0.24) *
            camera.fov *
            Math.PI) /
          180
        : 0
    framing.copy(target)
    if (offsetAngle) framing.multiply(rise.setFromAxisAngle(rightAxis, offsetAngle))
    if (meeting && !opts.panel)
      framing.multiply(
        rise.setFromAxisAngle(
          up,
          Math.min(
            0.18,
            (innerWidth < 761 ? 0.185 : 0.079) * ratio * 2 * Math.tan((camera.fov * Math.PI) / 360),
          ),
        ),
      )
    camera.quaternion.slerp(framing, k)
    camera.updateMatrixWorld()
    const h = canvas.clientHeight
    const s = h / (2 * Math.tan((camera.fov * Math.PI) / 360))
    anchors.forEach((a, i) => {
      if (!free || flight) {
        if (a.style.transform || a.style.visibility) {
          a.style.transform = ''
          a.style.opacity = ''
          a.style.visibility = ''
        }
        return
      }
      const v = tmp.copy(anchorPos[i]).applyMatrix4(camera.matrixWorldInverse)
      const scale = 8 / -v.z
      if (v.z >= -2.8 || Math.abs(v.x / v.z) > ratio) {
        a.style.visibility = 'hidden'
        return
      }
      a.style.visibility = 'visible'
      a.style.opacity = String(Math.min(1, (-v.z - 1.6) / 1.8))
      a.style.transform =
        'translate3d(' +
        Math.round((v.x * s) / -v.z) +
        'px,' +
        Math.round((v.y * s) / v.z) +
        'px,0) translate(-50%,-50%) scale(' +
        Math.min(1.24, scale) +
        ')'
    })
    bg.position.copy(camera.position)
    if (!cached) {
      animateDeck(t)
      animateTraffic(t)
      city.animate(t, camera, trial?.count)
    }
    turn += dt
    const spin = T.MathUtils.smoothstep(turn, 0, 1.15)
    if (opts.roster) {
      const roster = opts.roster.agents.length
        ? opts.roster
        : { ...opts.roster, selected: 'offline', agents: [{ id: 'offline', name: 'OpenClaw', model: '' }] }
      const seen = ships.animate(
        roster,
        t,
        opts.reduced ? 0 : dt,
        spin,
        camera,
        pilot,
        flight ? yaw + 1.14 * blend : 0,
        flight,
        opts.reduced ? 0 : mx,
        opts.reduced ? 0 : my,
        velocity.length(),
        roll,
        visitor,
      )
      ships.walk(
        roster.selected,
        dt,
        pilot,
        yaw,
        pilot.x - oldX,
        pilot.z - oldZ,
        walking && !opts.dialogue && !opts.site,
        bounce,
        opts.reduced,
      )
      ships.project(roster.selected, camera, t, opts.reduced ? 0 : dt, !!opts.voice, !!opts.dialogue, mx, my)
      if (opts.partner && opts.dialogue) ships.link(roster, opts.partner, camera, t, spin)
      if (opts.site && !opts.dialogue) ships.escort(roster.selected, camera, t)
      ships.report(roster, camera, t, opts.reduced ? 0 : dt, visitor ? speech : null)
      if (speech && !opts.panel) {
        const v = ships.head(speech.dataset.agent || '', camera, true)
        const off = !v || Math.abs(v.z) > 1 || Math.abs(v.x) > 1.08 || Math.abs(v.y) > 1.1
        if (speech.hasAttribute('data-off') !== off) speech.toggleAttribute('data-off', off)
        const half = speech.offsetWidth * 0.5 + 10
        const dx = off ? innerWidth * 0.5 : (v.x + 1) * innerWidth * 0.5
        const x = T.MathUtils.clamp(dx, half, innerWidth - half)
        let anchorY = off ? 0 : (1 - v.y) * innerHeight * 0.5 - 5
        if (!visitor && pair && flight && innerWidth < 760) {
          const actor = ships.head(roster.selected, camera)
          if (actor) anchorY = Math.min(anchorY, (1 - actor.y) * innerHeight * 0.5 - 9)
        }
        const y = T.MathUtils.clamp(
          anchorY,
          speech.offsetHeight + (innerHeight < 600 ? 68 : 86),
          innerHeight * 0.7,
        )
        const transform =
          'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0) translate(-50%,-100%)'
        if (speech.style.transform !== transform) speech.style.transform = transform
        const offset = Math.round(T.MathUtils.clamp(dx - x, 20 - half, half - 20)) + 'px'
        if (speech.style.getPropertyValue('--tip') !== offset) speech.style.setProperty('--tip', offset)
      }
      const tag = opts.companion?.()
      if (tag && flight && !opts.panel) {
        const v = ships.head(roster.selected, camera)
        if (v) {
          const x = T.MathUtils.clamp((v.x + 1) * innerWidth * 0.5, innerWidth * 0.25, innerWidth * 0.75)
          const y = T.MathUtils.clamp(
            (1 - v.y) * innerHeight * 0.5 - 12,
            Math.min(innerHeight * 0.44, 215),
            innerHeight * 0.74,
          )
          tag.style.transform =
            'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0) translate(-50%,-100%)'
        }
      }
      nearest = flight && seen.range < 9 ? seen.near : ''
      if (flight && !opts.panel && now - lastHud > 96) {
        const d =
          realms.find((d) => Math.hypot(d.x - pilot.x, d.z - pilot.z) < d.radius + 10) ||
          districts.find((d) => Math.hypot(d.x - pilot.x, d.z - pilot.z) < 85)
        const district = d?.name || (Math.hypot(pilot.x, pilot.z) < 28 ? '指挥甲板' : '星港城区')
        const next: Flight = {
          trial: trial ? { ...trial } : undefined,
          x: pilot.x,
          y: pilot.y,
          z: pilot.z,
          heading: yaw,
          speed: Math.round(velocity.length()),
          district: walking ? (pilot.x < 53 ? '星港天桥' : '项目街区') : district,
          walking,
          gate: currentGate(),
          dock: currentDock(),
          hub: nearHub,
          near: nearest,
          target: walkTo >= 0 ? hubs[walkTo].name : waypoint?.name || '',
          distance:
            walkTo >= 0
              ? Math.round(Math.hypot(hubs[walkTo].x - pilot.x, hubs[walkTo].z - pilot.z))
              : waypoint
                ? Math.round(pilot.distanceTo(waypoint.point))
                : 0,
        }
        // Nearby ships keep drifting while the pilot hovers. Only publish
        // changes visible on the instruments, including proximity transitions.
        const previous = reported
        if (!previous || (Object.keys(next) as (keyof Flight)[]).some((k) => previous[k] !== next[k])) {
          reported = next
          opts.onFlight?.(next)
        }
        lastHud = now
      }
    }
    const force =
      flight && !opts.panel && !opts.reduced ? T.MathUtils.smoothstep(velocity.length(), 23, 76) : 0
    streaks.visible = force > 0
    if (force) {
      streaks.material.opacity = 0.53 * force
      const pos = streaks.geometry.getAttribute('position')
      tracers.forEach(([x, y, z], i) => {
        const start = -29 + ((z + t * 39) % 27)
        pos.setXYZ(2 * i, x, y, start)
        pos.setXYZ(2 * i + 1, x, y, start + force * 2.7 + 0.23)
      })
      pos.needsUpdate = true
    }
    renderer.info.reset()
    portraitAge = opts.dialogue ? portraitAge + dt : 0
    if (
      !cached &&
      portraitAge > 0.58 &&
      bg.material instanceof T.ShaderMaterial &&
      bg.material.uniforms.tex.value.image
    )
      freezeCity()
    compositor.draw(scene, camera, cached ? 1 : opts.quality)
    staticFrame = !!opts.staticPanel
    sceneStats.count++
    sceneStats.calls = renderer.info.render.calls
    sceneStats.triangles = renderer.info.render.triangles
  }
  id = requestAnimationFrame(frame)
  return {
    launch,
    enterNearby() {
      if (!flight || trial || opts.panel) return false
      const gate = currentGate(),
        dock = currentDock()
      if (gate) {
        stop()
        opts.enter?.(gate)
      } else if (nearHub >= 0) {
        stop()
        walkTo = -1
        opts.arrive?.(nearHub)
      } else if (dock) {
        stop()
        opts.dock?.(dock)
      } else return false
      return true
    },
    brake() {
      if (!flight || (!waypoint && walkTo < 0)) return false
      yaw += lookYaw
      stop()
      walkTo = -1
      return true
    },
    street,
    touch: (x, y) => district.touch(camera, (2 * x) / innerWidth - 1, (2 * y) / innerHeight - 1),
    home,
    station,
    jump,
    dispose() {
      scope.abort()
      cancelAnimationFrame(id)
      scene.traverse((m) => {
        if (m instanceof T.Mesh || m instanceof T.Line || m instanceof T.Points || m instanceof T.Sprite) {
          if (m instanceof T.InstancedMesh) m.dispose()
          m.geometry?.dispose()
          m.material.map?.dispose()
          m.material.uniforms?.tex?.value?.dispose()
          m.material.dispose()
        }
      })
      env.dispose()
      plate.dispose()
      compositor.dispose()
      renderer.dispose()
    },
  }
}
