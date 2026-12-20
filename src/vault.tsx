import { useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  AudioLines,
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
import { skins } from './atlas'
import { FilePreview } from './content'
import { depth } from './chooser'
import { Modal, Empty, Avatar } from './ui'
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
type Capability = {
  manual?: string
  id: string
  name: string
  source: string
  provider: string
  description: string
  enabled: boolean
  reason?: string
}
type Records = { sessions: Session[]; total: number; next: number | null }
type Gear = { tools: Capability[]; relay: boolean }
type Props = {
  agent: Agent
  agents: Agent[]
  tab: Page
  target?: string
  pair: (id: string) => void
  jobs: Job[]
  live: Record<string, Live>
  leader?: Agent
  privateMode: boolean
  close: () => void
  open: (a: Agent, page: Page) => void
  select: (a: Agent) => void
  start: (agent: Agent) => void
  outbox: () => void
  resume: (s: Session) => void
  inspect: (job: Job) => void
  greet: () => void
  write: boolean
  pins: Session[]
  pin: (s: Session) => void
  sent: (s: Session, run: string) => void
}
const label = (s: Session, privateMode: boolean) => (privateMode ? '会话 ' + s.id.slice(0, 6) : s.title)
const running = (s: Session, live: Record<string, Live>) =>
  live[s.id] ? ['sending', 'delta'].includes(live[s.id].state) : s.status === 'running'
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
function useData<T>(action: string, params: object | null, revision: number, period = 0, delay = 0) {
  const key = params ? JSON.stringify(params) : ''
  const [result, set] = useState<{ key: string; data?: T; error?: string }>({ key: '' })
  useEffect(() => {
    if (!key) return
    let current = true,
      timeout: number
    const load = async () => {
      try {
        const data = await api<T>(action, JSON.parse(key))
        if (current) set({ key, data })
      } catch (e) {
        if (current) set({ key, error: (e as Error).message })
      }
      if (current && period) timeout = window.setTimeout(load, period)
    }
    timeout = window.setTimeout(load, delay)
    return () => {
      current = false
      clearTimeout(timeout)
    }
  }, [action, key, revision, period, delay])
  return result.key === key ? result : { key }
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
}: Pick<Props, 'agent' | 'agents' | 'target' | 'pair' | 'write' | 'privateMode' | 'sent'> & {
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
  const [text, edit] = useState(''),
    [review, confirm] = useState(false),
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
      sent(source, r.run)
    } catch (e) {
      warn((e as Error).message + ' · 如已提交，请先核对来源会话。')
      lock(false)
    }
  }
  return (
    <div className="relayForm scroll">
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
              }}
            >
              返回编辑
            </button>
            <button className="hot" disabled={!can || busy} onClick={send}>
              {busy ? <LoaderCircle className="spin" /> : <Send />}确认交给 {agent.name}
            </button>
          </>
        ) : (
          <button className="hot" disabled={!can || !text.trim()} onClick={() => confirm(true)}>
            核对指令 <ArrowRight />
          </button>
        )}
      </div>
    </div>
  )
}
const recent = new Map<string, { query: string; filter: string; offset: number; top: number; id: string }>()
export function Vault(p: Props) {
  const { agent, agents, tab, jobs, live, privateMode } = p
  const i = agents.indexOf(agent),
    id = agent.id
  const saved = tab === 'sessions' ? recent.get(id) : undefined
  const listPane = useRef<HTMLDivElement>(null)
  const restore = useRef(saved)
  const [rev, refresh] = useState(0),
    [file, read] = useState(''),
    [query, search] = useState(saved?.query || ''),
    [filter, subset] = useState(saved?.filter || ''),
    [offset, go] = useState(saved?.offset || 0)
  const [limit, extend] = useState(54),
    [provider, restrict] = useState('')
  const [selected, focus] = useState(''),
    [sourceId, useSession] = useState('')
  const [manual, openManual] = useState<Capability>()
  const [peek, place] = useState<{ ref: string; left: number; top: number }>()
  function hoverSkill(t: Capability, cell: HTMLButtonElement) {
    focus(entryKey(t))
    if (
      (!t.manual && t.source !== 'mcp') ||
      innerWidth < 820 ||
      innerHeight < 550 ||
      !matchMedia('(hover: hover)').matches
    ) {
      place(undefined)
      return
    }
    const r = cell.getBoundingClientRect()
    const left = r.left > 400 ? r.left - 388 : r.right + 18
    place({ ref: entryKey(t), left, top: Math.max(16, Math.min(innerHeight - 368, r.top - 58)) })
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
  const lookup = tab === 'sessions'
  const gearPage = tab === 'skills' || tab === 'mcp'
  const list = useData<Records>(
    'agentpage',
    {
      agent: id,
      filter: lookup ? filter : tab === 'runs' ? 'active' : '',
      search: lookup ? query : '',
      offset: lookup || tab === 'runs' ? offset : 0,
    },
    rev,
    tab === 'runs' ? 8000 : 0,
    lookup && query ? 230 : 0,
  )
  const rows = list.data?.sessions || []
  useEffect(() => {
    if (!lookup || !list.data) return
    if (!rows.length && offset > 0) {
      go(Math.max(0, offset - 100))
      return
    }
    const state = restore.current
    const el = listPane.current
    if (!state || !el) return
    restore.current = undefined
    if (state.query === query && state.filter === filter && state.offset === offset) {
      el.scrollTop = state.top
      const item = el.querySelector<HTMLButtonElement>('[data-record="' + state.id + '"]')
      item?.focus({ preventScroll: true })
      item?.scrollIntoView({ block: 'nearest' })
    }
  }, [list.data, lookup])
  function openOrders() {
    if (lookup) recent.set(id, { query, filter, offset, top: listPane.current?.scrollTop || 0, id: '' })
    p.outbox()
  }
  function resume(row: Session) {
    if (lookup) recent.set(id, { query, filter, offset, top: listPane.current?.scrollTop || 0, id: row.id })
    p.resume(row)
  }
  const active = rows.filter((s) => running(s, live))
  const tasks = jobs.filter((j) => j.agent === id)
  const guides = useData<{ files: SourceFile[] }>('dossier', tab === 'bio' ? { agent: id } : null, rev)
  const sources = rows.filter((s) => !s.background && !s.readOnly)
  const src =
    sources.find((s) => s.id === sourceId) ||
    sources.find((s) => s.main) ||
    sources[0] ||
    (tab !== 'relay' ? rows[0] : undefined)
  const gear = useData<Gear>(
    'arsenal',
    src && (gearPage || tab === 'relay') ? { agent: id, id: src.id } : null,
    rev,
  )
  const skills = useData<{ skills: Capability[] }>(
    'skills',
    tab === 'skills' ? { agent: id, fresh: rev > 0 } : null,
    rev,
  )
  const all =
    tab === 'skills'
      ? [...(skills.data?.skills || []), ...(gear.data?.tools || []).filter((t) => t.source !== 'mcp')]
      : gear.data?.tools.filter((t) => t.source === 'mcp') || []
  const providers = Array.from(
    new Set(all.filter((t) => t.source === 'mcp' && t.provider).map((t) => t.provider)),
  )
  const inventory = all
    .filter(
      (t) =>
        (!provider || provider === t.provider) &&
        matches(query, t.id, t.provider, t.name, t.description) &&
        (!filter || (filter === 'ready' ? t.enabled : filter === 'off' ? !t.enabled : t.source === filter)),
    )
    .sort((a, b) => Number(b.enabled) - Number(a.enabled))
  const entryKey = (t: Capability) => t.manual || JSON.stringify([t.source, t.provider, t.id])
  const entry = inventory.find((t) => entryKey(t) === selected) || inventory[0]
  const snippet = useData<{ excerpt: string }>(
    'skillfile',
    tab === 'skills' && !manual && entry?.manual && selected === entry.manual
      ? { agent: id, ref: entry.manual, excerpt: true }
      : null,
    rev,
    0,
    300,
  )
  const excerpt = snippet.data?.excerpt?.replace(/^#{1,6}\s+/gm, '').replace(/\n\s*\n/g, '\n')
  const floating = !!(
    peek &&
    entry &&
    entryKey(entry) === peek.ref &&
    !manual &&
    (entry.source === 'mcp' || excerpt)
  )
  useEffect(() => {
    const reset = () => place(undefined)
    window.addEventListener('resize', reset)
    return () => window.removeEventListener('resize', reset)
  }, [])
  useEffect(() => {
    place(undefined)
    setCursor('')
  }, [tab, sourceId, query, provider, filter, offset])
  const switchTab = (page: Page) => {
    if (page === tab) return
    const state = page === 'sessions' ? recent.get(id) : undefined
    restore.current = state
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
    if (gearPage || lookup) input.current?.focus()
  }, [tab])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        file ||
        manual ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey
      )
        return
      const target = e.target as HTMLElement
      if (target.closest('select,textarea,[contenteditable]')) return
      // Printable keys belong to search. Alt keeps the panel shortcuts available while editing.
      if (input.current && !e.altKey) return
      if (e.code === 'KeyL') openOrders()
      else if (e.key === '[' || e.key === ']') shift(e.key === '[' ? -1 : 1)
      else if (/^[1-6]$/.test(e.key)) switchTab(pages[Number(e.key) - 1][0])
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const selectSource = (
    <select
      className="sourceList"
      aria-label="能力所属会话"
      value={src?.id || ''}
      onChange={(e) => {
        restrict('')
        useSession(e.target.value)
      }}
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
    const work = running(s, live),
      err = failed(s.status),
      pinned = p.pins.some((v) => v.id === s.id)
    const task = live[s.id]?.tools?.filter((v) => v.phase === 'running').at(-1)
    return (
      <div className="entryRow" key={s.id}>
        <button
          id={'record-' + s.id}
          className={'row' + (cursor === 'record-' + s.id ? ' keyActive' : '')}
          data-record={s.id}
          onClick={() => resume(s)}
        >
          <span className={'disc ' + (work ? 'working' : err ? 'broken' : '')}>
            {work ? <Activity /> : err ? <CircleAlert /> : <MessageCircle />}
          </span>
          <span className="fill crop">
            <b>
              {s.unread && '● '}
              {label(s, privateMode)}
            </b>
            <small>
              {s.category} · {s.id.slice(0, 6)} · {s.model || '默认模型'}　
              {task ? '工具 ' + task.name : s.tokens ? fmt(s.tokens) + ' tokens' : ''}
            </small>
          </span>
          <span className="recordTime">
            <span className={work ? 'mint' : err ? 'coral' : ''}>{work ? '执行中' : status(s.status)}</span>
            <small>{time(s.updated, true)}</small>
          </span>
        </button>
        <button title={pinned ? '取消固定' : '固定会话'} onClick={() => p.pin(s)}>
          {pinned ? <PinOff size={16} /> : <Pin size={16} />}
        </button>
      </div>
    )
  }
  const listView = (data: Session[], brief = false) => {
    if (!list.data) return <Wait error={list.error} />
    if (!data.length) return <Empty>{tab === 'runs' ? '当前没有运行中的会话' : '暂无匹配会话'}</Empty>
    if (brief || tab === 'runs') return data.map(session)
    const titleHits = query.trim() && !privateMode ? data.filter((s) => matches(query, label(s, false))) : []
    const hits = new Set(titleHits.map((s) => s.id))
    const others = data.filter((s) => !hits.has(s.id))
    const liveIds = new Set(active.map((s) => s.id))
    const groups = [
      ['标题匹配', titleHits],
      ['运行中', active.filter((s) => !hits.has(s.id))],
      ['异常', others.filter((s) => !liveIds.has(s.id) && failed(s.status))],
      ['会话记录', others.filter((s) => !liveIds.has(s.id) && !failed(s.status))],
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
        <button disabled={!offset} onClick={() => go(Math.max(0, offset - 100))}>
          <ChevronLeft />
          上一页
        </button>
        <span className="fill">
          {offset + 1} – {offset + rows.length} / {list.data.total}
        </span>
        <button disabled={list.data.next == null} onClick={() => go(list.data!.next!)}>
          下一页
          <ChevronRight />
        </button>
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
      !['ArrowDown', 'ArrowUp'].includes(e.key) &&
      !(grid && ['ArrowLeft', 'ArrowRight'].includes(e.key))
    )
      return
    const targets = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('.entryRow .row,.skillCell')]
    const row = focused || targets.find((t) => t.id === cursor)
    e.preventDefault()
    if (e.key === 'Enter') {
      if (!e.repeat) (row || targets[0])?.click()
      return
    }
    const cols = grid && row ? targets.filter((t) => t.offsetTop === row.offsetTop).length : 1
    const delta =
      e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' ? cols : -cols
    const idx = row ? targets.indexOf(row) + delta : delta < 0 ? targets.length - 1 : 0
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
    const next = targets[idx]
    if (!next) return
    // Keep a real caret for IME composition while showing the active result in the list.
    setCursor(next.id)
    next.scrollIntoView({ block: 'nearest' })
    if (gearPage && inventory[idx]) {
      const item = inventory[idx]
      if (item.source === 'mcp') hoverSkill(item, next)
      else focus(entryKey(item))
    }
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
          aria-activedescendant={cursor || undefined}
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
      <div className="vaultDeck" style={{ '--suit': skins[i % skins.length] } as CSSProperties}>
        <section className="portrait">
          <div className="rosterPick">
            <button
              title={lookup || gearPage ? '上一个角色 Alt+[' : '上一个角色 ['}
              onClick={() => shift(-1)}
            >
              <ChevronLeft />
            </button>
            <select
              aria-label="浏览角色"
              value={id}
              onChange={(e) =>
                p.open(
                  agents.find((a) => a.id === e.target.value)!,
                  tab,
                )
              }
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} / {a.id}
                </option>
              ))}
            </select>
            <button title={lookup || gearPage ? '下一个角色 Alt+]' : '下一个角色 ]'} onClick={() => shift(1)}>
              <ChevronRight />
            </button>
          </div>
          <button className="tapRig" title="与角色互动" onClick={p.greet}>
            <Avatar agent={agent} index={i} />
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
              <button className="hot" disabled={!p.write} onClick={() => p.start(agent)}>
                <Plus />
                新对话
              </button>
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
            <button
              className="agentOrders"
              title={'查看与 ' + agent.name + ' 相关的已发指令 · ' + (lookup || gearPage ? 'Alt+L' : 'L')}
              onClick={openOrders}
            >
              <Send size={14} />
              已发指令
            </button>
            <button title="刷新档案" onClick={() => refresh(rev + 1)}>
              <RefreshCw size={17} />
            </button>
            <button aria-label="退出档案" onClick={p.close}>
              <X size={20} />
            </button>
          </div>
          <div className="vaultTabs">
            {pages.map(([key, title, Icon], n) => (
              <button
                key={key}
                aria-pressed={tab === key}
                title={title + ' · ' + (lookup || gearPage ? 'Alt+' : '') + (n + 1)}
                onClick={() => switchTab(key)}
              >
                <Icon />
                {title}
              </button>
            ))}
          </div>
          {tab === 'bio' && (
            <div className="scroll vaultBody">
              <div className="bioCard">
                <small>
                  <BadgeCheck size={16} /> 身份信息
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
              <div
                ref={listPane}
                id="vault-results"
                className="scroll vaultBody"
                key={offset + filter + query}
              >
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
              <div className="gearSource">会话工具权限 {selectSource}</div>
              {searchBar}
              <div className="equipInfo">
                {tab === 'mcp' && providers.length > 1 && (
                  <select
                    aria-label="MCP 来源"
                    value={provider}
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
                {inventory.length} 项<span className="fill" />
                {inventory.filter((s) => s.enabled).length} 可用
              </div>
              <div
                id="vault-results"
                className="scroll vaultBody"
                key={filter + query + tab}
                onScroll={() => place(undefined)}
              >
                {skills.error && tab === 'skills' && <p className="warn">{skills.error}</p>}
                {gear.error && <p className="warn">{gear.error}</p>}
                {list.error && <p className="warn">{list.error}</p>}
                {tab === 'skills' && !skills.data && !skills.error && <small>正在加载该智能体的技能…</small>}
                <div className="inventory">
                  {inventory.slice(0, limit).map((t, n) => {
                    const { Icon, color } = motif(t)
                    return (
                      <button
                        key={t.source + t.id + n}
                        id={'gear-' + n}
                        onMouseMove={() => {
                          if (cursor && cursor !== 'gear-' + n) setCursor('')
                        }}
                        onFocus={(e) => {
                          if (t.source === 'mcp') hoverSkill(t, e.currentTarget)
                          else focus(entryKey(t))
                        }}
                        onBlur={() => place(undefined)}
                        onMouseEnter={(e) => hoverSkill(t, e.currentTarget)}
                        onMouseLeave={() => place(undefined)}
                        onClick={(event) => {
                          focus(entryKey(t))
                          if (t.manual || t.source === 'mcp') {
                            place(undefined)
                            returnCell.current = event.currentTarget
                            openManual(t)
                          }
                        }}
                        aria-haspopup={t.manual || t.source === 'mcp' ? 'dialog' : undefined}
                        aria-describedby={entry === t ? 'gearDetail' : undefined}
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
                {!inventory.length && (
                  <Empty loading={!list.error && (!list.data || Boolean(src && !gear.data && !gear.error))}>
                    {src ? '没有匹配的能力' : '尚未找到可核对权限的会话'}
                  </Empty>
                )}
              </div>
              {entry && (
                <div
                  id="gearDetail"
                  className={'itemTip' + (tab === 'skills' ? ' withManual' : '')}
                  key={entryKey(entry)}
                >
                  {entry.manual && (
                    <button
                      className="openManual"
                      onClick={(event) => {
                        returnCell.current = event.currentTarget
                        openManual(entry)
                      }}
                    >
                      <BookOpen size={15} /> 阅读全文 <ArrowUpRight size={14} />
                    </button>
                  )}
                  <b>{entry.name}</b>
                  <small>
                    {entry.provider}　·　{entry.reason || (entry.enabled ? '可用' : '受限')}
                  </small>
                  <code>{entry.id}</code>
                  {excerpt && !floating ? (
                    <p className="skillExcerpt">
                      <em>SKILL.md</em>
                      {excerpt}
                    </p>
                  ) : (
                    <p>{entry.description || '网关未提供描述'}</p>
                  )}
                  {snippet.error && <small>{snippet.error}</small>}
                </div>
              )}
            </>
          )}
          {tab === 'relay' &&
            (!list.data ? (
              <Wait error={list.error} />
            ) : (
              <Relay {...p} records={sources} gear={gear} source={src} choose={useSession} />
            ))}
        </section>
      </div>
      {floating && peek && (
        <aside
          aria-hidden="true"
          className={'skillPopover' + (entry.source === 'mcp' ? ' mcpPeek' : '')}
          style={
            { left: peek.left, top: peek.top, '--tint': motif(entry).color || '#7deaff' } as CSSProperties
          }
        >
          <div className="popoverTitle">
            {entry.source === 'mcp' ? (
              <>
                <Network size={16} />
                MCP 工具<span>{entry.enabled ? '本会话可用' : '本会话受限'}</span>
              </>
            ) : (
              <>
                <BookOpen size={16} />
                SKILL.md<span>{entry.reason}</span>
              </>
            )}
          </div>
          <strong>{entry.name}</strong>
          {entry.source === 'mcp' && <code>{entry.id}</code>}
          <p>{entry.source === 'mcp' ? entry.description || '网关未提供工具说明' : excerpt}</p>
          <footer>
            <span className="crop">{entry.provider}</span>
            {entry.source === 'mcp' ? '点击查看详情' : '点击阅读全文'} <ArrowUpRight size={14} />
          </footer>
        </aside>
      )}
      {file && <FilePreview path={file} guide={id} close={() => read('')} />}
      {manual?.source === 'mcp' && (
        <Modal title="MCP 工具详情" variant="toolProfile" onClose={() => openManual(undefined)}>
          <div className="scroll">
            <small>
              <Network size={16} />
              {manual.provider} · {manual.enabled ? '当前会话可用' : '当前会话受限'}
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
