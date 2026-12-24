import { useState, useEffect } from 'react'
import { MoonStar, Sun, Sunrise, Sunset } from 'lucide-react'
import { skyAt, skyLabel, skyModes, skies, type SkyMode } from './skyTime'
import './sky.css'

const glyph = { day: Sun, dawn: Sunrise, dusk: Sunset, night: MoonStar }
function useTime() {
  const [stamp, set] = useState(Date.now)
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) set(Date.now())
    }
    const timer = setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  return stamp
}
function hhmm(hour: number) {
  const mins = Math.floor(hour * 60 + 1e-8)
  return [Math.floor(mins / 60), mins % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
export function SkyClock({ mode, change }: { mode: SkyMode; change: (reset: boolean) => void }) {
  const stamp = useTime()
  const { phase } = skyAt(mode, stamp),
    Icon = glyph[phase]
  const label = skyLabel(mode, stamp)
  const clock = hhmm(skyAt('local', stamp).hour)
  return (
    <button
      className="skyClock"
      data-phase={phase}
      data-mode={mode}
      aria-label={'星港天色 · ' + label + ' · 本机 ' + clock}
      title={label + '　Z 切换天色 · Shift+Z 跟随本机时间'}
      onClick={(e) => change(e.shiftKey)}
    >
      <Icon size={16} />
      <span>
        <time className="clock">{clock}</time>
        <small>{label.split(' · ')[0]}</small>
      </span>
    </button>
  )
}
export function SkyControls({
  mode,
  change,
  flat,
}: {
  mode: SkyMode
  change: (s: SkyMode) => void
  flat: boolean
}) {
  const stamp = useTime()
  const { phase, hour } = skyAt(mode, stamp),
    Icon = glyph[phase]
  const current = hhmm(skyAt('local', stamp).hour)
  return (
    <section className="skyOptions" data-mode={mode} data-phase={phase}>
      <label className="option">
        <span>星港天色</span>
        <select aria-label="星港天色" value={mode} onChange={(e) => change(e.target.value as SkyMode)}>
          {skyModes.map((m) => (
            <option key={m} value={m}>
              {skies[m]}
            </option>
          ))}
        </select>
      </label>
      <div className="skyPreview">
        <div>
          <Icon size={15} />
          <strong>{skyLabel(mode, stamp)}</strong>
          <span>
            {mode === 'cycle' ? '演示 ' + hhmm(hour) + '　' : ''}本机 {current}
          </span>
        </div>
        <div className="skyTrack" aria-hidden="true">
          <i style={{ left: (hour / 24) * 100 + '%' }} />
        </div>
        <small>
          {mode === 'local'
            ? '05 时晨曦　08 时白昼　17 时晚霞　20 时入夜'
            : mode === 'cycle'
              ? '两分钟模拟一天，任务与定时器保持本机时间'
              : '当前为固定天色，选择「跟随本机时间」恢复自动变化'}
        </small>
        {flat && <small>三维渲染不可用，当前仅显示背景色调变化。</small>}
      </div>
    </section>
  )
}
export function FlatCity({ mode }: { mode: SkyMode }) {
  const stamp = useTime()
  const { day, twilight, dusk } = skyAt(mode, stamp)
  return (
    <img
      className="backup"
      alt=""
      src="/deck.webp"
      style={{
        filter:
          'brightness(' +
          (1 + 0.8 * day + 0.42 * twilight) +
          ') sepia(' +
          twilight * 0.56 +
          ') hue-rotate(' +
          -dusk * 38 +
          'deg)',
      }}
    />
  )
}
