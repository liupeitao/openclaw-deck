import { realms, type Realm } from './realms'
import { ScrollMap } from './scrollMap'
import { isEngineer } from '../server/codex.mjs'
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
import { dockNames, type Dock, hubs, gates, districts, suit, frames, locationOf, type Flight } from './atlas'
import { matches, type Agent } from './api'
import { Modal, SearchBox, Empty } from './ui'
const place = (x: number, z: number, color: string): CSSProperties => ({
  left: 50 + x / 10 + '%',
  top: 50 + z / 10 + '%',
  color,
})
const badge = (id: string, index: number) =>
  id === 'yanzhou'
    ? '书院讲师'
    : id === 'ken'
      ? '代码工程师'
      : id === 'bench'
        ? '验证'
        : id === 'kitty'
          ? '任务统筹'
          : isEngineer(id)
            ? '待机'
            : index === 0
              ? frames[0]
              : frames[1 + ((index - 1) % 6)]
function Radar({ where, agents }: { where: Flight; agents: Agent[] }) {
  const x = where?.x || 0,
    z = where?.z || 0
  const dots = agents.map((a, i) => ({ a, ...locationOf(i, a.id), i }))
  return (
    <div className="radar mini">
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

      {dots.map(({ a, x, z, i }) => (
        <i key={a.id} style={place(x, z, suit(a.id, i))} />
      ))}
      {[...districts, ...realms].map((d, i) => (
        <i key={i} style={place(d.x, d.z, d.color)} />
      ))}
      <Navigation
        fill="currentColor"
        style={{
          ...place(Math.max(-490, Math.min(490, x)), Math.max(-490, Math.min(490, z)), '#fff'),
          transform:
            'translate(-50%,-50%) rotate(' + (-45 - ((where?.heading || 0) * 180) / Math.PI) + 'deg)',
        }}
        size={14}
      />
    </div>
  )
}
type Navigate = (station?: number, unit?: number) => void
export function Atlas({
  visit,
  enter,
  agents,
  where,
  go,
  close,
  selected,
}: {
  agents: Agent[]
  where: Flight | null
  enter: (id: Realm) => void
  visit: (i: number) => void
  go: Navigate
  close: () => void
  selected: string
}) {
  const [q, set] = useState('')
  const [focus, highlight] = useState('')
  const destinations = realms.map((d, i) => ({ ...d, i })).filter((d) => matches(q, d.code, d.name, d.info))
  const zones = districts
    .map((d, i) => ({ ...d, i }))
    .filter((d) => matches(q, d.code, d.name, dockNames[d.dock], d.info))
  const pilots = agents
    .map((a, i) => ({ a, i }))
    .filter(({ a, i }) => a.id !== selected && matches(q, a.name, a.id, badge(a.id, i)))
  return (
    <Modal title="星港全舆图" variant="atlas" onClose={close} onHighlight={highlight}>
      <div className="mapbody">
        <div className="chart">
          <ScrollMap where={where} agents={agents} go={go} enter={enter} focus={focus} />
          <small>点地名直达新区　·　选航线亲自飞抵　·　F 入场</small>
        </div>
        <div className="places">
          <div className="tools">
            <SearchBox value={q} change={set} hint="搜地点、任务或智能体…" />
          </div>
          <div className="scroll list">
            {destinations.map((d) => (
              <div className="provinceRow" key={d.id} style={{ '--region': d.color } as CSSProperties}>
                <button
                  data-path={d.code}
                  className="row"
                  onClick={() => enter(d.id)}
                  onMouseEnter={() => highlight(d.code)}
                >
                  <b>{['壹', '贰', '叁'][d.i]}</b>
                  <span className="fill">
                    <strong>{d.name}</strong>
                    <small>
                      {['学院 · Git 仓库拆解', '悬赏令 · 问题与合并请求', '游艺场 · 飞靶挑战'][d.i]}
                    </small>
                  </span>
                </button>
                <button
                  className="row voyage"
                  data-path={d.code}
                  onMouseEnter={() => highlight(d.code)}
                  onClick={() => go(districts.length + d.i)}
                  title={'飞往' + d.name}
                >
                  <Plane size={16} />{' '}
                  <small>{Math.round(Math.hypot(d.x - (where?.x || 0), d.z - (where?.z || 0)))} m</small>
                </button>
              </div>
            ))}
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
              <button
                key={d.i}
                data-path={d.code}
                onMouseEnter={() => highlight(d.code)}
                className="row"
                onClick={() => go(d.i)}
              >
                <Orbit size={21} color={d.color} />
                <span className="crop fill">
                  <strong>
                    {d.name} · {d.code}
                  </strong>
                  <small>
                    F · {dockNames[d.dock]}　{d.info}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
            {pilots.map(({ a, i }) => (
              <button className="row" key={a.id} onClick={() => go(undefined, i)}>
                <Radio size={18} color={suit(a.id, i)} />
                <span className="crop fill">
                  <strong>{a.name}</strong>
                  <small>
                    {locationOf(i, a.id).station} · {badge(a.id, i)}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
            {!hubs.some((h) => matches(q, h.name, h.en, h.desc)) &&
              !destinations.length &&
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
  enter,
  signal,
  dock,
}: {
  where: Flight
  agents: Agent[]
  signal: boolean
  dock: (dest: Dock) => void
  map: () => void
  enter: (id: Realm) => void
}) {
  const port = signal && where.dock && districts.find((d) => d.dock === where.dock)
  return (
    <>
      {port && (
        <button
          className="dockSignal"
          style={{ '--port': port.color } as CSSProperties}
          onClick={() => dock(port.dock)}
        >
          <span>
            <small>
              {port.code}　/　{port.name}
            </small>
            {dockNames[port.dock]}
          </span>
          <kbd>F</kbd>
        </button>
      )}
      <button
        className="telemetry"
        onClick={
          where.gate && !where.target ? () => enter(where.gate!) : where.dock ? () => dock(where.dock!) : map
        }
        title={
          where.gate ? '进入 ' + where.district : where.dock ? '进入 ' + dockNames[where.dock] : '星港地图 M'
        }
      >
        <Radar where={where} agents={agents} />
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
                : where.gate
                  ? 'F 进入' + where.district
                  : where.dock
                    ? 'F 进入' + dockNames[where.dock]
                    : where.walking
                      ? (where.hub ?? -1) >= 0
                        ? 'F 进入' + hubs[where.hub!].name
                        : '步行 · F 新会话'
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
    </>
  )
}
export function Crew({
  plan,
  agents,
  selected,
  members,
  apply,
  close,
  write,
  dispatch,
}: {
  agents: Agent[]
  plan: () => void
  selected: string
  members: string[]
  apply: (ids: string[]) => void
  close: () => void
  write: boolean
  dispatch: (ids: string[], task: string) => void
}) {
  const [ids, set] = useState([...new Set([selected, ...members])].filter(Boolean).slice(0, selected ? 4 : 3))
  const [q, query] = useState(''),
    [task, edit] = useState('')
  function toggle(id: string) {
    if (id === selected) return
    if (ids.includes(id)) set(ids.filter((k) => k !== id))
    else if (ids.length < (selected ? 4 : 3)) set([...ids, id])
  }
  return (
    <Modal title="协作小队  /  最多 4 位智能体" onClose={close} variant="crew">
      <div className="tools">
        <button className="btn" onClick={plan}>
          开发接力 <kbd>7</kbd>
        </button>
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
          .filter(({ a, i }) => matches(q, a.id, a.name, badge(a.id, i)))
          .map(({ a, i }) => (
            <button
              key={a.id}
              disabled={a.id === selected || (ids.length >= (selected ? 4 : 3) && !ids.includes(a.id))}
              className="row"
              onClick={() => toggle(a.id)}
            >
              <Waypoints size={18} color={suit(a.id, i)} />
              <span className="crop fill">
                <strong>
                  {a.name} · {badge(a.id, i)}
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
          {ids.length === (selected ? 1 : 0) ? '单独行动' : '编队跟随'}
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
