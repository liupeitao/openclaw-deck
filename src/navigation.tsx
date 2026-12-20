import { useState, type CSSProperties } from 'react'
import {
  ChevronRight,
  Crosshair,
  Navigation,
  Waypoints,
  Orbit,
  Radio,
  Check,
  Users,
  SendHorizontal,
  Map as MapIcon,
  Plane,
} from 'lucide-react'
import { hubs, gates, districts, skins, frames, locationOf, type Flight } from './atlas'
import { matches, type Agent } from './api'
import { Modal, SearchBox, Empty } from './ui'
const place = (x: number, z: number, color: string): CSSProperties => ({
  left: 50 + x / 10 + '%',
  top: 50 + z / 10 + '%',
  color,
})
const badge = (index: number) => (index === 0 ? frames[0] : frames[1 + ((index - 1) % 6)])
function Radar({
  where,
  agents,
  small,
  go,
}: {
  where: Flight | null
  agents: Agent[]
  small?: boolean
  go?: (station?: number, unit?: number) => void
}) {
  const x = where?.x || 0,
    z = where?.z || 0
  const dots = agents.map((a, i) => ({ a, ...locationOf(i), i }))
  return (
    <div className={'radar ' + (small ? 'mini' : '')}>
      <svg viewBox="-500 -500 1000 1000" aria-hidden="true">
        {[74, 179, 340].map((n) => (
          <circle key={n} r={n} />
        ))}
        {districts.map((d, i) => (
          <g key={i}>
            <line x1="0" x2={d.x} y1="0" y2={d.z} />
            <circle cx={d.x} cy={d.z} r="42" style={{ stroke: d.color }} />
          </g>
        ))}
      </svg>
      {!small && <span className="north">N</span>}
      {dots.map(({ a, x, z, i }) => (
        <i key={a.id} style={place(x, z, skins[i % skins.length])} />
      ))}
      {districts.map((d, i) =>
        small ? (
          <i key={i} style={place(d.x, d.z, d.color)} />
        ) : (
          <button className="mapPin" style={place(d.x, d.z, d.color)} key={i} onClick={() => go?.(i)}>
            {d.name}
          </button>
        ),
      )}
      <Navigation
        fill="currentColor"
        style={{
          ...place(Math.max(-490, Math.min(490, x)), Math.max(-490, Math.min(490, z)), '#fff'),
          transform:
            'translate(-50%,-50%) rotate(' + (-45 - ((where?.heading || 0) * 180) / Math.PI) + 'deg)',
        }}
        size={small ? 14 : 22}
      />
    </div>
  )
}
type Navigate = (station?: number, unit?: number) => void
export function Atlas({
  visit,
  agents,
  where,
  go,
  close,
  selected,
}: {
  agents: Agent[]
  where: Flight | null
  visit: (i: number) => void
  go: Navigate
  close: () => void
  selected: string
}) {
  const [q, set] = useState('')
  const zones = districts.map((d, i) => ({ ...d, i })).filter((d) => matches(q, d.code, d.name))
  const pilots = agents
    .map((a, i) => ({ a, i }))
    .filter(({ a, i }) => a.id !== selected && matches(q, a.name, a.id, badge(i)))
  return (
    <Modal title="星港地图  /  自动导航" variant="atlas" onClose={close}>
      <div className="mapbody">
        <div className="chart">
          <Radar where={where} agents={agents} go={go} />
          <small>选择目的地开始飞行 · 空格刹停 · F 交互</small>
        </div>
        <div className="places">
          <div className="tools">
            <SearchBox value={q} change={set} hint="定位城区或智能体…" />
          </div>
          <div className="scroll list">
            {matches(q, '环城巡航', 'tour') && (
              <button className="row" onClick={() => go(-1)}>
                <Plane size={21} className="cyan" />
                <span className="crop fill">
                  <strong>{where?.target === '巡航' ? '结束巡航' : '环城巡航'}</strong>
                  <small>沿天际线飞行 · WASD 随时接管</small>
                </span>
                <kbd>C</kbd>
              </button>
            )}
            {matches(q, '穿环计时', 'race') && (
              <button className="row" onClick={() => go(-2)}>
                <Crosshair size={21} color="#ff9e55" />
                <span className="crop fill">
                  <strong>穿环计时</strong>
                  <small>穿越 5 道航门 · 挑战个人纪录</small>
                </span>
                <kbd>V</kbd>
              </button>
            )}
            {hubs.map(
              (h, i) =>
                matches(q, h.name, h.en, h.desc) && (
                  <button className="row" key={h.key} onClick={() => visit(i)}>
                    <Waypoints size={20} color={h.color} />
                    <span className="crop fill">
                      <strong>{h.name}</strong>
                      <small>{h.desc}</small>
                    </span>
                    <kbd>{h.key}</kbd>
                  </button>
                ),
            )}
            {zones.map((d) => (
              <button key={d.i} className="row" onClick={() => go(d.i)}>
                <Orbit size={21} color={d.color} />
                <span className="crop fill">
                  <strong>
                    {d.name} · {d.code}
                  </strong>
                  <small>{d.info}</small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
            {pilots.map(({ a, i }) => (
              <button className="row" key={a.id} onClick={() => go(undefined, i)}>
                <Radio size={18} color={skins[i % skins.length]} />
                <span className="crop fill">
                  <strong>{a.name}</strong>
                  <small>
                    {districts[locationOf(i).station].name} · {badge(i)}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
            {!hubs.some((h) => matches(q, h.name, h.en, h.desc)) &&
              !zones.length &&
              !pilots.length &&
              !matches(q, '环城巡航', 'tour', '穿环计时', 'race') && <Empty>没有找到地点</Empty>}
          </div>
        </div>
      </div>
    </Modal>
  )
}
export function Instruments({
  where,
  agents,
  map,
  interact,
}: {
  where: Flight
  agents: Agent[]
  map: () => void
  interact: (id: string) => void
}) {
  return (
    <>
      <button className="telemetry" onClick={map} title="星港地图 M">
        <Radar where={where} agents={agents} small />
        <span>
          <b>
            {where.district} <MapIcon size={15} />
          </b>
          <small>
            ALT {Math.round(where.y + 36)} m　{where.speed} m/s
          </small>
          <small>
            {where.target === '巡航'
              ? '巡航中 · 空格刹停'
              : where.target
                ? where.target + ' · ' + where.distance + ' m'
                : where.walking
                  ? 'B 步行 · F 进入'
                  : 'M 导航 · Shift 加速'}
          </small>
        </span>
      </button>
      {where.trial && (
        <button className="race" onClick={map}>
          <b>
            {where.trial.count} / {gates.length}　{where.trial.seconds.toFixed(2)} s
          </b>
          <span>{where.trial.guide}　·　V 重来</span>
          {where.trial.best > 0 && <small>最佳 {where.trial.best.toFixed(2)} s</small>}
        </button>
      )}
      {where.near && !where.trial && (
        <button className="near" onClick={() => interact(where.near)}>
          <kbd>F</kbd>与 {where.near} 对话 <small>{Math.round(where.range)} m</small>
        </button>
      )}
    </>
  )
}
export function Crew({
  agents,
  selected,
  members,
  apply,
  close,
  write,
  dispatch,
}: {
  agents: Agent[]
  selected: string
  members: string[]
  apply: (ids: string[]) => void
  close: () => void
  write: boolean
  dispatch: (ids: string[], task: string) => void
}) {
  const [ids, set] = useState([...new Set([selected, ...members])].filter(Boolean).slice(0, 4))
  const [q, query] = useState(''),
    [task, edit] = useState('')
  function toggle(id: string) {
    if (id === selected) return
    if (ids.includes(id)) set(ids.filter((k) => k !== id))
    else if (ids.length < 4) set([...ids, id])
  }
  return (
    <Modal title="协作小队  /  最多 4 位智能体" onClose={close} variant="crew">
      <div className="tools">
        <SearchBox value={q} change={query} hint="搜索成员 · ↑ ↓ 定位 · Enter 加入或离队" />
      </div>
      <div className="squadstrip">
        {ids.map((id, i) => (
          <button disabled={id === selected} key={id} onClick={() => toggle(id)} title={id}>
            {i === 0 ? <Crosshair size={14} /> : <Users size={14} />}
            <span className="crop">{id}</span>
            {i !== 0 ? ' ×' : ''}
          </button>
        ))}
      </div>
      <div className="scroll list">
        {agents
          .map((a, i) => ({ a, i }))
          .filter(({ a, i }) => matches(q, a.id, a.name, badge(i)))
          .map(({ a, i }) => (
            <button
              key={a.id}
              disabled={a.id === selected || (ids.length >= 4 && !ids.includes(a.id))}
              className="row"
              onClick={() => toggle(a.id)}
            >
              <Waypoints size={18} color={skins[i % skins.length]} />
              <span className="crop fill">
                <strong>
                  {a.name} · {badge(i)}
                </strong>
                <small>{a.model || '网关默认'}</small>
              </span>
              {ids.includes(a.id) ? <Check className="mint" size={18} /> : <span>+</span>}
            </button>
          ))}
      </div>
      <textarea
        rows={2}
        placeholder="可选 · 给小队的共同任务，分别创建独立会话…"
        value={task}
        maxLength={32000}
        onChange={(e) => edit(e.target.value)}
      />
      <div className="tools">
        <button className="btn" onClick={() => apply(ids)}>
          <Plane size={15} />
          {ids.length === 1 ? '单独行动' : '编队跟随'}
        </button>
        <button
          className="btn primary"
          disabled={!write || !task.trim() || ids.length < 2}
          onClick={() => dispatch(ids, task)}
        >
          <SendHorizontal size={15} />
          确认派发…
        </button>
      </div>
    </Modal>
  )
}
