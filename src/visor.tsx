import { useRef, type CSSProperties, type KeyboardEvent } from 'react'
import {
  Activity,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Focus,
  MessageSquare,
  Navigation,
  Pause,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Signal,
  X,
} from 'lucide-react'
import { isEngineer } from '../server/codex.mjs'
import { type Agent, type Job, type Session, type Live, matches, time, status, failed, fmt } from './api'
import { type Flight, suit } from './atlas'
import { type EventItem, Modal } from './ui'
import { sessionStatus } from './progress'
import './visor.css'

const scopes = {
  agents: {
    title: '智能体',
    key: 2,
    icon: Focus,
    color: '#ffce7e',
    hint: '搜索名称或模型',
    tabs: ['全部', '运行中', '待命'],
  },
  feed: {
    title: '实时动态',
    key: 5,
    icon: Activity,
    color: '#5ff3ce',
    hint: '搜索动态或智能体',
    tabs: ['全部', '会话', '定时任务', '异常'],
  },
  jobs: {
    title: '调度台',
    key: 4,
    icon: CalendarClock,
    color: '#cba6ff',
    hint: '搜索任务、智能体或计划',
    tabs: ['全部', '已启用', '异常', '已暂停'],
  },
  sessions: {
    title: '会话台',
    key: 3,
    icon: MessageSquare,
    color: '#6ddcff',
    hint: '搜索会话或智能体',
    tabs: ['全部', '运行中', '异常', '未读'],
  },
}
export type Scope = keyof typeof scopes
export const isScope = (name: string | null): name is Scope => !!name && Object.hasOwn(scopes, name)
const modes = Object.keys(scopes) as Scope[]
const pad = (n: number) => String(n).padStart(2, '0')
type Item = {
  id: string
  name: string
  agent: string
  detail: string
  label: string
  state: string
  session?: Session
  job?: Job
  actor?: Agent
}
type Props = {
  mode: Scope
  where: Flight
  privateMode: boolean
  online: boolean
  write: boolean
  reduced: boolean
  agents: Agent[]
  busy: Set<string>
  selected?: Agent
  sessions: Session[]
  jobs: Job[]
  events: EventItem[]
  live: Record<string, Live>
  pins: Session[]
  accept: (s: Session) => boolean
  query: string
  search: (s: string) => void
  cursor: string
  move: (id: string) => void
  filter: number
  narrow: (i: number) => void
  loading: boolean
  more: boolean
  pending: boolean
  next: () => void
  refresh: () => void
  open: (mode: Scope) => void
  close: () => void
  pick: (agent: Agent) => void
  dossier: (agent: Agent, sessions: boolean) => void
  start: (a: Agent) => void
  resume: (s: Session) => void
  pin: (s: Session) => void
  inspect: (j: Job) => void
}

function choices(p: Props) {
  const { privateMode: hide, query, filter, mode } = p
  const rows: Item[] = []
  const agents = new Map(p.agents.map((a) => [a.id, a]))
  if (mode === 'agents') {
    for (const a of p.agents) {
      const working = p.busy.has(a.id)
      if (!matches(query, a.id, a.name, a.model) || (filter === 1 && !working) || (filter === 2 && working))
        continue
      rows.push({
        id: a.id,
        name: a.name,
        agent: a.id,
        detail: a.model || '网关默认',
        label: working ? '执行中' : '待命',
        state: working ? 'running' : 'idle',
        actor: a,
      })
    }
    return rows
  }
  function session(s: Session, at?: number) {
    const state = sessionStatus(s, p.live[s.id])
    const name = hide
      ? s.main
        ? '主会话'
        : '会话 · ' + s.id.slice(0, 6)
      : s.title || (s.main ? '主会话' : s.model || '对话')
    const owner = agents.get(s.agent)?.name || s.agent
    if (
      mode === 'sessions'
        ? !p.accept(s)
        : !matches(query, owner, s.agent, name, s.model, s.main ? '主会话 main' : '') ||
          filter === 2 ||
          (filter === 3 && !failed(state))
    )
      return
    rows.push({
      id: 's:' + s.id,
      agent: s.agent,
      name,
      session: s,
      state,
      label: status(state),
      detail: [owner, time(at ?? s.updated, true), s.model, s.tokens ? fmt(s.tokens) + ' tokens' : '']
        .filter(Boolean)
        .join(' · '),
    })
  }
  function task(j: Job, at?: number) {
    const owner = agents.get(j.agent)?.name || j.agent
    const name = hide ? '定时任务 · ' + j.id.slice(0, 6) : j.name
    if (!matches(query, name, j.agent, owner, hide ? '' : j.schedule)) return
    if (
      mode === 'jobs'
        ? ![true, j.enabled, failed(j.status), !j.enabled][filter]
        : filter === 1 || (filter === 3 && !failed(j.status))
    )
      return
    const stamp = at
      ? time(at, true)
      : j.enabled
        ? '下次 ' + time(j.next, true)
        : '上次 ' + time(j.last, true)
    rows.push({
      id: 'j:' + j.id,
      agent: j.agent,
      name,
      job: j,
      state: j.status,
      label: at || j.enabled ? status(j.status) : '已暂停',
      detail: [owner, stamp, hide ? '' : j.schedule].filter(Boolean).join(' · '),
    })
  }
  if (mode === 'sessions') for (const s of p.sessions) session(s)
  if (mode === 'jobs') for (const j of p.jobs) task(j)
  if (mode === 'feed')
    for (const e of p.events) {
      if (e.session) session(e.session, e.at)
      else if (e.job) task(e.job, e.at)
    }
  return rows
}

// The atlas is generated from the same models as fleet.ts. Reuse an existing
// silhouette for very large rosters, without creating any WebGL contexts.
function Portrait({ item, agents }: { item: Item; agents: Agent[] }) {
  const i = agents.findIndex((a) => a.id === item.agent)
  const cell = isEngineer(item.agent) ? 34 : item.agent === 'yanzhou' ? 35 : i < 34 ? i : 19 + ((i - 19) % 6)
  if (cell < 0) return <MessageSquare />
  return (
    <span
      aria-hidden="true"
      className={'opticPortrait' + (cell < 34 && cell % 6 === 1 ? ' wings' : '')}
      style={{ backgroundPosition: (cell % 6) * 20 + '% ' + Math.floor(cell / 6) * 20 + '%' }}
    />
  )
}
function Badge({ row }: { row: Item }) {
  return (
    <span className={'opticBadge ' + (failed(row.state) ? 'bad' : row.state === 'running' ? 'working' : '')}>
      {row.state === 'running' ? <Activity size={17} /> : <i />}
      {row.label}
    </span>
  )
}
function Reticle() {
  return (
    <svg className="opticHalo" aria-hidden="true" viewBox="0 0 440 380">
      <defs>
        <radialGradient id="visorLight">
          <stop stopColor="white" />
          <stop offset=".35" stopColor="currentColor" stopOpacity=".67" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="visorBeam" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity="0" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".27" />
        </linearGradient>
      </defs>
      <g fill="none" stroke="currentColor" transform="translate(220 171)">
        <circle r="146" opacity=".29" />
        <circle r="160" opacity=".5" strokeWidth="5" strokeDasharray="2 12" />
        <circle
          className="opticRotor"
          r="172"
          opacity=".72"
          strokeWidth="1.7"
          strokeDasharray="90 3 4 3 12 84 2 14 2 4 2 6"
        />
        <path d="M-200 0h46M200 0h-46M-193 -6v12M193 -6v12" strokeWidth="2" />
      </g>
      <path d="M86 74H354L305 326H135Z" fill="url(#visorBeam)" />
      <g transform="translate(220 326)">
        <ellipse rx="186" ry="38" fill="url(#visorLight)" />
        <ellipse rx="111" ry="18" stroke="currentColor" strokeWidth="2" fill="url(#visorLight)" />
        <ellipse
          rx="146"
          ry="25"
          stroke="currentColor"
          opacity=".85"
          strokeWidth="2"
          strokeDasharray="26 4 1 3 2 3"
          fill="none"
        />
        <ellipse rx="179" ry="32" fill="none" stroke="currentColor" opacity=".56" />
        <ellipse rx="216" ry="4" fill="url(#visorLight)" />
      </g>
    </svg>
  )
}
function dial(where: Flight) {
  const deg = (360 - (Math.round((where.heading * 180) / Math.PI) % 360)) % 360
  return (
    <div className="opticBearing" aria-hidden="true">
      {[-30, -15, 0, 15, 30].map((n) => (
        <span key={n}>{String((deg + n + 360) % 360).padStart(3, '0')}°</span>
      ))}
    </div>
  )
}

export function Visor(p: Props) {
  const { mode, where, agents, filter, query, selected } = p
  const scope = scopes[mode],
    rows = choices(p),
    count = rows.length
  const input = useRef<HTMLInputElement>(null)
  const last = useRef(0)
  const index = Math.max(
    0,
    rows.findIndex((a) => a.id === (p.cursor || (!query && mode === 'agents' ? selected?.id : undefined))),
  )
  const row = rows[index]
  const actor =
    row?.actor ||
    (mode === 'sessions' ? (row ? agents.find((a) => a.id === row.agent) : selected) : undefined)
  const canStart = actor && p.write && !isEngineer(actor.id)
  function focus() {
    input.current?.focus({ preventScroll: true })
  }
  function move(delta: number) {
    if (count) p.move(rows[(index + (delta % count) + count) % count].id)
    focus()
  }
  function activate(r: Item) {
    if (r.actor) p.pick(r.actor)
    if (r.session) p.resume(r.session)
    if (r.job) p.inspect(r.job)
  }
  function keys(e: KeyboardEvent) {
    if (
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      e.keyCode === 229 ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey
    )
      return
    if (e.altKey) {
      const target = modes.find((m) => 'Digit' + scopes[m].key === e.code || scopes[m].key === Number(e.key))
      if (target) target === mode ? focus() : p.open(target)
      else if (e.code === 'KeyR') p.refresh()
      else if (e.code === 'KeyI' && row?.actor) p.dossier(row.actor, false)
      else if (e.code === 'KeyJ' && actor) p.dossier(actor, true)
      else if (e.code === 'PageDown' && p.more && !p.pending && mode === 'sessions') p.next()
      else return
    } else if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key)) {
      const by = e.key.startsWith('Page') ? Math.min(7, Math.max(0, count - 1)) : 1
      move(e.key.endsWith('Up') ? -by : by)
    } else if (e.key === 'Enter' && e.target === input.current) {
      if (!e.repeat && row) activate(row)
    } else return
    e.preventDefault()
  }
  const wheelOrder = Array.from(
    { length: Math.min(count, 5) },
    (_, n) => n - Math.floor(Math.min(count - 1, 4) / 2),
  )
  const pinned = row?.session && p.pins.some((s) => s.id === row.session?.id)
  const Hero = row?.job ? CalendarClock : row?.session ? MessageSquare : Focus
  return (
    <Modal title={scope.title} variant="visor" onClose={p.close}>
      <div
        className={'optic ' + mode + (p.reduced ? ' reduced' : '')}
        style={{ '--optic': scope.color } as CSSProperties}
        onKeyDown={keys}
        onWheel={(e) => {
          if (e.ctrlKey || !e.deltaY || (e.target as Element).closest('.opticSummary')) return
          if (performance.now() - last.current > 110) {
            move(Math.sign(e.deltaY))
            last.current = performance.now()
          }
        }}
      >
        <div className="opticTop">
          <span>
            <Pause size={17} />
            <strong>{where.walking ? '驻足' : '悬停'}</strong>
            <small>ALT {Math.round(where.y + 36)} m</small>
            {where.district}
          </span>
          {dial(where)}
          <span>
            <Signal size={20} />
            {!p.online ? '离线' : p.write ? '网关在线' : '只读连接'}
            <button onClick={p.refresh} title="刷新 · Alt+R">
              <RefreshCw size={17} />
            </button>
            <button onClick={p.close} aria-label="收起目镜">
              <X size={16} />
              Esc
            </button>
          </span>
        </div>
        <div className="opticTitle">
          <scope.icon />
          <h2>{scope.title}</h2>
          <small>
            {pad(row ? index + 1 : 0)} / {pad(count)}
          </small>
        </div>
        <label className="opticSearch">
          <Search size={19} />
          <input
            ref={input}
            aria-label={scope.hint}
            placeholder={scope.hint}
            value={query}
            data-search=""
            autoComplete="off"
            role="combobox"
            aria-expanded="true"
            aria-controls="visor-list"
            aria-activedescendant={row ? 'optic-' + index : undefined}
            onChange={(e) => {
              p.search(e.target.value)
              p.move('')
            }}
          />
          {query && (
            <button
              aria-label="清空搜索"
              onClick={() => {
                p.search('')
                p.move('')
                focus()
              }}
            >
              <X size={18} />
            </button>
          )}
        </label>
        <div className="opticFilters">
          {scope.tabs.map((label, i) => (
            <button
              key={label}
              aria-pressed={i === filter}
              onClick={() => {
                p.narrow(i)
                p.move('')
                focus()
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="opticTrack" role="listbox" id="visor-list" aria-label={scope.title}>
          <div className="opticArc" aria-hidden="true" />
          {wheelOrder.map((offset) => {
            const n = (index + offset + count) % count
            const item = rows[n],
              id = agents.findIndex((a) => a.id === item.agent)
            const Token = item.job ? CalendarClock : MessageSquare
            return (
              <button
                key={item.id}
                id={'optic-' + n}
                role="option"
                aria-posinset={n + 1}
                aria-setsize={count}
                aria-selected={!offset}
                tabIndex={-1}
                title={item.name + ' · ' + item.detail}
                onClick={() => activate(item)}
                className="opticEntry"
                style={
                  {
                    '--y': 50 + offset * 20 + '%',
                    '--x': 46 - 3.85 * offset * offset + '%',
                    '--suit': suit(item.agent, Math.max(0, id)),
                  } as CSSProperties
                }
              >
                <span className="opticFace">
                  {item.actor ? <Portrait agents={agents} item={item} /> : <Token />}
                </span>
                <span className="opticName">
                  <strong>{item.name}</strong>
                  <span>
                    {item.actor ? (
                      selected?.id === item.agent ? (
                        <small>当前</small>
                      ) : null
                    ) : (
                      <small>
                        {agents[id]?.name || item.agent} ·{' '}
                        {time(
                          item.session?.updated || (mode === 'jobs' ? item.job?.next : item.job?.last),
                          true,
                        )}
                      </small>
                    )}
                    <Badge row={item} />
                  </span>
                </span>
              </button>
            )
          })}
          {!row && (
            <div className="opticEmpty">
              {p.loading ? '正在读取任务…' : query || filter ? '没有匹配的记录' : '暂无记录'}
            </div>
          )}
        </div>
        <div className="opticKeys">
          <button aria-label="上一条" disabled={!count} onClick={() => move(-1)}>
            <ChevronUp />
          </button>
          <button aria-label="下一条" disabled={!count} onClick={() => move(1)}>
            <ChevronDown />
          </button>
          方向键或滚轮选择
          {mode === 'sessions' && p.more && (
            <button disabled={p.pending} title="加载更多 · Alt+PgDn" onClick={p.next}>
              {p.pending ? '读取中…' : '加载更多'}
            </button>
          )}
        </div>
        {row && (
          <div className="opticProjection">
            <div className="opticPedestal">
              <Reticle />
              <div className="opticHero" key={row.id}>
                <Portrait item={row} agents={agents} />
                {mode !== 'agents' && <Hero className="opticToken" />}
              </div>
            </div>
            <div className="opticSummary">
              <h3 title={row.name}>{row.name}</h3>
              <Badge row={row} />
              <p>{row.detail}</p>
            </div>
            <button className="opticAccept" onClick={() => activate(row)}>
              {row.actor
                ? selected?.id === row.agent
                  ? '保持当前'
                  : '切换智能体'
                : row.session
                  ? '进入会话'
                  : '查看任务'}{' '}
              <kbd>Enter</kbd>
            </button>
            <div className="opticMore">
              {row.actor && (
                <button onClick={() => p.dossier(row.actor!, false)} title="档案 · Alt+I">
                  档案
                </button>
              )}
              {actor && (
                <button title="该智能体的会话 · Alt+J" onClick={() => p.dossier(actor, true)}>
                  会话
                </button>
              )}
              {row.session && (
                <button onClick={() => p.pin(row.session!)}>
                  <Pin size={14} />
                  {pinned ? '取消固定' : '固定'}
                </button>
              )}
            </div>
          </div>
        )}
        <div className="opticFoot">
          <span>
            <Navigation size={17} />
            {where.target
              ? '收起后继续' + (where.target === '巡航' ? '巡航' : '前往 ' + where.target)
              : where.trial
                ? '试飞暂停'
                : '收起后返回现场'}
          </span>
          <div>
            {modes.map((m) => {
              const ScopeIcon = scopes[m].icon
              return (
                <button
                  key={m}
                  aria-pressed={mode === m}
                  title={'Alt+' + scopes[m].key}
                  onClick={() => (m === mode ? focus() : p.open(m))}
                >
                  <ScopeIcon size={17} />
                  {scopes[m].title}
                  <kbd>Alt {scopes[m].key}</kbd>
                </button>
              )
            })}
          </div>
          {actor && (
            <button
              title={'与 ' + actor.name + ' 新建会话'}
              aria-keyshortcuts="Alt+N"
              disabled={!canStart}
              onClick={() => p.start(actor)}
            >
              <Plus size={16} />
              新对话<kbd>Alt N</kbd>
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
