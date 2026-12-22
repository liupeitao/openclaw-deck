import { useEffect, useRef, useState } from 'react'
import { Crosshair, Pause, Play, Trophy, X } from 'lucide-react'
import { round, step, shoot, duration } from './rangePhysics'
import { lake, paintDisc, birds } from './rangePaint'
import './range.css'

type Phase = 'ready' | 'live' | 'pause' | 'end'
type Spark = { x: number; y: number; vx: number; vy: number; age: number; color: string }
const bestKey = 'oc.deck:mingdi:v1'
function readBest() {
  try {
    return Math.max(0, Number(localStorage.getItem(bestKey)) || 0)
  } catch {
    return 0
  }
}
const cap = (n: number) => Math.max(0, Math.min(1, n))
export function Range({ close, reduced, audio }: { close: () => void; reduced: boolean; audio: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null),
    canvas = useRef<HTMLCanvasElement>(null)
  const [phase, set] = useState<Phase>('ready'),
    [best, save] = useState(readBest)
  const [stats, render] = useState(round)
  const commands = useRef({ toggle: () => {}, pause: () => {} })
  useEffect(() => {
    const el = canvas.current!,
      modal = dialog.current!,
      brush = el.getContext('2d')!
    const paper = document.createElement('canvas'),
      ink = paper.getContext('2d')!
    let w = 1,
      h = 1,
      last = 0,
      frame = 0,
      state: Phase = 'ready',
      r = round(),
      x = 0.5,
      y = 0.52,
      locked = 0
    let sparks: Spark[] = [],
      pop: { x: number; y: number; label: string; color: string; age: number }[] = [],
      flash = 0
    let context: AudioContext | undefined
    const keys = new Set<string>()
    function tone(hz: number, end: number) {
      if (!audio || !window.AudioContext) return
      try {
        context ??= new AudioContext()
        const ctx = context,
          osc = ctx.createOscillator(),
          gain = ctx.createGain(),
          now = ctx.currentTime
        osc.type = 'sine'
        osc.frequency.setValueAtTime(hz, now)
        osc.frequency.exponentialRampToValueAtTime(end, now + 0.11)
        gain.gain.setValueAtTime(0.062, now)
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(now)
        osc.stop(now + 0.2)
      } catch {}
    }
    function resize() {
      const rect = el.getBoundingClientRect()
      w = Math.max(1, rect.width)
      h = Math.max(1, rect.height)
      const ratio = Math.min(1.7, devicePixelRatio, Math.sqrt(3000000 / (w * h)))
      el.width = paper.width = Math.round(w * ratio)
      el.height = paper.height = Math.round(h * ratio)
      for (const c of [brush, ink]) c.setTransform(ratio, 0, 0, ratio, 0, 0)
      lake(ink, w, h)
      draw(0)
    }
    function change(s: Phase) {
      state = s
      set(s)
      keys.clear()
      if (s === 'live') {
        el.focus({ preventScroll: true })
        last = performance.now()
      }
      if (s === 'end') {
        const record = Math.max(readBest(), r.score)
        save(record)
        try {
          localStorage.setItem(bestKey, String(record))
        } catch {}
      }
      render({ ...r })
      request()
    }
    function toggle() {
      if (state === 'live') return change('pause')
      if (state !== 'pause') {
        r = round()
        sparks = []
        pop = []
        x = 0.5
        y = 0.51
        locked = 0
        flash = 0
        step(r, 0, w, h)
      }
      tone(280, 550)
      change('live')
    }
    function pause() {
      if (state === 'live') change('pause')
    }
    commands.current = { toggle, pause }
    function fire() {
      if (state !== 'live') return
      const result = shoot(r, x, y, w, h)
      locked = 0
      flash = 0.115
      if (result) {
        const { disc, points, center } = result
        const color = disc.gold ? '#ffda67' : '#77ffeb'
        pop.push({ x: disc.x, y: disc.y, label: (center ? '正中 ' : '') + '+' + points, color, age: 0 })
        if (!reduced)
          for (let i = 0; i < 34; i++) {
            const angle = 6.28 * Math.random(),
              v = 70 + Math.random() * 240
            sparks.push({
              x: disc.x * w,
              y: disc.y * h,
              vx: v * Math.cos(angle),
              vy: v * Math.sin(angle),
              age: 0,
              color: i % 3 === 0 ? '#fff' : color,
            })
          }
        tone(disc.gold ? 760 : 430, center ? 1590 : 990)
      } else {
        pop.push({ x, y, label: '脱靶', color: '#ffad99', age: 0 })
        tone(182, 70)
      }
      render({ ...r })
    }
    function track() {
      const disc = r.discs.find((d) => d.id === locked)
      if (disc) {
        x = disc.x
        y = disc.y
      } else locked = 0
    }
    function cycle() {
      const i = r.discs.findIndex((d) => d.id === locked)
      locked = r.discs[i + 1]?.id || r.discs[0]?.id || 0
      track()
    }
    function aim(e: PointerEvent) {
      if (state !== 'live') return
      const bounds = el.getBoundingClientRect()
      x = cap((e.clientX - bounds.left) / bounds.width)
      y = cap((e.clientY - bounds.top) / bounds.height)
      locked = 0
    }
    function down(e: PointerEvent) {
      if (state !== 'live' || e.button !== 0 || !e.isPrimary) return
      e.preventDefault()
      aim(e)
      fire()
    }
    function key(e: KeyboardEvent) {
      if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return
      if (e.code === 'KeyP') {
        e.preventDefault()
        if (!e.repeat) toggle()
        return
      }
      if (e.code === 'Space' || e.code === 'Enter') {
        if (state !== 'live' && e.target instanceof HTMLButtonElement) return
        e.preventDefault()
        if (!e.repeat) {
          if (state === 'live') fire()
          else toggle()
        }
        return
      }
      if (state !== 'live') return
      if (e.code === 'Tab') {
        e.preventDefault()
        if (!e.repeat) cycle()
        return
      }
      if (
        ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(e.code)
      ) {
        locked = 0
        keys.add(e.code)
        e.preventDefault()
      }
    }
    const release = (e: KeyboardEvent) => keys.delete(e.code)
    const held = (a: string, b: string) => Number(keys.has(a) || keys.has(b))
    function draw(dt: number) {
      const c = brush
      c.drawImage(paper, 0, 0, w, h)
      birds(c, w, h, reduced ? 0 : r.time)
      for (const d of r.discs) paintDisc(c, d, w, h, reduced ? 0 : r.time)
      for (const p of sparks) {
        p.x += dt * p.vx
        p.y += dt * p.vy
        p.vy += dt * 490
        p.age += dt
        c.globalAlpha = cap(1 - p.age / 0.6)
        c.fillStyle = p.color
        c.fillRect(p.x, p.y, 5, 3)
      }
      sparks = sparks.filter((p) => p.age < 0.6)
      for (const p of pop) {
        p.age += dt
        c.globalAlpha = cap(1 - (p.age - 0.38) * 2)
        c.font = 'bold 22px sans-serif'
        c.textAlign = 'center'
        c.fillStyle = p.color
        c.lineWidth = 4
        c.strokeStyle = '#122133'
        const px = Math.min(w - 56, Math.max(56, p.x * w)),
          py = p.y * h - 28 - p.age * (reduced ? 0 : 64)
        c.strokeText(p.label, px, py)
        c.fillText(p.label, px, py)
      }
      pop = pop.filter((p) => p.age < 0.9)
      c.globalAlpha = 1
      if (state !== 'live') return
      flash = Math.max(0, flash - dt)
      c.save()
      c.translate(x * w, y * h)
      for (let i = 0; i < 2; i++) {
        c.strokeStyle = i === 0 ? '#161631b0' : locked ? '#7effda' : '#fff'
        c.lineWidth = i === 0 ? 4 : 1.75
        c.beginPath()
        c.arc(0, 0, 15 + flash * 60, 0, 2 * Math.PI)
        c.stroke()
        for (let j = 0; j < 4; j++) {
          c.rotate(Math.PI / 2)
          c.beginPath()
          c.moveTo(0, 8)
          c.lineTo(0, 24)
          c.stroke()
        }
      }
      c.fillStyle = 'white'
      c.fillRect(-2, -2, 4, 4)
      c.restore()
    }
    function request() {
      if (!frame) frame = requestAnimationFrame(loop)
    }
    function loop(now: number) {
      frame = 0
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000))
      last = now
      if (state === 'live') {
        x = cap(x + ((held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft')) * dt * 580) / w)
        y = cap(y + ((held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp')) * dt * 580) / h)
        const prev = Math.floor(r.time * 10),
          streak = r.streak
        step(r, dt, w, h)
        track()
        if (r.time >= duration) change('end')
        else if (prev !== Math.floor(r.time * 10) || streak !== r.streak) render({ ...r })
      }
      draw(dt)
      if (state === 'live') request()
    }
    modal.showModal()
    el.focus()
    const obs = new ResizeObserver(resize)
    obs.observe(el)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', pause)
    document.addEventListener('visibilitychange', pause)
    el.addEventListener('pointermove', aim)
    el.addEventListener('pointerdown', down)
    return () => {
      cancelAnimationFrame(frame)
      obs.disconnect()
      modal.close()
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', pause)
      document.removeEventListener('visibilitychange', pause)
      el.removeEventListener('pointermove', aim)
      el.removeEventListener('pointerdown', down)
      void context?.close()
    }
  }, [audio, reduced])
  const end = phase === 'end',
    live = phase === 'live'
  return (
    <dialog
      aria-label="鸣镝泽飞靶场"
      className="archery"
      onCancel={(e) => {
        e.preventDefault()
        if (live) commands.current.pause()
        else close()
      }}
      ref={dialog}
      data-phase={phase}
    >
      <canvas ref={canvas} tabIndex={0} aria-label="瞄准飞靶，Tab 锁定，空格射击" />
      <div className="rangeHud">
        <span>
          鸣镝泽 <em>飞靶</em>
        </span>
        <b>
          {stats.score.toString().padStart(5, '0')} <small>得分</small>
        </b>
        <span>
          ×{stats.streak} <small>连击</small>
        </span>
        <strong>{(duration - stats.time).toFixed(1)} s</strong>
        {live && (
          <button className="ico" aria-label="暂停" onClick={() => commands.current.pause()}>
            <Pause />
          </button>
        )}
        <button className="ico" aria-label="离场" onClick={close}>
          <X />
        </button>
      </div>
      <div className="rangeTime" style={{ transform: 'scaleX(' + (1 - stats.time / duration) + ')' }} />
      {!live && (
        <div className="rangeTitle">
          <div>
            <Crosshair size={17} /> 星港游艺　 /　壹
          </div>
          <h1>{end ? '收弓' : phase === 'pause' ? '暂歇' : '落日鸣镝'}</h1>
          {end ? (
            <p>
              命中 {stats.hits} / {stats.shots}　正中 {stats.perfect}　最高连击 {stats.longest}
            </p>
          ) : (
            <p>
              碧靶 100 分，金靶 250 分。
              <br />
              命中靶心再加 50 分，连中叠加奖励。
            </p>
          )}
          <button className="startRange" onClick={() => commands.current.toggle()}>
            <Play size={18} />
            {end ? '再来一局' : phase === 'pause' ? '继续挑战' : '开始挑战'} <kbd>Space</kbd>
          </button>
          <small>
            <Trophy size={14} /> 本机最佳　{best}
          </small>
        </div>
      )}
      <div className="rangeGuide">
        <span>点击或触屏射击</span>
        <span>方向键瞄准　Tab 锁定　Space 射击</span>
        <span>P 暂停　Esc 返回</span>
      </div>
    </dialog>
  )
}
