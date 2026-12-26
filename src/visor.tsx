import { useSessionMenu } from './sessionActions'
import { useMemo, useRef, useEffect, useState, type CSSProperties, type KeyboardEvent } from 'react'
import {
  Activity,
  Box,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  ChevronRight,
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
import { type Agent, type Job, type Session, type Live, matches, time, failed, fmt } from './api'
import { type Flight, suit } from './atlas'
import { Modal } from './ui'
import { sessionStatus } from './progress'
import { schedule, runTime, latest, planLabel } from './timeline'
import { TimeList } from './timeList'
import './visor.css'
import './timeList.css'

export const scopes = {
  agents: {
    title: '智能体',
    command: '切换智能体',
    key: 2,
    icon: Focus,
    color: '#ffce7e',
    hint: '搜索名称或模型',
    tabs: ['全部', '运行中', '待命'],
  },
  feed: {
    title: '实时动态',
    command: '实时动态',
    key: 5,
    icon: Activity,
    color: '#5ff3ce',
    hint: '搜索动态或智能体',
    tabs: ['全部', '会话', '定时任务', '异常'],
  },
  jobs: {
    title: '调度台',
    command: '调度台 · 定时任务',
    key: 4,
    icon: CalendarClock,
    color: '#cba6ff',
    hint: '搜索任务、智能体或计划',
    tabs: ['全部', '已启用', '异常', '已暂停'],
  },
  sessions: {
    title: '会话台',
    command: '会话台 · 打开会话',
    key: 3,
    icon: MessageSquare,
    color: '#6ddcff',
    hint: '搜索会话或智能体',
    tabs: ['全部', '运行中', '异常', '未读'],
  },
}
export type Scope = keyof typeof scopes
export const isScope = (name: string | null): name is Scope => !!name && Object.hasOwn(scopes, name)
export const modes = (Object.keys(scopes) as Scope[]).sort((a, b) => scopes[a].key - scopes[b].key)
const pad = (n: number) => String(n).padStart(2, '0')
export type Item = {
  id: string
  name: string
  agent: string
  owner: string
  detail: string
  state: string
  at: number
  plan?: boolean
  session?: Session
  job?: Job
  actor?: Agent
}
type Position = { cursor: string; query: string; filter: number }
type Props = {
  mode: Scope
  where: Flight | null
  privateMode: boolean
  online: boolean
  write: boolean
  reduced: boolean
  agents: Agent[]
  busy: Set<string>
  selected?: Agent
  sessions: Session[]
  jobs: Job[]
  live: Record<string, Live>
  pins: Session[]
  accept: (s: Session, query: string, filter: number) => boolean
  initial: Position
  remember: (place: Position) => void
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
  inspect: (j: Job, row: string) => void
}

function choices(p: Props, now: number, query: string, filter: number): Item[] {
  const { privateMode: hide, mode } = p
  const rows: Item[] = []
  const agents = new Map(p.agents.map((a) => [a.id, a.name]))
  if (mode === 'agents') {
    for (const a of p.agents) {
      const working = p.busy.has(a.id)
      if (!matches(query, a.id, a.name, a.model) || (filter === 1 && !working) || (filter === 2 && working))
        continue
      rows.push({
        id: a.id,
        name: a.name,
        agent: a.id,
        owner: a.name,
        actor: a,
        at: 0,
        detail: a.model || '网关默认',
        state: working ? 'running' : 'idle',
      })
    }
    return rows
  }
  if (mode === 'sessions' || (mode === 'feed' && filter !== 2)) {
    for (const s of p.sessions) {
      const state = sessionStatus(s, p.live[s.id])
      const at = latest(s, p.live[s.id])
      const name = hide
        ? s.main
          ? '主会话'
          : '会话 · ' + s.id.slice(0, 6)
        : s.title || (s.main ? '主会话' : s.model || '对话')
      const owner = agents.get(s.agent) || s.agent
      if (
        mode === 'sessions'
          ? !p.accept(s, query, filter)
          : !at ||
            (filter === 3 && !failed(state)) ||
            !matches(query, owner, s.agent, name, s.model, s.main ? '主会话 main' : '', hide ? '' : s.group)
      )
        continue
      const detail = [s.model, s.tokens ? fmt(s.tokens) + ' tokens' : ''].filter(Boolean).join(' · ')
      rows.push({ id: 's:' + s.id, agent: s.agent, owner, name, at, state, session: s, detail })
    }
  }
  if (mode === 'jobs' || (mode === 'feed' && filter !== 1)) {
    const info = (job: Job) => ({
      agent: job.agent,
      owner: agents.get(job.agent) || job.agent,
      name: hide ? '定时任务 · ' + job.id.slice(0, 6) : job.name,
      detail: hide ? '' : planLabel(job.schedule || ''),
    })
    const jobs = p.jobs.filter((j) => {
      const { name, owner, detail } = info(j)
      return (
        matches(query, name, j.agent, owner, detail, hide ? '' : j.schedule) &&
        (mode === 'jobs'
          ? [true, j.enabled, failed(j.status), !j.enabled][filter]
          : filter !== 3 || failed(j.status))
      )
    })
    if (mode === 'jobs') return schedule(jobs, now).map((slot) => ({ ...slot, ...info(slot.job) }))
    for (const job of jobs) {
      const at = runTime(job)
      if (at || job.status === 'running')
        rows.push({ ...info(job), id: 'j:' + job.id, job, at, state: job.status })
    }
  }
  return rows.sort((a, b) => b.at - a.at)
}

// The atlas is generated from the same models as fleet.ts. Reuse an existing
// silhouette for very large rosters, without creating any WebGL contexts.
export function Portrait({ item, agents }: { item: Pick<Item, 'agent'>; agents: Agent[] }) {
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
      {row.state === 'running' ? '执行中' : '待命'}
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
  const { mode, where, agents, selected } = p
  // Keep navigation local. The parent only needs the position when opening a child.
  const [place, setPlace] = useState(p.initial)
  const { query, filter, cursor } = place
  function navigate(change: Partial<Position>) {
    const target = { ...place, cursor: '', ...change }
    setPlace(target)
    p.remember(target)
  }
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (mode === 'agents') return
    const handle = window.setInterval(() => setNow(Date.now()), 15000)
    return () => window.clearInterval(handle)
  }, [mode])
  const scope = scopes[mode],
    rows = useMemo(() => choices(p, now, query, filter), [p, now, query, filter]),
    count = rows.length
  const input = useRef<HTMLInputElement>(null)
  const last = useRef(0)
  const index = Math.max(
    0,
    rows.findIndex((a) => a.id === (cursor || (!query && mode === 'agents' ? selected?.id : undefined))),
  )
  const row = rows[index]
  const split = mode === 'jobs' ? rows.findIndex((r) => r.plan) : -1
  const empty = p.loading ? '正在读取任务…' : query || filter ? '没有匹配的记录' : '暂无记录'
  function selectLane(plan: boolean) {
    const target = plan ? split : 0
    if (target >= 0 && rows[target] && !!rows[target].plan === plan && plan !== !!row?.plan) {
      // Follow the same recurring job across to its other occurrence when possible.
      const related = rows.find((r) => r.job?.id === row.job?.id && !!r.plan === plan)
      navigate({ cursor: (related || rows[target]).id })
    }
    focus()
  }
  const actor =
    row?.actor ||
    (mode === 'sessions' ? (row ? agents.find((a) => a.id === row.agent) : selected) : undefined)
  const canStart = actor && p.write && !isEngineer(actor.id)
  function focus() {
    input.current?.focus({ preventScroll: true })
  }
  function move(delta: number) {
    if (count) {
      const next =
        mode === 'agents'
          ? (index + (delta % count) + count) % count
          : Math.max(
              row.plan ? split : 0,
              Math.min(!row.plan && split > 0 ? split - 1 : count - 1, index + delta),
            )
      navigate({ cursor: rows[next].id })
    }
    focus()
  }
  function activate(r: Item) {
    if (r.actor) p.pick(r.actor)
    if (r.session) p.resume(r.session)
    if (r.job) p.inspect(r.job, r.id)
  }
  const menu = useSessionMenu()
  function keys(e: KeyboardEvent) {
    if (!p.privateMode && menu.key(row?.session, e.nativeEvent, document.getElementById('optic-' + index)))
      return
    if (
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      e.keyCode === 229 ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey
    )
      return
    if (
      mode === 'jobs' &&
      (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
      (e.altKey || !query || e.target !== input.current)
    ) {
      selectLane(e.key === 'ArrowRight')
    } else if (e.altKey) {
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
  return (
    <Modal title={scope.title} variant="visor" onClose={p.close}>
      <div
        className={'optic ' + mode + (mode === 'agents' ? '' : ' timeline') + (p.reduced ? ' reduced' : '')}
        style={{ '--optic': scope.color } as CSSProperties}
        onKeyDown={keys}
        onWheel={(e) => {
          if (mode !== 'agents' || e.ctrlKey || !e.deltaY || (e.target as Element).closest('.opticSummary'))
            return
          if (performance.now() - last.current > 110) {
            move(Math.sign(e.deltaY))
            last.current = performance.now()
          }
        }}
      >
        <div className="opticTop">
          <span>
            {where ? (
              <>
                <Pause size={17} />
                <strong>{where.walking ? '驻足' : '悬停'}</strong>
                <small>ALT {Math.round(where.y + 36)} m</small>
                {where.district}
              </>
            ) : (
              <>
                <Box size={17} />
                <strong>指挥甲板</strong>
              </>
            )}
          </span>
          {mode === 'agents' ? (
            where && dial(where)
          ) : (
            <div className="timeNow">
              {time(now, true).replace(' ', '  ·  ')} <span>本地时间</span>
            </div>
          )}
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
            {mode === 'jobs'
              ? new Set(rows.map((r) => r.job?.id)).size + ' 项任务'
              : pad(row ? index + 1 : 0) + ' / ' + pad(count)}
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
              navigate({ query: e.target.value })
            }}
          />
          {query && (
            <button
              aria-label="清空搜索"
              onClick={() => {
                navigate({ query: '' })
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
                navigate({ filter: i })
                focus()
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {mode === 'agents' ? (
          <>
            <div className="opticTrack" role="listbox" id="visor-list" aria-label={scope.title}>
              <div className="opticArc" aria-hidden="true" />
              {wheelOrder.map((offset) => {
                const n = (index + offset + count) % count
                const item = rows[n],
                  id = agents.findIndex((a) => a.id === item.agent)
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
                      <Portrait agents={agents} item={item} />
                    </span>
                    <span className="opticName">
                      <strong>{item.name}</strong>
                      <span>
                        {selected?.id === item.agent && <small>当前</small>}
                        <Badge row={item} />
                      </span>
                    </span>
                  </button>
                )
              })}
              {!row && <div className="opticEmpty">{empty}</div>}
            </div>
            <div className="opticKeys">
              <button aria-label="上一条" disabled={!count} onClick={() => move(-1)}>
                <ChevronUp />
              </button>
              <button aria-label="下一条" disabled={!count} onClick={() => move(1)}>
                <ChevronDown />
              </button>
              方向键或滚轮选择
            </div>
            {row?.actor && (
              <div className="opticProjection">
                <div className="opticPedestal">
                  <Reticle />
                  <div className="opticHero" key={row.id}>
                    <Portrait item={row} agents={agents} />
                  </div>
                </div>
                <div className="opticSummary">
                  <h3 title={row.name}>{row.name}</h3>
                  <Badge row={row} />
                  <p>{row.detail}</p>
                </div>
                <button className="opticAccept" onClick={() => activate(row)}>
                  {selected?.id === row.agent ? '保持当前' : '切换智能体'} <kbd>Enter</kbd>
                </button>
                <div className="opticMore">
                  <button onClick={() => p.dossier(row.actor!, false)} title="档案 · Alt+I">
                    档案
                  </button>
                  <button onClick={() => p.dossier(row.actor!, true)} title="该智能体的会话 · Alt+J">
                    会话
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <TimeList
              mode={mode}
              rows={rows}
              now={now}
              index={index}
              privateMode={p.privateMode}
              empty={empty}
              split={split}
              choose={selectLane}
              activate={activate}
              pins={p.pins}
            />
            <div className="timeActions">
              <span className="timeHints">
                <kbd>↑</kbd>
                <kbd>↓</kbd> 选择
                {mode === 'jobs' && (
                  <>
                    <kbd>{query ? 'Alt ←' : '←'}</kbd>
                    <kbd>{query ? 'Alt →' : '→'}</kbd> 切换时间线
                  </>
                )}
                <kbd>Enter</kbd> {mode === 'jobs' ? '查看任务' : '打开'}
              </span>
              {mode === 'sessions' && p.more && (
                <button disabled={p.pending} title="加载更多 · Alt+PgDn" onClick={p.next}>
                  {p.pending ? '读取中…' : '加载更多'} <kbd>Alt PgDn</kbd>
                </button>
              )}
              <span className="timeSelection">
                {actor && (
                  <button
                    className="timeProfile"
                    onClick={() => p.dossier(actor, true)}
                    title={actor.name + ' 的会话 · Alt+J'}
                  >
                    {actor.name} 的会话
                  </button>
                )}
                {row?.session && (
                  <button onClick={() => p.pin(row.session!)} title="固定到甲板">
                    <Pin size={15} />
                    {pinned ? '取消固定' : '固定'}
                  </button>
                )}
                {row && (
                  <button className="timeOpen" onClick={() => activate(row)}>
                    {row.job ? '查看任务' : '进入会话'}
                    <ChevronRight size={16} />
                  </button>
                )}
              </span>
            </div>
          </>
        )}
        <div className="opticFoot">
          <span>
            <Navigation size={17} />
            {!where
              ? '收起后返回甲板'
              : where.target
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
