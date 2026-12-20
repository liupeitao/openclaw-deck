import * as T from 'three'
import { deck, sky, traffic } from './deck'
import { lobster, lights, studio } from './model'

export type WorldControls = {
  home: () => void
  station: (i: number) => void
  jump: () => void
  dispose: () => void
}
export type Options = { busy: boolean; paused: boolean; reduced: boolean; quality: number; panel: boolean }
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
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(40, 1, 0.05, 160)
  const glow = lights(),
    env = studio(scene),
    bg = sky(scene)
  const animateDeck = deck(scene, glow),
    animateTraffic = traffic(scene, glow)
  const robot = lobster(scene, glow)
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
    lastQ = 0,
    ratio = 1
  const anchors = [...document.querySelectorAll<HTMLElement>('[data-station]')]
  const anchorPos: T.Vector3[] = []
  const scope = new AbortController(),
    signal = scope.signal
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    lastQ = opts.quality
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, lastQ))
    renderer.setSize(w, h, false)
    ratio = w / h
    camera.aspect = ratio
    camera.fov = w > 860 ? Math.max(40, Math.min(56, 41 / ratio)) : Math.max(40, Math.min(67, 33.6 / ratio))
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
    freeMode(false)
    dest.copy(homePos)
    keys.clear()
    target.setFromRotationMatrix(new T.Matrix4().lookAt(homePos, look, camera.up))
  }
  function station(i: number) {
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
  const ray = new T.Raycaster(),
    uv = new T.Vector2()
  function pick() {
    uv.set(mx, -my)
    ray.setFromCamera(uv, camera)
    return ray.intersectObject(robot.actor, true).some((hit) => hit.object instanceof T.Mesh)
  }
  function onMove(e: PointerEvent) {
    mx = (e.clientX / innerWidth) * 2 - 1
    my = (e.clientY / innerHeight) * 2 - 1
    if (pressed) {
      if (!drag && Math.hypot(e.clientX - px, e.clientY - py) < 4) return
      drag = true
      freeMode(true)
      rot.y -= (e.clientX - px) * 0.003
      rot.x = T.MathUtils.clamp(rot.x - (e.clientY - py) * 0.0027, -1.34, 0.9)
      target.setFromEuler(rot)
      px = e.clientX
      py = e.clientY
    } else if (e.target === canvas) {
      hover = pick()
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
        if (pick()) {
          jump()
          select()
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
          'ArrowUp',
          'ArrowDown',
          'ArrowRight',
          'ArrowLeft',
        ].includes(e.code)
      ) {
        if (e.code !== 'ShiftLeft') {
          freeMode(true)
          e.preventDefault()
        }
        keys.add(e.code)
      }
      if (e.code === 'Home' || e.code === 'KeyR') home()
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
  const down = (key: string) => Number(keys.has(key))
  function frame(now: number) {
    id = requestAnimationFrame(frame)
    if (lastQ !== opts.quality) resize()
    if (
      document.hidden ||
      now - lastPaint < (opts.panel ? 60 : opts.reduced && !free ? 50 : opts.quality < 1 ? 32 : 15)
    )
      return
    const dt = Math.min(0.066, (now - last) / 1000)
    last = now
    lastPaint = now
    if (!opts.reduced && !opts.paused) t += dt
    if (opts.panel) keys.clear()
    const speed = (down('ShiftLeft') ? 10 : 4) * dt
    if (free && keys.size) {
      const offset = tmp
        .set(down('KeyD') - down('KeyA'), 0, down('KeyS') - down('KeyW'))
        .applyQuaternion(target)
      offset.y += down('KeyE') - down('KeyQ')
      dest.addScaledVector(offset, speed)
      rot.y += dt * (down('ArrowLeft') - down('ArrowRight'))
      rot.x = T.MathUtils.clamp(rot.x + dt * (down('ArrowUp') - down('ArrowDown')), -1.34, 0.9)
      target.setFromEuler(rot)
    }
    dest.y = T.MathUtils.clamp(dest.y, 0.66, 9)
    const r = Math.hypot(dest.x, dest.z)
    if (r > 12.75) {
      dest.x *= 12.75 / r
      dest.z *= 12.75 / r
    }
    const k = opts.reduced ? 1 : 1 - Math.exp(-dt * 12)
    camera.position.lerp(dest, k)
    camera.quaternion.slerp(target, k)
    camera.updateMatrixWorld()
    const h = canvas.clientHeight
    const s = h / (2 * Math.tan((camera.fov * Math.PI) / 360))
    anchors.forEach((a, i) => {
      if (!free) {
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
    animateDeck(t)
    animateTraffic(t)
    turn += dt
    const spin = T.MathUtils.smoothstep(turn, 0, 1.15)
    robot.animate(t, spin, opts.reduced ? 0 : mx, opts.reduced ? 0 : my, opts.busy || (hover && free))
    renderer.render(scene, camera)
  }
  id = requestAnimationFrame(frame)
  return {
    home,
    station,
    jump,
    dispose() {
      scope.abort()
      cancelAnimationFrame(id)
      scene.traverse((m) => {
        if (m instanceof T.Mesh || m instanceof T.Points || m instanceof T.Sprite) {
          m.geometry?.dispose()
          m.material.map?.dispose()
          m.material.uniforms?.tex?.value?.dispose()
          m.material.dispose()
        }
      })
      env.dispose()
      renderer.dispose()
    },
  }
}
