import { AgentPicker } from './agentPicker'
import { useAgentGroups } from './agentGroups'
import { SessionTasks } from './sessionRail'
import { Portrait } from './visor'
import { Folder, Archive, Inbox, ChevronDown } from 'lucide-react'
import { isEngineer as standby } from '../server/codex.mjs'
import { MemoryMap } from './memoryMap'
import { responseTiming } from './api'
import { useSessionMenu } from './sessionActions'
import { lists } from './cache'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  localTitles,
  sessionForest,
  pageKey,
  pageScope,
  type PageRequest,
  type SessionPage as Records,
} from './sessionSearch'
import {
  AudioLines,
  Ellipsis,
  Network as TreeIcon,
  Camera,
  Cloud,
  Compass,
  Database,
  FileChartColumn,
  Globe,
  House,
  KeyRound,
  Languages,
  Mail,
  Microscope,
  Monitor,
  Palette,
  Radar,
  Satellite,
  Terminal,
  Timer,
  GitBranch,
  Radio,
  ChevronLeft,
  ChevronRight,
  Dna,
  BookOpen,
  Fingerprint,
  HeartPulse,
  Orbit,
  Bot,
  FileText,
  Network,
  Boxes,
  RadioTower,
  Send,
  ScanFace,
  RefreshCw,
  Clock3,
  MessageCircle,
  Cpu,
  Plus,
  PackageOpen,
  ArrowUpRight,
  BadgeCheck,
  ArrowRight,
  ShieldCheck,
  Activity,
  Sparkles,
  Workflow,
  X,
  Search,
  LoaderCircle,
  Pin,
  PinOff,
  CircleAlert,
} from 'lucide-react'
import {
  api,
  failed,
  fmt,
  status,
  time,
  matches,
  requestId,
  type Agent,
  type Session,
  type Job,
  type Live,
} from './api'
import { suit } from './atlas'
import { sessionStatus } from './progress'
import { FilePreview } from './content'
import { depth } from './chooser'
import { Modal, Empty, Avatar } from './ui'
import { CapabilityTip, McpStatus, entryKey, kindName, type Capability, type Gear } from './catalog'
import './vault.css'

export type Page = 'bio' | 'sessions' | 'runs' | 'skills' | 'mcp' | 'relay'
const pages = [
  ['bio', '档案', ScanFace],
  ['sessions', '会话', MessageCircle],
  ['runs', '执行', Activity],
  ['skills', '技能', Sparkles],
  ['mcp', 'MCP', Network],
  ['relay', '转达', RadioTower],
] as const
const guideInfo: Record<string, [string, typeof Dna, string]> = {
  'AGENTS.md': ['行动准则', Workflow, '#69ddff'],
  'SOUL.md': ['性格与边界', Dna, '#c29aff'],
  'USER.md': ['用户偏好', Fingerprint, '#ffb979'],
  'MEMORY.md': ['长期记忆', Orbit, '#72f5c1'],
  'IDENTITY.md': ['身份设定', Bot, '#ff8b9b'],
  'HEARTBEAT.md': ['自主巡检', HeartPulse, '#ff9b9d'],
  'TOOLS.md': ['工具手册', Boxes, '#adebff'],
  'BOOTSTRAP.md': ['初始引导', BookOpen, '#8faeff'],
}
type SourceFile = { name: string; size?: number; missing?: boolean }

type Props = {
  tracking: React.ComponentProps<typeof SessionTasks>
  agent: Agent
  agents: Agent[]
  tab: Page
  initialList?: ListPosition
  target?: string
  pair: (id: string) => void
  jobs: Job[]
  snapshot: Session[]
  live: Record<string, Live>
  leader?: Agent
  privateMode: boolean
  close: () => void
  open: (a: Agent, page: Page) => void
  select: (a: Agent) => void
  start: (agent: Agent) => void
  outbox: (ref?: string) => void
  orders: import('./orders').Order[]
  resume: (s: Session) => void
  inspect: (job: Job) => void
  greet: () => void
  write: boolean
  pins: Session[]
  pin: (s: Session) => void
  sent: (s: Session, run: string) => void
}
const label = (s: Session, privateMode: boolean) => (privateMode ? '会话 ' + s.id.slice(0, 6) : s.title)
const running = (s: Session, live: Record<string, Live>) => sessionStatus(s, live[s.id]) === 'running'
const symbols: [RegExp, typeof Dna, string][] = [
  [/search|discover|lookup|查找|搜索|核对/i, Search, '#6be8ff'],
  [/data|sql|table|数据|建模|库/i, Database, '#69ecd1'],
  [/map|navigate|geo|航|定位/i, Compass, '#8fd4ff'],
  [/speech|audio|sound|music|voice|语音|音频/i, AudioLines, '#b69aff'],
  [/screenshot|camera|capture|图像|截图/i, Camera, '#ffb275'],
  [/design|image|draw|paint|绘图|排版/i, Palette, '#f9a0d4'],
  [/http|browser|web|chrome|url|浏览/i, Globe, '#82b2ff'],
  [/file|doc|read|report|log|文章|报告|笔记|日志|文件|文档/i, FileChartColumn, '#ffbc78'],
  [/sched|time|日程|计划|提醒|定时/i, Timer, '#f8cb7c'],
  [/git|repo|版本/i, GitBranch, '#91e3ae'],
  [/lang|translat|翻译/i, Languages, '#a4a8ff'],
  [/send|mail|chat|notify|通知|转达/i, Mail, '#ff93b9'],
  [/device|screen|设备|电脑/i, Monitor, '#a3ebc6'],
  [/sensor|observe|观测|监控/i, Radar, '#79efff'],
  [/test|inspect|审阅|测试/i, Microscope, '#f8b077'],
  [/shell|code|exec|terminal|代码/i, Terminal, '#84eda0'],
  [/flight|卫星|飞行|轨道/i, Satellite, '#cbadff'],
  [/home|工作区/i, House, '#8eeaca'],
  [/key|secret/i, KeyRound, '#ffc794'],
  [/cloud|云/i, Cloud, '#87d5ff'],
]
function motif(t: Capability) {
  const mark = symbols.find(([re]) => re.test(t.id + ' ' + t.name))
  return {
    Icon:
      mark?.[1] ||
      (t.source === 'mcp' ? Network : t.source === 'core' ? Cpu : t.source === 'plugin' ? Boxes : Sparkles),
    color: mark?.[2],
  }
}
const freshness: Record<string, number> = {
  agentpage: 10000,
  dossier: 60000,
  skills: 60000,
  skillfile: 30000,
  arsenal: 25000,
}
function cacheKey(action: string, params: object) {
  if (action === 'agentpage') return pageKey(params as PageRequest)
  if (action === 'arsenal' && 'id' in params) return 'arsenal:' + params.id + ':' + JSON.stringify(params)
  return action + ':' + JSON.stringify(params)
}
function cachedRead<T>(action: string, params: object, force = false) {
  const key = cacheKey(action, params)
  if (force) {
    lists.stale(key)
    if (action === 'skills') lists.drop('skillfile:')
  }
  return lists.read(
    key,
    () => api<T>(action, { ...params, ...(force && action === 'skills' ? { fresh: true } : {}) }),
    freshness[action],
    '',
    (v) => {
      if (action !== 'arsenal') return true
      const gear = v as Gear
      // Allow usable partial inventories, but keep probing offline or pending discovery.
      return (
        gear.tools.some((t) => t.source === 'mcp') &&
        !gear.signals?.some((x) => x === 'listing' || x === 'offline')
      )
    },
  )
}
const defaultList = (agent: string) => ({ agent, filter: '', search: '', offset: 0 })
const inventoryParams = (agent: string, src: Session) => ({ agent, id: src.id, generation: src.generation })
function defaultSource(agent: string, rows: Session[]) {
  const sources = rows.filter((s) => s.agent === agent && !s.background && !s.readOnly)
  return sources.find((s) => s.main) || sources[0]
}
export function warmAgent(agent: string, snapshot: Session[]) {
  void cachedRead('dossier', { agent }).catch(() => {})
  void cachedRead('skills', { agent }).catch(() => {})
  const hint = defaultSource(agent, snapshot)
  if (hint?.generation) void cachedRead('arsenal', inventoryParams(agent, hint)).catch(() => {})
  let cancelled = false
  void cachedRead<Records>('agentpage', defaultList(agent))
    .then(({ sessions }) => {
      if (cancelled || document.hidden) return
      const candidates = sessions.filter((r) => !r.background && !r.readOnly)
      const source = candidates.find((r) => r.main) || candidates[0] || sessions[0]
      if (source && !(hint?.generation && hint.id === source.id && hint.generation === source.generation))
        return cachedRead('arsenal', inventoryParams(agent, source))
    })
    .catch(() => {})
  return () => {
    cancelled = true
  }
}
const denied = (error: string) =>
  /入口已过期|没有提供该智能体|未授权|权限|无权|拒绝|forbidden|unauthorized|access denied/i.test(error)
function useData<T>(
  action: string,
  params: object | null,
  revision: number,
  period = 0,
  delay = 0,
  liveOnly = false,
) {
  const request = params ? JSON.stringify(params) : ''
  const key = params ? cacheKey(action, params) : ''
  const ttl = liveOnly || period ? 0 : freshness[action]
  const viewKey = key + (liveOnly ? ':live' : '')
  const lastRevision = useRef(revision)
  type View = { key: string; data?: T; error?: string; syncing?: boolean; hit?: boolean; waitMs?: number }
  const [result, set] = useState<View>({ key: '' })
  const cached = key && ttl ? lists.peek<T>(key)?.value : undefined
  useEffect(() => {
    const force = lastRevision.current !== revision
    lastRevision.current = revision
    if (!key) {
      set({ key: '' })
      return
    }
    let current = true,
      timeout: number
    const queued = performance.now()
    const load = async () => {
      const waitMs = delay && !cached && !force ? Math.round(performance.now() - queued) : 0
      const hit = Boolean(ttl && !force && lists.get(key, ttl))
      if (!hit && (cached || (force && action === 'agentpage' && delay))) {
        set({ key: viewKey, data: cached, syncing: true })
      }
      try {
        const data = ttl
          ? await cachedRead<T>(action, JSON.parse(request), force)
          : await api<T>(action, JSON.parse(request))
        if (current) set({ key: viewKey, data, hit, waitMs })
      } catch (e) {
        if (current) {
          const error = (e as Error).message
          const retain = action === 'agentpage' && delay > 0 && !denied(error)
          set({ key: viewKey, error, data: retain ? cached : undefined })
        }
      }
      if (current && period) timeout = window.setTimeout(load, period)
    }
    if (!cached && delay && !force) timeout = window.setTimeout(load, delay)
    else void load()
    return () => {
      current = false
      clearTimeout(timeout)
    }
  }, [action, request, revision, period, delay, liveOnly])
  if (!key) return { key: '' } as View
  return result.key === viewKey ? result : { key: viewKey, data: cached, hit: !!cached }
}
function Wait({ error }: { error?: string }) {
  return <Empty loading={!error}>{error || '正在读取网关数据…'}</Empty>
}
function Relay({
  agent,
  agents,
  target,
  pair,
  records,
  source,
  gear,
  choose,
  write,
  privateMode,
  sent,
  text,
  edit,
}: Pick<Props, 'agent' | 'agents' | 'target' | 'pair' | 'write' | 'privateMode' | 'sent'> & {
  text: string
  edit: (text: string) => void
  records: Session[]
  source?: Session
  gear: { data?: Gear; error?: string }
  choose: (s: string) => void
}) {
  const [to, pick] = useState(
    agents.some((a) => a.id === target && a.id !== agent.id)
      ? target!
      : agents.find((a) => a.id !== agent.id)?.id || '',
  )
  const editor = useRef<HTMLTextAreaElement>(null)
  const [review, confirm] = useState(false),
    [busy, lock] = useState(false),
    [error, warn] = useState('')
  const req = useRef('')
  const other = agents.find((a) => a.id === to)
  const can =
    write &&
    gear.data?.relay &&
    source &&
    !source.background &&
    !source.readOnly &&
    source.status !== 'running' &&
    other &&
    other.id !== agent.id
  async function send() {
    if (!can || !source || !review || busy || !text.trim()) return
    lock(true)
    warn('')
    req.current ||= requestId()
    try {
      const r = await api('relay', {
        id: source.id,
        agent: agent.id,
        target: to,
        text,
        requestId: req.current,
        confirm: true,
      })
      edit('')
      sent(source, r.run)
    } catch (e) {
      warn((e as Error).message + ' · 如已提交，请先核对来源会话。')
      lock(false)
    }
  }
  return (
    <div
      className="relayForm scroll"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229 || e.altKey || busy) return
        if (e.key === 'Escape' && review) {
          e.preventDefault()
          confirm(false)
          req.current = ''
          editor.current?.focus()
        } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault()
          if (!e.repeat && !review && can && text.trim()) confirm(true)
        }
      }}
    >
      <div className="relayPath">
        {[agent, other].map(
          (a, i) =>
            a && (
              <div key={a.id}>
                <Avatar agent={a} index={agents.indexOf(a)} />
                <b className="crop">{a.name}</b>
                <small>{i ? '目标智能体' : '发起智能体'}</small>
              </div>
            ),
        )}
        <span>
          <RadioTower />
          <i />
          <ArrowRight />
        </span>
      </div>
      <label>
        由 {agent.name} 的会话发起
        <select disabled={busy || review} value={source?.id || ''} onChange={(e) => choose(e.target.value)}>
          {records.map((s) => (
            <option key={s.id} value={s.id}>
              {s.main ? '主会话 · ' : ''}
              {label(s, privateMode)}
            </option>
          ))}
        </select>
      </label>
      <label>
        转达给
        <select
          disabled={busy || review}
          value={to}
          onChange={(e) => {
            pick(e.target.value)
            pair(e.target.value)
          }}
        >
          {agents
            .filter((a) => a.id !== agent.id)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {a.id}
              </option>
            ))}
        </select>
      </label>
      <label>
        指令原文
        <textarea
          ref={editor}
          autoFocus
          value={text}
          readOnly={review}
          maxLength={4000}
          placeholder="请写下要交给对方的指令…"
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <p className={can ? 'relayReady' : 'warn'}>
        <ShieldCheck size={17} />
        {!write
          ? '当前为只读连接'
          : !source
            ? '需要一个可写的前台会话'
            : gear.error ||
              (!gear.data
                ? '正在核对来源工具权限'
                : source.status === 'running'
                  ? '来源会话正在执行'
                  : can
                    ? '已核对 sessions_send 工具，目标访问由网关运行时判断。'
                    : '此会话未提供可用的转达工具。')}
      </p>
      {review && (
        <div className="checkOrder">
          <BadgeCheck size={18} />
          <span>
            确认转达给{' '}
            <b>
              {other?.name} · @{other?.id}
            </b>
          </span>
        </div>
      )}
      <p>确认后会给 {agent.name} 发送一条内部委托，可能消耗双方额度。请在来源会话核对工具结果与对方回复。</p>
      {error && <p className="warn">{error}</p>}
      <div className="vaultActions">
        {review ? (
          <>
            <button
              disabled={busy}
              onClick={() => {
                confirm(false)
                req.current = ''
                editor.current?.focus()
              }}
            >
              返回编辑
            </button>
            <button
              autoFocus
              className="hot"
              disabled={!can || busy}
              onClick={send}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.repeat || e.ctrlKey || e.metaKey)) e.preventDefault()
              }}
            >
              {busy ? <LoaderCircle className="spin" /> : <Send />}确认交给 {agent.name}
            </button>
          </>
        ) : (
          <button className="hot" disabled={!can || !text.trim()} onClick={() => confirm(true)}>
            核对指令 <kbd>Ctrl ↵</kbd>
            <ArrowRight />
          </button>
        )}
      </div>
    </div>
  )
}
type ListPosition = { query: string; filter: string; offset: number; top: number; id: string }
const recent = new Map<string, ListPosition>()
export function lastList(id: string) {
  return recent.get(id)
}
export function Vault(p: Props) {
  const { agent, agents, tab, jobs, live, privateMode } = p
  const i = agents.indexOf(agent),
    id = agent.id
  const saved = tab === 'sessions' ? (p.initialList ?? recent.get(id)) : undefined
  const listPane = useRef<HTMLDivElement>(null)
  const restore = useRef(saved)
  const [roster, showRoster] = useState(false)
  const actorButton = useRef<HTMLButtonElement>(null)
  const [stars, showStars] = useState(false)
  const [rev, refresh] = useState(0),
    [file, read] = useState(''),
    [query, search] = useState(saved?.query || ''),
    [filter, subset] = useState(saved?.filter || ''),
    [offset, go] = useState(saved?.offset || 0)
  const [limit, extend] = useState(54),
    [provider, restrict] = useState('')
  const [selected, focus] = useState(''),
    [sourceId, useSession] = useState('')
  const [relaySource, chooseRelay] = useState(''),
    [draft, editDraft] = useState('')
  const sourceBox = useRef<HTMLSelectElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const [manual, openManual] = useState<Capability>()
  const [peek, place] = useState<{ ref: string; cell: HTMLButtonElement; keyboard: boolean }>()
  function hoverSkill(t: Capability, cell: HTMLButtonElement, keyboard = false) {
    if (manual || !cell.isConnected) return
    focus(entryKey(t))
    place({ ref: entryKey(t), cell, keyboard })
  }
  const returnCell = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (manual || !returnCell.current) return
    const cell = returnCell.current
    returnCell.current = null
    if (cell.isConnected) cell.focus({ preventScroll: true })
    else input.current?.focus()
  }, [manual])
  const input = useRef<HTMLInputElement>(null)
  const [cursor, setCursor] = useState('')
  const [selectionVersion, selectVersion] = useState<string>()
  const lookup = tab === 'sessions'
  const term = lookup ? query.trim() : ''
  const [tree, setTree] = useState<boolean>()
  const gearPage = tab === 'skills' || tab === 'mcp'
  const list = useData<Records>(
    'agentpage',
    {
      agent: id,
      filter: lookup ? filter : tab === 'runs' ? 'active' : '',
      search: term,
      offset: lookup || tab === 'runs' ? offset : 0,
    },
    rev,
    tab === 'runs' ? 8000 : 0,
    term ? 230 : 0,
    tab === 'relay',
  )
  const archived = filter === 'archived' || filter.startsWith('archived:')
  const groupOwner = lookup && !privateMode ? id : undefined
  const currentGroups = useAgentGroups(groupOwner, rev)
  const archiveGroups = useAgentGroups(archived ? groupOwner : undefined, rev, true)
  const catalog = archived ? archiveGroups : currentGroups
  const scope = pageScope({ agent: id, filter })
  const visible = useRef<{ scope: string; rows: Session[] } | null>(null)
  useLayoutEffect(() => {
    if (list.error && denied(list.error)) {
      lists.drop('agentpage:')
      visible.current = null
      return
    }
    if (!lookup || privateMode || visible.current?.scope !== scope) visible.current = null
    if (lookup && !privateMode && list.data) visible.current = { scope, rows: list.data.sessions }
  }, [scope, lookup, privateMode, list.data, list.error])
  const local = useMemo(() => {
    if (!term || privateMode || offset || (list.error && denied(list.error))) return []
    return localTitles(
      lists,
      { agent: id, filter },
      term,
      visible.current?.scope === scope ? visible.current.rows : [],
    )
  }, [term, privateMode, offset, list.data, list.error, id, filter, scope])
  // Derived titles (notably 主会话) and localized labels may not exist in gateway search.
  // Never combine a successful response with a different group, agent or page.
  const [unfold, setUnfold] = useState(false)
  const [joined, mergePages] = useState<{ base: Records; rows: Session[]; error?: string; more: boolean }>()
  useEffect(() => {
    setUnfold(false)
    mergePages(undefined)
  }, [term, scope, offset, tab, privateMode, rev])
  const base = list.data
  const unfoldHere = unfold && !!base && !offset && lookup && !term && !privateMode && !list.error
  useEffect(() => {
    if (!base || !unfoldHere) return
    let disposed = false
    async function join(page: Records) {
      const combined = new Map(page.sessions.map((s) => [s.id, s]))
      let next = page.next,
        previous = 0
      mergePages({ base: page, rows: page.sessions, more: true })
      try {
        for (let i = 0; i < 9 && !disposed && next != null && next > previous; i++) {
          previous = next
          const extra = await cachedRead<Records>('agentpage', {
            agent: id,
            filter,
            search: '',
            offset: next,
          })
          if (disposed) return
          for (const row of extra.sessions)
            if (row.agent === id && !combined.has(row.id)) combined.set(row.id, row)
          next = extra.next
        }
        if (!disposed)
          mergePages({
            base: page,
            rows: Array.from(combined.values()),
            more: false,
            error: next != null ? '仅合并前 10 页，可按分组缩小范围' : undefined,
          })
      } catch {
        if (!disposed)
          mergePages({ base: page, rows: page.sessions, more: false, error: '跨页读取失败，已保留第一页' })
      }
    }
    void join(base)
    return () => {
      disposed = true
    }
  }, [unfoldHere, base, id, filter])
  const stitched = unfoldHere && joined?.base === base ? joined : undefined
  const rows = useMemo(() => {
    if (stitched) return stitched.rows
    if (!list.data) return local
    if (!term) return list.data.sessions
    const combined = new Map(list.data.sessions.map((s) => [s.id, s]))
    for (const row of local) if (!combined.has(row.id)) combined.set(row.id, row)
    return Array.from(combined.values())
  }, [local, list.data, term, stitched])
  const provisional = !list.data && local.length > 0
  const supplemental = list.data && term ? rows.length - new Set(list.data.sessions.map((s) => s.id)).size : 0
  const prefix = archived ? 'archived:' : 'group:'
  const names = privateMode
    ? []
    : [
        ...new Set([
          ...catalog.names,
          ...rows.flatMap((s) => (s.agent === id && !!s.archived === archived && s.group ? [s.group] : [])),
        ]),
      ]
  const currentNames = new Set(currentGroups.names)
  const groupMark = (name: string) =>
    currentNames.has(name)
      ? '另有未归档'
      : currentGroups.loading || currentGroups.failed
        ? '已归档'
        : '仅归档'
  const groupOptions = privateMode ? [] : [[prefix, '未分组'], ...names.map((n) => [prefix + n, n])]
  const showTree = !privateMode && (tree ?? true)
  const menu = useSessionMenu({
    groups: archived ? currentGroups.names : names,
    changed(action, name) {
      visible.current = null
      if (action === 'group') {
        setTree(true)
        go(0)
        search('')
        subset('group:' + name)
      }
      if (
        (action === 'archive' || action === 'delete') &&
        filter.startsWith(prefix) &&
        !term &&
        list.data?.total === 1
      ) {
        subset(archived ? 'archived' : '')
        go(0)
      }
      refresh((n) => n + 1)
    },
  })
  const incomplete = !!(term && list.error && rows.length)
  const lostSelection = !!(
    lookup &&
    cursor &&
    !rows.some((s) => 'record-' + s.id === cursor && s.generation === selectionVersion)
  )
  useLayoutEffect(() => {
    if (lookup && listPane.current) listPane.current.scrollTop = 0
  }, [lookup, query, filter, offset])
  useLayoutEffect(() => {
    if (!lookup || !cursor || lostSelection || document.activeElement !== input.current) return
    document.getElementById(cursor)?.scrollIntoView({ block: 'nearest' })
  }, [lookup, rows, cursor, lostSelection])

  // A cache hit can render the rows on the first frame. Restore the selected row after initial focus.
  useEffect(() => {
    if (gearPage || lookup) input.current?.focus()
    else if (tab !== 'relay')
      tabs.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true })
  }, [tab])
  useEffect(() => {
    if (!lookup || (!list.data && !provisional)) return
    if (!rows.length && offset > 0) {
      go(Math.max(0, offset - 100))
      return
    }
    const state = restore.current
    const el = listPane.current
    if (!state || !el) return
    if (provisional && state.id && !rows.some((s) => s.id === state.id)) return
    restore.current = undefined
    if (state.query === query && state.filter === filter && state.offset === offset) {
      el.scrollTop = state.top
      const item = el.querySelector<HTMLButtonElement>('[data-record="' + state.id + '"]')
      item?.focus({ preventScroll: true })
      item?.scrollIntoView({ block: 'nearest' })
    }
  }, [list.data, lookup, provisional])
  function rememberList(record?: string) {
    if (!lookup) return
    const focused = listPane.current?.querySelector<HTMLElement>('[data-record]:focus')
    recent.set(id, {
      query,
      filter,
      offset,
      top: listPane.current?.scrollTop || 0,
      id: record || focused?.dataset.record || cursor?.replace(/^record-/, '') || '',
    })
  }
  function newChat() {
    if (!p.write) return
    rememberList()
    p.start(agent)
  }
  function openOrders() {
    rememberList()
    p.outbox()
  }
  function resume(row: Session) {
    rememberList(row.id)
    p.resume(row)
  }
  const active = rows.filter((s) => running(s, live))
  const tasks = jobs.filter((j) => j.agent === id)
  const guides = useData<{ files: SourceFile[] }>('dossier', tab === 'bio' ? { agent: id } : null, rev)
  const sources = rows.filter((s) => !s.background && !s.readOnly)
  const src =
    sources.find((s) => s.id === (tab === 'relay' ? relaySource : sourceId)) ||
    sources.find((s) => s.main) ||
    sources[0] ||
    (tab !== 'relay' ? rows[0] : undefined)
  // Start the likely inventory in parallel. Never show it until the agent page
  // confirms this source and generation, and never speculate for relay.
  const hint =
    gearPage && !privateMode && !list.data && !list.error && !sourceId
      ? defaultSource(id, p.snapshot)
      : undefined
  const source = src || (hint?.generation ? hint : undefined)
  const inventoryRead = useData<Gear>(
    'arsenal',
    source && (gearPage || tab === 'relay') ? inventoryParams(id, source) : null,
    rev,
    0,
    0,
    tab === 'relay',
  )
  const gear = src ? inventoryRead : { ...inventoryRead, data: undefined, error: undefined }
  const skills = useData<{ skills: Capability[] }>('skills', tab === 'skills' ? { agent: id } : null, rev)
  useEffect(() => {
    if (privateMode || tab !== 'bio') return
    const t = window.setTimeout(() => {
      if (document.hidden) return
      void cachedRead('skills', { agent: id }).catch(() => {})
      if (src) void cachedRead('arsenal', inventoryParams(id, src)).catch(() => {})
    }, 110)
    return () => clearTimeout(t)
  }, [id, tab, privateMode, src?.id, src?.generation])
  const inspect = tab === 'bio' ? guides : tab === 'skills' ? skills : tab === 'mcp' ? gear : list
  const timing = inspect.data && responseTiming.get(inspect.data)
  const totalMs = timing && timing.total + (inspect.waitMs || 0)
  function speedLabel() {
    if (incomplete) return '仅本地'
    if (provisional)
      return (
        <span>
          <span className="searchOrigin">本地 · </span>补全中
        </span>
      )
    if (inspect.error) return '失败'
    if (inspect.syncing) return '更新中'
    if (inspect.hit) return '缓存'
    return totalMs == null ? '读取中' : totalMs + ' ms'
  }
  const [metrics, showMetrics] = useState(false)
  const all = useMemo(
    () =>
      tab === 'skills'
        ? [...(skills.data?.skills || []), ...(gear.data?.tools || []).filter((t) => t.source !== 'mcp')]
        : gear.data?.tools.filter((t) => t.source === 'mcp') || [],
    [tab, skills.data, gear.data],
  )
  const providers = Array.from(
    new Set(all.filter((t) => t.source === 'mcp' && t.provider).map((t) => t.provider)),
  )
  const validProvider = providers.includes(provider) ? provider : ''
  const inventory = useMemo(
    () =>
      all
        .filter(
          (t) =>
            (!validProvider || validProvider === t.provider) &&
            matches(query, t.id, t.provider, t.name, t.description) &&
            (!filter ||
              (filter === 'ready' ? t.enabled : filter === 'off' ? !t.enabled : t.source === filter)),
        )
        .sort((a, b) => Number(b.enabled) - Number(a.enabled)),
    [all, validProvider, query, filter],
  )
  const entry = inventory.find((t) => entryKey(t) === selected) || inventory[0]
  const snippet = useData<{ excerpt: string }>(
    'skillfile',
    tab === 'skills' && peek && !manual && entry?.manual && peek.ref === entry.manual
      ? { agent: id, ref: entry.manual, excerpt: true }
      : null,
    rev,
    0,
    300,
  )
  const excerpt = snippet.data?.excerpt?.replace(/^#{1,6}\s+/gm, '').replace(/\n\s*\n/g, '\n')
  function clearFilters(focusBox = true) {
    restrict('')
    search('')
    subset('')
    extend(54)
    focus('')
    if (focusBox) input.current?.focus({ preventScroll: true })
  }
  function changeSource(id: string) {
    clearFilters(document.activeElement !== sourceBox.current)
    useSession(id)
  }
  const loadingGear = (!list.error && !list.data) || !!(src && !gear.data && !gear.error)
  const waiting = loadingGear || (tab === 'skills' && !skills.data && !skills.error)
  // Catalog discovery can finish after the initial response. Bound retries to this session and tab.
  const retries = useRef(0)
  useEffect(() => {
    retries.current = 0
  }, [src?.id, tab])
  useEffect(() => {
    if (tab !== 'mcp' || !gear.data || !src || retries.current >= 2) return
    if (!gear.data.signals?.includes('listing') && (all.length || gear.data.signals?.length)) return
    const timer = setTimeout(() => {
      retries.current++
      refresh((n) => n + 1)
    }, [1600, 4200][retries.current])
    return () => clearTimeout(timer)
  }, [gear.data, src?.id, tab])
  useLayoutEffect(() => {
    place(undefined)
    setCursor('')
  }, [tab, sourceId, query, provider, filter, offset, lookup ? 0 : rev])
  const switchTab = (page: Page) => {
    if (page === tab) return
    const state = page === 'sessions' ? recent.get(id) : undefined
    // Switching tabs restores the search and scroll position. Only a return from chat refocuses a row.
    restore.current = state && { ...state, id: '' }
    search(state?.query || '')
    subset(state?.filter || '')
    restrict('')
    extend(54)
    go(state?.offset || 0)
    focus('')
    p.open(agent, page)
  }
  const shift = (d: number) => p.open(agents[(i + d + agents.length) % agents.length], tab)
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        stars ||
        roster ||
        file ||
        document.querySelector('dialog.sessionMenu[open],dialog.groupEditor[open]') ||
        manual ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey
      )
        return
      const target = e.target as HTMLElement
      if (e.altKey && !e.shiftKey && e.code === 'KeyA' && !e.getModifierState('AltGraph')) {
        e.preventDefault()
        if (!e.repeat) showRoster(true)
        return
      }
      if ((lookup || tab === 'runs') && !privateMode && !lostSelection) {
        const key = target.closest<HTMLElement>('[data-record]')?.id || cursor
        const row = rows.find((s) => 'record-' + s.id === key) || (!key ? rows[0] : undefined)
        if (menu.key(row, e, row && document.getElementById('record-' + row.id))) return
      }
      if (e.shiftKey || e.getModifierState('AltGraph')) return
      if (!e.altKey && (input.current || target.closest('input,select,textarea,[contenteditable]'))) return
      const digit = /^(?:Digit|Numpad)([1-6])$/.exec(e.code)?.[1] || e.key
      if (/^[1-6]$/.test(digit)) switchTab(pages[Number(digit) - 1][0])
      else if (e.altKey && e.code === 'KeyM' && tab === 'bio' && !privateMode && guides.data) showStars(true)
      else if (e.altKey && lookup && e.code === 'KeyQ') {
        rememberList()
        p.tracking.track()
      } else if (e.code === 'KeyL') openOrders()
      else if (e.altKey && e.code === 'KeyR') refresh((n) => n + 1)
      else if (e.altKey && e.code === 'KeyS' && sourceBox.current) sourceBox.current.focus()
      else if (e.key === '[' || e.key === ']') shift(e.key === '[' ? -1 : 1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  const selectSource = (
    <select
      className="sourceList"
      ref={sourceBox}
      title="选择工具所属会话 · Alt+S"
      aria-label="能力所属会话"
      value={src?.id || ''}
      onChange={(e) => changeSource(e.target.value)}
    >
      {(sources.length ? sources : rows).map((s) => (
        <option key={s.id} value={s.id}>
          {s.main ? '主会话 · ' : ''}
          {label(s, privateMode)}
        </option>
      ))}
    </select>
  )
  const header = (name: string, count: number | string) => (
    <h3 className="groupName">
      {name}
      <small>{count}</small>
    </h3>
  )
  function session(s: Session) {
    return sessionRow(s, 0)
  }
  function sessionRow(s: Session, depth: number) {
    const state = sessionStatus(s, live[s.id])
    const work = state === 'running',
      err = failed(state),
      pinned = p.pins.some((v) => v.id === s.id)
    const task = work && live[s.id]?.tools?.filter((v) => v.phase === 'running').at(-1)
    const title = label(s, privateMode)
    const index = term && !privateMode ? title.toLowerCase().indexOf(term.toLowerCase()) : -1
    return (
      <div
        onContextMenu={privateMode ? undefined : (e) => menu.show(s, e)}
        className={'entryRow' + (depth ? ' nestedSession' : '')}
        key={s.id}
        style={
          depth
            ? {
                marginInlineStart: Math.min(depth, 4) * 17,
                width: 'calc(100% - ' + Math.min(depth, 4) * 17 + 'px)',
              }
            : undefined
        }
      >
        <button
          id={'record-' + s.id}
          className={'row' + (!lostSelection && cursor === 'record-' + s.id ? ' keyActive' : '')}
          data-record={s.id}
          onClick={() => resume(s)}
        >
          <span className={'disc ' + (work ? 'working' : err ? 'broken' : '')}>
            {work ? <Activity /> : err ? <CircleAlert /> : <MessageCircle />}
          </span>
          <span className="fill crop">
            <b>
              {s.unread && '● '}
              {index < 0 ? (
                title
              ) : (
                <>
                  {title.slice(0, index)}
                  <mark>{title.slice(index, index + term.length)}</mark>
                  {title.slice(index + term.length)}
                </>
              )}
            </b>
            <small>
              {!privateMode && s.group && <span className="groupTag">{s.group} · </span>}
              {s.parent ? '↳ 子会话 · 父 ' + s.parent.slice(0, 6) : s.category} · {s.id.slice(0, 6)} ·{' '}
              {s.model || '默认模型'}
              {task ? ' · 工具 ' + task.name : s.tokens ? ' · ' + fmt(s.tokens) + ' tokens' : ''}
            </small>
          </span>
          <span className="recordTime">
            <span className={work ? 'mint' : err ? 'coral' : ''}>{work ? '执行中' : status(state)}</span>
            <small>{time(s.updated, true)}</small>
          </span>
        </button>
        {!privateMode && (
          <button
            className="moreSession"
            title="会话操作 · Shift+F10"
            aria-label="会话操作"
            aria-haspopup="menu"
            onClick={(e) => menu.show(s, e)}
          >
            <Ellipsis size={17} />
          </button>
        )}
        <button title={pinned ? '取消固定' : '固定会话'} onClick={() => p.pin(s)}>
          {pinned ? <PinOff size={16} /> : <Pin size={16} />}
        </button>
      </div>
    )
  }
  const listView = (data: Session[], brief = false) => {
    if (!list.data && !provisional) return <Wait error={list.error} />
    if (!data.length)
      return (
        <Empty>
          {tab === 'runs' ? '当前没有运行中的会话' : archived && !term ? '暂无归档会话' : '暂无匹配会话'}
        </Empty>
      )
    if (brief || tab === 'runs') return data.map(session)
    if (showTree && !term)
      return sessionForest(data).map(([name, items]) => (
        <div key={name}>
          {header(name || '未分组', items.length)}
          {items.map(({ s, depth }) => sessionRow(s, depth))}
        </div>
      ))
    const titleHits = query.trim() && !privateMode ? data.filter((s) => matches(query, label(s, false))) : []
    const hits = new Set(titleHits.map((s) => s.id))
    const others = data.filter((s) => !hits.has(s.id))
    const liveIds = new Set(active.map((s) => s.id))
    const groups = [
      ['标题匹配', titleHits],
      ['运行中', active.filter((s) => !hits.has(s.id))],
      ['异常', others.filter((s) => !liveIds.has(s.id) && failed(sessionStatus(s, live[s.id])))],
      ['会话记录', others.filter((s) => !liveIds.has(s.id) && !failed(sessionStatus(s, live[s.id])))],
    ] as const
    return groups.map(([title, items]) =>
      items.length ? (
        <div key={title}>
          {header(title, items.length)}
          {items.map(session)}
        </div>
      ) : null,
    )
  }
  const pager =
    list.data && (offset || list.data.next != null) ? (
      <div className="turns">
        {lookup && !privateMode && !term && !offset && (
          <button
            onClick={() => {
              setTree(true)
              setUnfold(!unfoldHere)
            }}
          >
            {unfoldHere ? '还原分页' : '跨页会话树'}
          </button>
        )}
        {!unfoldHere && (
          <button disabled={!offset} onClick={() => go(Math.max(0, offset - 100))}>
            <ChevronLeft />
            上一页
          </button>
        )}
        {unfoldHere ? (
          <span className="fill">
            {stitched?.error ||
              (!stitched || stitched.more ? '正在合并同一筛选下的会话…' : rows.length + ' 条 · 已跨页合并')}
          </span>
        ) : (
          <>
            <span className="fill">
              {offset + 1} – {offset + rows.length - supplemental} / {list.data.total}
            </span>
            <button disabled={list.data.next == null} onClick={() => go(list.data!.next!)}>
              下一页
              <ChevronRight />
            </button>
          </>
        )}
      </div>
    ) : null
  function navigate(e: React.KeyboardEvent<HTMLElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey)
      return
    const box = input.current
    const focused = (e.target as HTMLElement).closest<HTMLButtonElement>('.entryRow .row,.skillCell')
    const editing = box && e.target === box
    if (!focused && !editing) return
    if (e.key === 'Escape' && box && query) {
      e.preventDefault()
      search('')
      go(0)
      box.focus()
      return
    }
    const grid = gearPage && !!(cursor || focused)
    if (
      !(editing && e.key === 'Enter') &&
      !['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'].includes(e.key) &&
      !(grid && ['ArrowLeft', 'ArrowRight'].includes(e.key))
    )
      return
    const targets = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('.entryRow .row,.skillCell')]
    const row = focused || (!lostSelection && targets.find((t) => t.id === cursor)) || undefined
    e.preventDefault()
    if (e.key === 'Enter') {
      if (!e.repeat && !lostSelection) (row || targets[0])?.click()
      return
    }
    const cols =
      gearPage && targets.length ? targets.filter((t) => t.offsetTop === targets[0].offsetTop).length : 1
    const step: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowDown: cols,
      ArrowUp: -cols,
      PageDown: cols * 3,
      PageUp: -cols * 3,
    }
    const delta = step[e.key]
    const total = gearPage ? inventory.length : targets.length
    const idx = row
      ? Math.min(total - 1, Math.max(e.key === 'PageUp' ? 0 : -1, targets.indexOf(row) + delta))
      : delta < 0
        ? targets.length - 1
        : 0
    if (!box) {
      targets[idx]?.focus()
      return
    }
    box.focus({ preventScroll: true })
    if (idx < 0) {
      setCursor('')
      place(undefined)
      return
    }
    function activate(next?: HTMLButtonElement) {
      if (!next || !next.isConnected || document.activeElement !== box) return
      if (lookup) selectVersion(rows.find((s) => s.id === next.dataset.record)?.generation)
      setCursor(next.id)
      if (!lookup) next.scrollIntoView({ block: 'nearest' })
      if (gearPage && inventory[idx]) hoverSkill(inventory[idx], next, true)
    }
    if (gearPage && idx >= limit && idx < inventory.length) {
      extend(Math.min(inventory.length, limit + 54))
      requestAnimationFrame(() => activate(document.getElementById('gear-' + idx) as HTMLButtonElement))
    } else activate(targets[idx])
  }
  const searchBar = (
    <div className="vaultSearch">
      <label>
        <Search size={16} />
        <input
          ref={input}
          data-search=""
          role="searchbox"
          aria-label={lookup ? '搜索该智能体的会话' : '查找名称、来源或能力'}
          aria-controls="vault-results"
          aria-activedescendant={lostSelection ? undefined : cursor || undefined}
          onBlur={() => {
            setCursor('')
            place(undefined)
          }}
          value={query}
          placeholder={lookup ? '直接输入搜索会话 · ↑ ↓ 选择' : '查找名称、来源或能力'}
          onChange={(e) => {
            search(e.target.value)
            go(0)
          }}
        />
        {query && (
          <button
            title="清空筛选"
            onClick={() => {
              search('')
              go(0)
              input.current?.focus()
            }}
          >
            <X size={15} />
          </button>
        )}
      </label>
      <select
        value={filter}
        aria-label="分类"
        onChange={(e) => {
          subset(e.target.value)
          go(0)
        }}
      >
        {(lookup
          ? [
              ['', '全部会话'],
              ['direct', '日常对话'],
              ['active', '执行中'],
              ['archived', '已归档'],
              ...groupOptions.map(([v, n]) => [
                v,
                archived
                  ? '已归档 · ' + n + (v !== prefix ? '（' + groupMark(n) + '）' : '')
                  : v === prefix
                    ? n
                    : '分组 · ' + n,
              ]),
            ]
          : [
              ['', '全部'],
              ['ready', '可用'],
              ['off', '受限'],
              ...(tab === 'skills'
                ? [
                    ['skill', '技能'],
                    ['core', '内置工具'],
                    ['plugin', '插件'],
                  ]
                : []),
            ]
        ).map(([v, n]) => (
          <option key={v} value={v}>
            {n}
          </option>
        ))}
      </select>
      {lookup && p.write && (
        <button
          aria-label="新会话"
          title="新会话 · Alt+N"
          className="treeMode newInList"
          aria-keyshortcuts="Alt+N"
          onClick={newChat}
        >
          <Plus size={16} /> 新会话 <kbd>Alt N</kbd>
        </button>
      )}
      {lookup && !privateMode && (
        <button
          className="treeMode"
          aria-pressed={showTree}
          title={showTree ? '按运行状态排列' : '按分组和父子关系排列'}
          onClick={() => setTree(!showTree)}
        >
          <TreeIcon size={16} />
          {showTree ? '会话树' : '分组'}
        </button>
      )}
    </div>
  )
  const intro =
    agent.theme ||
    [
      agent.emoji,
      agent.name,
      '·',
      agent.runtime || 'OpenClaw',
      tasks.length ? '· ' + tasks.length + ' 项调度' : '',
      agent.thinking ? '· 默认思考 ' + depth(agent.thinking) : '',
    ]
      .filter(Boolean)
      .join(' ')
  return (
    <Modal title={'智能体档案 / ' + agent.name} variant="vault" onClose={p.close}>
      <div
        className={'vaultDeck' + (lookup ? ' sessionsDesk' : '')}
        style={{ '--suit': suit(id, i) } as CSSProperties}
      >
        <section className="portrait">
          <div className="rosterPick">
            <button title="上一个角色 Alt+[" onClick={() => shift(-1)}>
              <ChevronLeft />
            </button>
            <button
              ref={actorButton}
              className="rosterTrigger"
              title="切换智能体 · Alt+A"
              aria-haspopup="dialog"
              aria-expanded={roster}
              aria-keyshortcuts="Alt+A"
              onClick={() => showRoster(true)}
            >
              <Portrait item={{ agent: id }} agents={agents} />
              <strong className="crop">{agent.name}</strong>
              <kbd>Alt A</kbd>
              <ChevronDown />
            </button>
            <button title="下一个角色 Alt+]" onClick={() => shift(1)}>
              <ChevronRight />
            </button>
          </div>
          {lookup && (
            <>
              <div role="navigation" className="deskGroups scroll" aria-label="会话分组">
                {[['', '全部会话'], ['archived', '已归档'], ...groupOptions].map(([v, n]) => {
                  const Icon = !v ? Inbox : v === 'archived' ? Archive : Folder
                  const inArchive = archived && v.startsWith(prefix)
                  const mark = inArchive && v !== prefix ? groupMark(n) : ''
                  return (
                    <button
                      key={v}
                      title={mark ? n + ' · ' + mark : n}
                      className={inArchive || (archived && v === 'archived') ? 'archiveGroup' : ''}
                      aria-pressed={filter === v}
                      onClick={() => {
                        subset(v)
                        go(0)
                        search('')
                        input.current?.focus()
                      }}
                    >
                      <Icon size={16} />
                      <span className="crop">{n}</span>
                      {mark && <small className={mark === '仅归档' ? 'onlyArchive' : ''}>{mark}</small>}
                      {v === 'archived' && !privateMode && (
                        <small>
                          {archived
                            ? catalog.loading
                              ? '读取中'
                              : names.length + (catalog.failed ? '+ 组' : ' 组')
                            : '查看分组 ›'}
                        </small>
                      )}
                    </button>
                  )
                })}
              </div>
            </>
          )}
          <button
            className="tapRig"
            title={lookup ? '查看角色档案' : '与角色互动'}
            onClick={lookup ? () => p.open(agent, 'bio') : p.greet}
          >
            {lookup ? <Portrait item={{ agent: id }} agents={agents} /> : <Avatar agent={agent} index={i} />}
          </button>
          <div className="callsign">
            <small>
              <Radio size={14} /> AGENT　{String(i + 1).padStart(2, '0')}　/　
              {String(agents.length).padStart(2, '0')}
            </small>
            <strong>{agent.name}</strong>
            <span>@{id}</span>
            <div className="vaultActions">
              <button onClick={() => p.select(agent)}>
                <ScanFace />
                {p.leader?.id === id ? '回到现场' : '设为当前'}
              </button>
              {!lookup && (
                <button
                  className="hot"
                  disabled={!p.write}
                  onClick={newChat}
                  title="新对话 · Alt+N"
                  aria-keyshortcuts="Alt+N"
                >
                  <Plus />
                  新对话 <kbd>Alt N</kbd>
                </button>
              )}
            </div>
          </div>
        </section>
        <section className="vaultPane" onKeyDown={navigate}>
          <div className="vaultTitle">
            <div className="fill">
              <small>OPENCLAW　/　{agent.id.toUpperCase()}</small>
              <b>
                {agent.name} 的{pages.find((t) => t[0] === tab)?.[1]}
              </b>
            </div>
            {lookup && (
              <button className="openDetails" title="任务追踪 · Alt+Q" onClick={p.tracking.track}>
                <Activity size={17} />
              </button>
            )}
            <button
              className="agentOrders"
              title={'查看与 ' + agent.name + ' 相关的已发指令 · ' + 'Alt+L'}
              onClick={openOrders}
            >
              <Send size={14} />
              已发指令
            </button>
            <button
              className="speedRead"
              data-search-state={incomplete ? 'partial' : provisional ? 'local' : undefined}
              title={provisional && !incomplete ? '正在从网关补全其他匹配' : '查看加载耗时'}
              aria-expanded={metrics}
              onClick={() => showMetrics(!metrics)}
            >
              <Activity size={14} />
              {speedLabel()}
            </button>
            <button title="刷新档案 · Alt+R" onClick={() => refresh(rev + 1)}>
              <RefreshCw size={17} />
            </button>
            <button aria-label="退出档案" onClick={p.close}>
              <X size={20} />
            </button>
          </div>
          {metrics && (
            <div className="speedDetails" role="status">
              {inspect.error ||
                (provisional ? (
                  '已显示本地标题匹配，正在等待网关补全。'
                ) : timing ? (
                  <>
                    {inspect.waitMs ? (
                      <>
                        搜索总计 {totalMs} ms　输入等待 {inspect.waitMs} ms　请求
                      </>
                    ) : inspect.hit ? (
                      '缓存 · 上次读取'
                    ) : (
                      '最近读取'
                    )}{' '}
                    {timing.total} ms　服务端（含网关） {timing.server} ms　其余耗时（含传输和解析）{' '}
                    {Math.max(0, timing.total - timing.server)} ms
                  </>
                ) : (
                  '正在等待响应'
                ))}
              　Alt R 重新读取
            </div>
          )}
          <div ref={tabs} className="vaultTabs">
            {pages.map(([key, title, Icon], n) => (
              <button
                key={key}
                aria-pressed={tab === key}
                title={title + ' · Alt+' + (n + 1)}
                aria-keyshortcuts={'Alt+' + (n + 1)}
                onClick={() => switchTab(key)}
              >
                <Icon />
                {title}
                <kbd aria-hidden="true">Alt {n + 1}</kbd>
              </button>
            ))}
          </div>
          {tab === 'bio' && (
            <div className="scroll vaultBody">
              <div className="bioCard">
                <small>
                  <BadgeCheck size={16} /> 身份信息
                  {!privateMode && (
                    <button
                      className="btn starKey"
                      disabled={!guides.data}
                      onClick={() => showStars(true)}
                      title="记忆星图 · Alt+M"
                    >
                      <Orbit size={16} />
                      记忆星图
                    </button>
                  )}
                </small>
                <p>{intro}</p>
                <div>
                  <Cpu size={15} />
                  {agent.model || '默认模型'} <span className="fill" />
                  {agent.thinking && '思考 · ' + depth(agent.thinking)}
                </div>
              </div>
              <div className="metrics">
                {(
                  [
                    ['sessions', '会话', list.data?.total ?? '…'],
                    ['runs', '本页执行中', active.length],
                    ['runs', '定时任务', tasks.length],
                  ] as const
                ).map(([key, title, count]) => (
                  <button key={title} onClick={() => switchTab(key)}>
                    <b>{count}</b>
                    {title}
                    <ArrowUpRight size={14} />
                  </button>
                ))}
              </div>
              {header('引导文件', guides.data?.files.filter((f) => !f.missing).length ?? '…')}
              {!guides.data ? (
                <Wait error={guides.error} />
              ) : guides.data.files.length ? (
                <div className="guides">
                  {guides.data.files.map((f) => {
                    const [name, Icon, color] = guideInfo[f.name.toUpperCase().replace(/\.MD$/, '.md')] || [
                      '引导文件',
                      FileText,
                      '#81baff',
                    ]
                    return (
                      <button
                        key={f.name}
                        disabled={f.missing}
                        onClick={() => read(f.name)}
                        style={{ '--rarity': color } as CSSProperties}
                      >
                        <Icon />
                        <b>{name}</b>
                        <span>{f.name}</span>
                        <small>
                          {f.missing ? '未创建' : f.size != null ? Math.ceil(f.size / 1024) + ' KB' : '查看'}
                        </small>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <Empty>网关未列出引导文件</Empty>
              )}
              <button className="seeAll" onClick={() => switchTab('sessions')}>
                全部会话
                <ChevronRight size={14} />
              </button>
              {header('最近活动', rows.length ? Math.min(rows.length, 3) : 0)}
              {listView(rows.slice(0, 3), true)}
            </div>
          )}
          {lookup && (
            <>
              {searchBar}
              {supplemental > 0 && (
                <div className="localMatch" role="status">
                  已补充 {supplemental} 条本地匹配
                </div>
              )}
              {incomplete && (
                <div className="searchNotice" role="status">
                  网关未同步，仅显示本地结果，可能不完整。
                  <button onClick={() => refresh(rev + 1)}>重试 · Alt R</button>
                </div>
              )}
              {lostSelection && !list.error && list.data && (
                <div className="searchNotice" role="status">
                  所选会话已变更，请按 ↑ ↓ 重新选择。
                </div>
              )}
              <div
                ref={listPane}
                id="vault-results"
                className="scroll vaultBody"
                aria-busy={!!term && !list.error && (!list.data || !!list.syncing)}
              >
                {(catalog.failed || (archived && currentGroups.failed)) && (
                  <button className="groupsRetry" onClick={() => refresh((n) => n + 1)}>
                    {catalog.failed ? '分组未加载完整' : '部分归档标记未确认'} · 重试
                  </button>
                )}
                {listView(rows)}
              </div>
              {pager}
            </>
          )}
          {tab === 'runs' && (
            <>
              <div className="scroll vaultBody">
                {header('正在执行', list.data?.total ?? '…')}
                {listView(active)}
                {header('定时任务', tasks.length)}
                {!tasks.length && <Empty>尚未配置定时任务</Empty>}
                {tasks.map((j) => (
                  <button className="jobEntry" key={j.id} onClick={() => p.inspect(j)}>
                    <Clock3 size={19} />
                    <span className="crop fill">
                      {privateMode ? '定时任务' : j.name}
                      <small>{j.schedule}</small>
                    </span>
                    <span className={j.status === 'running' ? 'mint' : ''}>
                      {j.enabled ? status(j.status) : '已暂停'}
                    </span>
                    <ChevronRight size={16} />
                  </button>
                ))}
              </div>
              {pager}
            </>
          )}
          {gearPage && (
            <>
              <div className="gearSource">
                工具会话 <kbd>Alt S</kbd>
                {selectSource}
              </div>
              {searchBar}
              <div className="equipInfo">
                {tab === 'mcp' && providers.length > 1 && (
                  <select
                    aria-label="MCP 来源"
                    value={validProvider}
                    onChange={(e) => {
                      restrict(e.target.value)
                      extend(54)
                    }}
                  >
                    <option value="">全部服务 · {providers.length}</option>
                    {providers.map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                )}
                <PackageOpen size={17} />
                {waiting && !inventory.length ? '读取中…' : inventory.length + ' 项'}
                <span className="fill" />
                {inventory.filter((s) => s.enabled).length} 可用
              </div>
              <div
                id="vault-results"
                className="scroll vaultBody"
                key={filter + query + tab}
                onScroll={() => {
                  if (peek && !peek.keyboard) place(undefined)
                }}
              >
                {tab === 'mcp' && src && gear.data && (
                  <McpStatus
                    key={src.id + ':' + rev}
                    source={src}
                    data={gear.data}
                    options={sources}
                    switchTo={changeSource}
                    refresh={() => refresh((n) => n + 1)}
                    privateMode={privateMode}
                  />
                )}
                {((tab === 'skills' && skills.error) || gear.error || list.error) && (
                  <p className="warn">
                    {(tab === 'skills' && skills.error) || gear.error || list.error}{' '}
                    <button className="btn" onClick={() => refresh((n) => n + 1)}>
                      重试 · Alt R
                    </button>
                  </p>
                )}
                <div className="inventory">
                  {inventory.slice(0, limit).map((t, n) => {
                    const { Icon, color } = motif(t)
                    return (
                      <button
                        key={t.source + t.id + n}
                        id={'gear-' + n}
                        onMouseMove={(e) => {
                          if (cursor && cursor !== 'gear-' + n) setCursor('')
                          if (!peek || peek.cell !== e.currentTarget) hoverSkill(t, e.currentTarget)
                        }}
                        onFocus={(e) => hoverSkill(t, e.currentTarget, true)}
                        onBlur={() => place(undefined)}
                        onMouseEnter={(e) => {
                          if (!cursor) hoverSkill(t, e.currentTarget)
                        }}
                        onMouseLeave={() => {
                          if (!peek?.keyboard) place(undefined)
                        }}
                        onClick={(event) => {
                          focus(entryKey(t))
                          place(undefined)
                          returnCell.current = event.currentTarget
                          openManual(t)
                        }}
                        aria-haspopup="dialog"
                        aria-describedby={
                          entry === t && peek?.ref === entryKey(t) ? 'capabilityTip' : undefined
                        }
                        style={color && t.enabled ? ({ '--rarity': color } as CSSProperties) : undefined}
                        className={
                          (cursor === 'gear-' + n ? 'skillCell keyActive ' : 'skillCell ') +
                          t.source +
                          (entry === t ? ' equipped' : '') +
                          (!t.enabled ? ' inactive' : '')
                        }
                        aria-label={t.name}
                      >
                        <Icon />
                        <span>{t.name}</span>
                      </button>
                    )
                  })}
                </div>
                {limit < inventory.length && (
                  <button className="foot" onClick={() => extend(limit + 54)}>
                    再显示 {Math.min(54, inventory.length - limit)} 项　·　{limit} / {inventory.length}
                  </button>
                )}
                {!inventory.length &&
                  (waiting ? (
                    <Empty loading>正在读取会话工具…</Empty>
                  ) : all.length ? (
                    <div className="clearInventory">
                      没有匹配的能力
                      <button className="btn" onClick={() => clearFilters()}>
                        清除所有筛选
                      </button>
                    </div>
                  ) : !list.error && !gear.error && !src ? (
                    <Empty>尚未找到可核对权限的会话</Empty>
                  ) : tab === 'skills' && !skills.error ? (
                    <Empty>网关未返回技能</Empty>
                  ) : null)}
              </div>
            </>
          )}
          {tab === 'relay' &&
            (!list.data ? (
              <Wait error={list.error} />
            ) : (
              <Relay
                {...p}
                agents={p.agents.filter((a) => !standby(a.id))}
                text={draft}
                edit={editDraft}
                records={sources}
                gear={gear}
                source={src}
                choose={chooseRelay}
              />
            ))}
        </section>
        {lookup && (
          <aside className="taskDock scroll" aria-label="任务追踪">
            <SessionTasks {...p.tracking} />
          </aside>
        )}
      </div>
      {roster && (
        <AgentPicker
          agents={agents}
          current={agent}
          anchor={actorButton}
          close={() => showRoster(false)}
          choose={(next) => {
            showRoster(false)
            p.open(next, tab)
          }}
        />
      )}
      {entry && peek && peek.ref === entryKey(entry) && !manual && (
        <CapabilityTip
          entry={entry}
          cell={peek.cell}
          color={motif(entry).color}
          excerpt={excerpt}
          error={snippet.error}
        />
      )}
      {stars && !privateMode && guides.data && (
        <MemoryMap
          agent={agent}
          files={guides.data.files}
          orders={p.orders}
          close={() => showStars(false)}
          locate={read}
          inspect={(ref) => p.outbox(ref)}
        />
      )}
      {file && <FilePreview path={file} guide={id} close={() => read('')} />}
      {manual && !manual.manual && (
        <Modal title={kindName(manual) + '详情'} variant="toolProfile" onClose={() => openManual(undefined)}>
          <div className="scroll">
            <small>
              <Network size={16} />
              {manual.provider} · {manual.reason || (manual.enabled ? '当前会话可用' : '当前会话受限')}
            </small>
            <h3>{manual.name}</h3>
            <code>{manual.id}</code>
            <p>{manual.description || '网关未提供工具说明'}</p>
            <footer>
              {agent.name}　/　{privateMode ? '会话 ' + src?.id.slice(0, 8) : src?.title}
            </footer>
          </div>
        </Modal>
      )}
      {manual?.manual && (
        <FilePreview
          path="SKILL.md"
          skill={{ agent: id, ref: manual.manual, name: manual.name, provider: manual.provider }}
          close={() => openManual(undefined)}
        />
      )}
    </Modal>
  )
}
