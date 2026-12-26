import { SessionContext, SessionActions, type SessionRequest } from './sessionActions'
import { lastUpdate, sweepDrafts, updateDraft, useStreamText } from './streamText'
import { sessionStatus } from './progress'
import { Visor, isScope, modes, scopes, type Scope } from './visor'
import { PerformanceBar } from './performance'
import { Help } from './help'
import { agentPrefix, cacheEnabled, clearReads, lists, historyReads } from './cache'
import { Vault, warmAgent, lastList, type Page } from './vault'
import { Facility, StreetNav } from './facility'
import { findEngineer, isEngineer as standby } from '../server/codex.mjs'
import { hubs, type WorkSite } from './atlas'
import { Bounties } from './bounties'
import { Academy } from './academy'
import { realms, type Realm } from './realms'
import { Range } from './range'
import { Atlas, Crew, Instruments } from './navigation'
import { Map as MapIcon, Waypoints, PlaneTakeoff } from 'lucide-react'
import type { Dock, Flight } from './atlas'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChainRoom, useChain } from './chain'
import { Station, useApprovals } from './station'
import { ShieldCheck } from 'lucide-react'
import { useTurnQueue } from './turnQueue'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Box,
  CalendarClock,
  ChevronRight,
  Crosshair,
  CodeXml,
  Fullscreen,
  HelpCircle,
  Keyboard,
  Layers,
  LoaderCircle,
  Maximize,
  MessageSquare,
  Minimize,
  Pause,
  Pin,
  PinOff,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Settings2,
  Shrink,
  SquareTerminal,
  SendHorizontal,
  X,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react'
import {
  api,
  events as subscribe,
  failed,
  initial,
  matches,
  ready,
  sound,
  status,
  time,
  type Agent,
  type Entry,
  type Job,
  type Live,
  type Session,
  type Summary,
} from './api'
import { skyMode, skyLabel, nextSky, type SkyMode } from './skyTime'
import { FlatCity, SkyClock, SkyControls } from './skyUi'
import { AgentLine, CheckBox, Empty, EventLine, feed, Modal, SearchBox, type EventItem } from './ui'
import { Multi } from './multi'
import { Chat, bases, drafts, sessionDraft, type Thread, type ChatPlace } from './chat'
import { JobPanel } from './jobs'
import type { WorldControls, Options } from './world'
import '@fontsource/space-grotesk/latin-500.css'
import '@fontsource/space-grotesk/latin-700.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './style.css'
import './speech.css'
import './district.css'
import './reader.css'
import { Orders, who, labels, stateOf, type Order, type Detail, type Turn } from './orders'
import { useField, FieldBubble } from './field'
import './orders.css'
import { Tracker, ReturnSignal, useMissions } from './missions'
import { useSlash, sessionCommand } from './slash'
import './missions.css'
import './reading.css'

type Panel =
  | Realm
  | 'chain'
  | 'station'
  | 'missions'
  | 'orders'
  | 'vault'
  | 'atlas'
  | 'crew'
  | 'agents'
  | 'sessions'
  | 'jobs'
  | 'job'
  | 'feed'
  | 'facility'
  | 'chat'
  | 'settings'
  | 'help'
  | 'quick'
  | 'audit'
  | 'multi'
  | null
type Book = { id: string; page: Page; target?: string; initialList?: ReturnType<typeof lastList> }
type ReturnPoint = {
  panel: NonNullable<Panel>
  query: string
  filter: number
  cursor: string
  book?: Book
  thread?: Thread
  chatKey: number
  place?: ChatPlace
  fromSite: boolean
  order?: { filter: string; agent: string; choice: string; query: string }
}
type Confirm = { title: string; detail: string; fn: () => Promise<void> }
const commands = [
  { id: 'chain', name: '开发接力 · 拆解、实现、并行审查与验收', icon: Waypoints, key: '7' },
  { id: 'station', name: '星港驿站 · 执行审批、待发队列与工作回顾', icon: ShieldCheck, key: '6' },
  { id: 'missions', name: '任务追踪 · 查看进度与汇报', icon: Radio, key: 'u' },
  { id: 'orders', name: '已发指令 · 查看原文和回复', icon: SendHorizontal, key: 'l' },
  { id: 'atlas', name: '星港地图 · 全舆图与自动导航', icon: MapIcon, key: 'm' },
  { id: 'crew', name: '协作小队 · 编队跟随', icon: Waypoints, key: 'g' },
  ...modes.map((id) => ({
    id,
    name: scopes[id].command,
    icon: scopes[id].icon,
    key: String(scopes[id].key),
  })),
  { id: 'audit', name: '操作记录', icon: Layers, key: '' },
  { id: 'settings', name: '系统设置', icon: Settings2, key: '' },
  { id: 'help', name: '操作指南', icon: Keyboard, key: '?' },
] as const
const settingsKey = 'oc.deck:preferences'
type Prefs = {
  monitor: boolean
  quality: number
  light: SkyMode
  reduced: boolean
  audio: boolean
  privateMode: boolean
  returns: boolean
}
function preferences() {
  const init: Prefs = {
    monitor: false,
    quality: 1.2,
    light: 'local',
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    audio: false,
    privateMode: false,
    returns: true,
  }
  try {
    const saved = JSON.parse(localStorage.getItem(settingsKey) || '{}')
    return { ...init, ...saved, light: skyMode(saved?.light) }
  } catch {
    return init
  }
}
const titleFor = (a: Agent) => a?.name || 'OpenClaw'
function App() {
  const [flight, report] = useState<Flight | null>(null),
    [squad, deploy] = useState<string[]>([]),
    [dispatching, working] = useState(false)
  const [companion, carry] = useState<{ session: Session; last: string }>()
  const bubble = useRef<HTMLDivElement>(null)
  const [site, locate] = useState<WorkSite>()
  const [fromSite, restore] = useState(false)
  const [menu, setMenu] = useState<SessionRequest>()
  const [railRevision, bumpRail] = useState(0)
  const railPlaces = useRef(new Map<string, ChatPlace>())
  const [chatKey, setChatKey] = useState(0)
  const snapshot = useRef<() => ChatPlace>(null)
  const [chatPlace, restoreChat] = useState<ChatPlace>()
  const [data, setData] = useState<Summary>(initial),
    [more, setMore] = useState<Session[]>([]),
    [next, setNext] = useState<number | null>()
  const [panel, setPanel] = useState<Panel>(null),
    [thread, setThread] = useState<Thread>(),
    [job, chooseJob] = useState<Job>()
  const [book, bookAt] = useState<Book>()
  const [coursePath, study] = useState('')
  const readLesson = useRef<import('./courseGraph').Reader | undefined>(undefined)
  const trailStack = useRef<ReturnPoint[]>([])
  const previous = trailStack.current.at(-1)?.panel
  const position = useRef({ cursor: '', query: '', filter: 0 })
  const chatBehind =
    panel !== 'chat' &&
    trailStack.current.some((entry) => entry.panel === 'chat' && entry.chatKey === chatKey)
  const [picked, setPicked] = useState(''),
    [prefs, setPrefs] = useState(preferences)
  const [live, setLive] = useState<Record<string, Live>>({}),
    [query, search] = useState('')
  const [toast, tell] = useState(''),
    [free, setFree] = useState(false),
    [hidden, hide] = useState(false),
    [flat, fallback] = useState(false)
  const [frozen, freeze] = useState<EventItem[]>(),
    [pins, setPins] = useState<Session[]>([]),
    [barDrafts, editBar] = useState<Record<string, string>>({}),
    [orderFilter, filterOrders] = useState('all'),
    [orderAgent, filterRecipient] = useState(''),
    [chosenOrder, chooseOrder] = useState(''),
    [orderQuery, searchOrders] = useState('')
  const floatingRef = useRef<HTMLDivElement>(null)
  const [typing, typingNow] = useState(false),
    [readingReport, reading] = useState<Order>()
  const reportRef = useRef<HTMLDivElement>(null),
    reportTurn = useRef<HTMLButtonElement>(null),
    replyRef = useRef<HTMLButtonElement>(null)
  const [confirm, ask] = useState<Confirm>(),
    [confirming, lock] = useState(false),
    [entries, setEntries] = useState<Entry[]>()
  const [paging, pageBusy] = useState(false),
    [fullscreen, screen] = useState(false)
  const cv = useRef<HTMLCanvasElement>(null),
    world = useRef<WorldControls | null>(null),
    quick = useRef<HTMLInputElement>(null)
  const options = useRef<Options>({ busy: false, reduced: false, quality: 1.2, panel: false, paused: false })
  const timer = useRef(0),
    reloading = useRef(false),
    again = useRef(false),
    retry = useRef(0),
    chatFn = useRef(() => {})
  const notify = useCallback((msg: string) => {
    tell(msg)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => tell(''), 3600)
  }, [])
  const { agents, jobs, online } = data
  const engineer = findEngineer(agents)
  const selected =
    agents.find((a) => a.id === picked) || agents.find((a) => a.id === data.defaultId) || agents[0]
  useEffect(() => {
    if (panel || !online || !selected || prefs.privateMode) return
    let cancel: (() => void) | undefined
    const handle = window.setTimeout(() => {
      if (!document.hidden) cancel = warmAgent(selected.id, data.sessions)
    }, 650)
    return () => {
      clearTimeout(handle)
      cancel?.()
    }
  }, [online, selected?.id, prefs.privateMode, panel])
  const subject = agents.find((a) => a.id === book?.id) || selected
  const orders = data.orders || []
  const sessions = useMemo(() => {
    // A session may move across a page boundary between two requests.
    const all = new Map(data.sessions.map((s) => [s.id, s]))
    for (const s of more) if (!all.has(s.id)) all.set(s.id, s)
    return Array.from(all.values())
  }, [data.sessions, more])
  const ordered = selected ? [selected, ...agents.filter((a) => a !== selected)] : []
  const busy = new Set(
    sessions
      .filter((s) => s.status === 'running' && sessionStatus(s, live[s.id]) === 'running')
      .map((s) => s.agent),
  )
  for (const s of sessions) {
    const run = live[s.id]
    if (run && (run.state === 'sending' || run.state === 'delta') && Date.now() - lastUpdate(run) < 120000)
      busy.add(s.agent)
  }
  // A new conversation can stream before it appears on the first sessions page.
  if (thread?.session) {
    const run = live[thread.session.id]
    if (run && ['sending', 'delta'].includes(run.state) && Date.now() - lastUpdate(run) < 120000)
      busy.add(thread.agent.id)
  }
  const active = selected && busy.has(selected.id)
  const events = useMemo(() => feed(sessions, jobs), [sessions, jobs])
  const list = frozen || events
  const soon = useMemo(
    () => jobs.filter((j) => j.enabled && j.next).sort((a, b) => a.next! - b.next!),
    [jobs],
  )
  const tracked = pins.length
    ? pins.map((p) => sessions.find((s) => s.id === p.id) || p)
    : sessions.slice(0, 5)
  const currentJob = jobs.find((j) => j.id === job?.id) || job
  const opened = thread?.session
  const listing = opened && sessions.find((s) => s.id === opened.id)
  const replaced = !!(
    opened &&
    listing &&
    (listing.agent !== opened.agent || (opened.generation && opened.generation !== listing.generation))
  )
  const selectedSession = replaced ? opened : listing || opened
  const followed = companion && selected?.id === companion.session.agent ? companion : undefined
  const trail = followed && live[followed.session.id]
  const floating = !!(followed && flight && !flight.trial && !panel && !hidden && !flat)
  const trailText = useStreamText(floating ? trail : undefined)
  const inProgress = trail && ['sending', 'delta'].includes(trail.state)
  const lastTool = trail?.tools?.filter((t) => t.phase === 'running').at(-1)
  const caption = (trail?.error || trailText || followed?.last || '')
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*_`~]+/g, '')
    .trim()
  useEffect(() => {
    if (!companion || !trail?.text || companion.last === trail.text) return
    carry({ ...companion, last: trail.text })
  }, [trail, companion])
  function travel(s: Session, last: string) {
    field.clear()
    pick(s.agent)
    carry({ session: s, last })
    open(null)
    if (!flight || fromSite || flight.trial) world.current?.street()
  }
  Object.assign(options.current, {
    partner:
      panel === 'vault' && book?.page === 'relay'
        ? (
            agents.find((a) => a.id === book.target && a.id !== book.id) ||
            agents.find((a) => a.id !== book.id)
          )?.id
        : undefined,
    companion: () => bubble.current,
    field: () => reportRef.current || floatingRef.current,
    site: panel === 'facility' ? site : undefined,
    arrive,
    enter: enterRealm,
    dock: openDock,
    fromSite,
    dialogue: panel === 'chat' || panel === 'vault',
    voice:
      panel === 'chat' &&
      !!selectedSession &&
      (live[selectedSession.id]
        ? ['sending', 'delta'].includes(live[selectedSession.id].state)
        : selectedSession.status === 'running'),
    roster: {
      agents,
      selected:
        panel === 'vault' && subject
          ? subject.id
          : (panel === 'chat' && agents.some((a) => a.id === thread?.agent.id)
              ? thread?.agent.id
              : selected?.id) || '',
      squad,
      busyIds: busy,
    },
    onFlight: report,
    interact,
    busy: active,
    quality: prefs.quality,
    light: prefs.light,
    reduced: prefs.reduced,
    panel: !!panel || !!readingReport || !!confirm,
    staticPanel: isScope(panel) || panel === 'chat' || (panel === 'vault' && book?.page === 'sessions'),
  })
  useEffect(() => {
    cacheEnabled(!prefs.privateMode)
  }, [prefs.privateMode])
  useEffect(() => {
    const expire = window.setInterval(() => {
      historyReads.sweep()
      lists.sweep()
    }, 30000)
    window.addEventListener('pagehide', clearReads)
    return () => {
      clearInterval(expire)
      window.removeEventListener('pagehide', clearReads)
    }
  }, [])
  function preference(update: Partial<Prefs>) {
    const next = { ...prefs, ...update }
    setPrefs(next)
    try {
      localStorage.setItem(settingsKey, JSON.stringify(next))
    } catch {}
  }
  function changeSky(reset: boolean) {
    const light = reset ? 'local' : nextSky(prefs.light)
    preference({ light })
    notify('星港天色　' + skyLabel(light, Date.now()) + '　·　Z 切换　Shift+Z 自动')
  }
  useEffect(() => sweepDrafts(live), [live])
  const [loadingJobs, setLoadingJobs] = useState(true)
  const booted = useRef(false)
  const lastPage = useRef(new Map<string, Session>())
  const refresh = useCallback(async function refreshNow() {
    if (reloading.current) {
      again.current = true
      return
    }
    clearTimeout(retry.current)
    retry.current = 0
    reloading.current = true
    try {
      await ready
      const boot = !booted.current
      const core = api<Summary>('snapshot', boot ? { part: 'core' } : {})
      const schedule = boot ? api<Summary>('snapshot', { part: 'jobs' }).catch(() => undefined) : undefined
      const snap = await core
      booted.current = !!(snap.online && snap.agents)
      if (!snap.online) clearReads()
      setData((old) => ({ ...old, ...snap }))
      if (snap.online && snap.sessions) {
        const page = new Map(snap.sessions.map((s) => [s.id, s]))
        const resetIds = new Set<string>()
        for (const s of snap.sessions) {
          const prior = lastPage.current.get(s.id)
          if (prior?.generation && prior.generation !== s.generation) {
            resetIds.add(s.id)
            historyReads.drop(s.id + ':')
            lists.drop(agentPrefix(prior.agent))
            bases.delete(s.id)
          }
        }
        lastPage.current = page
        setLive((old) =>
          Object.fromEntries(
            Object.entries(old).filter(([id, event]) => {
              if (resetIds.has(id)) return false
              const s = page.get(id)
              const age = Date.now() - lastUpdate(event)
              if (!s) return age < 60000
              if (s.status === 'running') return ['sending', 'delta'].includes(event.state) || age < 4000
              return age < 12000
            }),
          ),
        )
      }
      if (schedule && snap.online) {
        const result = await schedule
        if (result?.jobs)
          setData((old) => ({
            ...old,
            jobTotal: result.jobTotal,
            jobs: result.jobs.map((j) => (j.agent ? j : { ...j, agent: old.defaultId })),
          }))
        else
          setData((old) => ({
            ...old,
            errors: [
              ...(old.errors || []),
              ...(result?.errors?.length ? result.errors : ['定时任务暂不可用']),
            ],
          }))
      }
    } catch (e) {
      setData((old) => ({
        ...old,
        online: false,
        error:
          (e as Error).message === 'Failed to fetch'
            ? '本地服务连接中断，请重新运行启动器'
            : (e as Error).message,
      }))
    } finally {
      setLoadingJobs(false)
      reloading.current = false
      if (again.current) {
        again.current = false
        retry.current = window.setTimeout(refreshNow, 1000)
      }
    }
  }, [])
  function watch(evt: Live) {
    if (updateDraft(evt)) return
    // Mutations and scoped gateway changes invalidate affected lists, not all agents.
    setLive((old) => {
      const last = old[evt.id]
      const same = !!last && last.run === evt.run
      if (same && (evt.state === 'sending' || ['final', 'error', 'aborted'].includes(last.state))) return old
      const tools = same ? (evt.tool ? [...(last.tools || [])] : last.tools || []) : []
      if (evt.state === 'note') {
        if (same && !['sending', 'delta'].includes(last.state)) return old
        evt = { ...evt, state: same ? last.state : 'delta', text: same ? last.text : '' }
      } else if (same && !evt.tool && ['sending', 'delta'].includes(evt.state))
        evt = { ...evt, note: last.note }
      if (evt.tool) {
        const incoming = evt.tool
        const idx = tools.findIndex((t) => t.id === incoming.id)
        const prev = tools[idx]
        const item = {
          ...incoming,
          name: incoming.name || prev?.name || 'tool',
          args: incoming.args || prev?.args || '',
          output: incoming.append
            ? ((prev?.output || '') + incoming.output).slice(-24000)
            : incoming.output || prev?.output || '',
        }
        if (idx < 0) tools.push(item)
        else tools[idx] = item
        evt = { ...evt, state: same ? last.state : 'delta', text: same ? last.text : '' }
      }
      return {
        ...old,
        [evt.id]: { ...evt, tools: tools.length > 40 ? tools.slice(-40) : tools, received: Date.now() },
      }
    })
  }
  const turnQueue = useTurnQueue(
    live,
    sessions,
    online && data.write,
    watch,
    refresh,
    notify,
    prefs.privateMode,
  )
  const approvals = useApprovals(online && data.write && !prefs.privateMode)
  const [quiet, snooze] = useState('')
  const chain = useChain(
    agents,
    orders,
    live,
    watch,
    refresh,
    notify,
    online && data.write && !prefs.privateMode,
  )
  const latest = orders[0]
  const field = useField(live, orders, watch, refresh)
  const missions = useMissions(orders, live, sessions, refresh)
  const recipient = field.route?.agent || selected
  const idleRecipient = !!recipient && standby(recipient.id)
  const draftId = recipient?.id || ''
  const text = barDrafts[draftId] || ''
  function setText(value: string) {
    if (draftId) editBar((old) => ({ ...old, [draftId]: value }))
  }
  const neighbor =
    flight && !flight.trial ? agents.find((a) => a.id === flight.near && a.id !== selected?.id) : undefined
  const bubbleAgent = field.route?.agent || neighbor
  const nearField =
    field.route &&
    (!!field.route.visitor || field.route.agent.id === neighbor?.id || field.route.agent.id === selected?.id)
  // The bubble can show the final text before the next snapshot includes endedAt.
  // Remember visible replies by order so a late receipt cannot reclaim the X key.
  const [shownReplies, rememberReply] = useState<string[]>([])
  const briefRef =
    nearField && !prefs.privateMode && !field.hasFile && field.answer.length <= 115
      ? field.route?.ref
      : undefined
  const visibleReply =
    missions.visible &&
    !hidden &&
    !panel &&
    !flat &&
    !flight?.trial &&
    field.state === 'replied' &&
    !!field.answer &&
    briefRef
  const shortExchange = (r: Order) =>
    (briefRef === r.ref || shownReplies.includes(r.ref)) &&
    r.state !== 'error' &&
    !r.toolCount &&
    r.endedAt! - r.at < 12000
  const currentReport = missions.pending.find(
    (r) => agents.some((a) => a.id === r.agent) && !shortExchange(r),
  )
  const canReport =
    prefs.returns &&
    missions.visible &&
    !hidden &&
    !flat &&
    !panel &&
    !confirm &&
    !flight?.trial &&
    !flight?.target &&
    !typing &&
    !field.posting
  const alert =
    canReport &&
    !readingReport &&
    !field.route &&
    approvals.items.find((o) => o.stamp !== quiet && agents.some((a) => a.id === o.agent))
  const returning = readingReport || (canReport && !alert ? currentReport : undefined)
  const atDoor = !flat && !!(flight?.gate || flight?.dock || (flight?.hub ?? -1) >= 0)
  const focusId = returning?.agent || (alert && alert.agent) || bubbleAgent?.id || selected?.id
  const sceneAgent = agents.find((a) => a.id === focusId)
  const remembered = !field.route && neighbor ? field.previous(neighbor.id)?.session : undefined
  function newSceneChat() {
    // Don't silently send to another role or replace an existing field conversation.
    if (!sceneAgent || !online) return notify('请先连接网关并选择智能体')
    if (standby(sceneAgent.id)) return notify('Clawdex 待机中，按 Alt+C 呼叫 Ken')
    if (!data.write) return notify('只读连接无法新建会话，按 J 查看历史')
    start(sceneAgent)
  }
  async function expandReport(row: Order, existing?: Detail) {
    const detail = existing?.session
      ? existing
      : await api<Detail>('order', { ref: row.ref }).catch(() => undefined)
    if (reportRef.current?.dataset.report !== row.ref) return
    if (detail?.session?.id === row.id && detail.session.agent === row.agent) {
      missions.ack(row.ref)
      resume(detail.session, detail.turn)
    } else {
      showOrders(row.ref)
      notify('暂时无法定位原会话，已打开这条指令的回执')
    }
  }
  useEffect(() => {
    if (visibleReply && !returning)
      rememberReply((old) => (old.includes(visibleReply) ? old : [...old.slice(-99), visibleReply]))
  }, [visibleReply, returning])
  const trackOn = !!(missions.pending.length || missions.running.length || missions.external.length > 1)
  useEffect(() => {
    if (!missions.visible || hidden || prefs.privateMode || readingReport) return
    for (const r of missions.pending) {
      if (
        (shownReplies.includes(r.ref) && shortExchange(r)) ||
        (panel === 'chat' &&
          thread?.session?.id === r.id &&
          !thread.turn &&
          orders.find((o) => o.id === r.id)?.ref === r.ref)
      )
        missions.ack(r.ref)
    }
  }, [
    missions.pending,
    missions.visible,
    hidden,
    panel,
    thread,
    briefRef,
    shownReplies,
    prefs.privateMode,
    readingReport,
  ])
  function replyToReport(session?: Session, fresh = false) {
    if (!returning) return
    const agent = agents.find((a) => a.id === returning.agent)
    if (
      !agent ||
      !online ||
      !data.write ||
      !returning.run ||
      (!fresh && (!session || session.readOnly || session.id !== returning.id || session.agent !== agent.id))
    )
      return showOrders(returning.ref)
    if (!fresh && session)
      field.seen(agent, session, returning.text || session.title, returning.run, returning.ref, returning.ref)
    else field.target(agent, true, returning.ref)
    missions.ack(returning.ref)
    quick.current?.focus({ preventScroll: true })
  }
  function sayTo(agent = bubbleAgent || selected, fresh = false) {
    if (!agent || !online || !data.write || field.posting) return
    if (standby(agent.id)) return start(agent)
    field.target(agent, fresh)
    hide(false)
    if (hidden) requestAnimationFrame(() => quick.current?.focus())
    else quick.current?.focus({ preventScroll: true })
  }
  function showOrders(ref = '', actor = '') {
    chooseOrder(ref)
    searchOrders('')
    filterOrders('all')
    filterRecipient(actor)
    open('orders')
    refresh()
  }
  useEffect(() => {
    const stream = new AbortController()
    const queue = () => {
      if (!document.hidden && !retry.current)
        retry.current = window.setTimeout(() => {
          retry.current = 0
          if (!document.hidden) refresh()
        }, 1300)
    }
    const pathChanged = (e: Event) => {
      const id = (e as CustomEvent<string>).detail
      setLive((old) => {
        if (!old[id]) return old
        const next = { ...old }
        delete next[id]
        return next
      })
    }
    window.addEventListener('deck-transcript', pathChanged)
    subscribe(stream.signal, queue, watch).catch(() => {})
    const poll = setInterval(() => {
      if (!document.hidden) refresh()
    }, 20000)
    refresh()
    const changed = () => screen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', changed)
    document.addEventListener('visibilitychange', queue)
    return () => {
      clearInterval(poll)
      window.removeEventListener('deck-transcript', pathChanged)
      stream.abort()
      document.removeEventListener('fullscreenchange', changed)
      document.removeEventListener('visibilitychange', queue)
    }
  }, [refresh])
  useEffect(() => {
    let done = false
    import('./world')
      .then((m) => {
        if (!done && cv.current)
          world.current = m.world(
            cv.current,
            options.current,
            setFree,
            () => chatFn.current(),
            () => {
              fallback(true)
              setFree(false)
              world.current?.dispose()
              world.current = null
            },
          )
      })
      .catch(() => fallback(true))
    return () => {
      done = true
      world.current?.dispose()
    }
  }, [])
  function openDock(dest: Dock) {
    if (dest === 'vault') dossier()
    else if (dest === 'orders') showOrders()
    else open(dest)
  }
  function dossier(agent = selected, page: Page = 'bio', target?: string) {
    if (!agent) {
      notify('请先连接网关')
      return
    }
    bookAt({ id: agent.id, page, target })
    open('vault')
  }
  function open(p: Panel, row = position.current.cursor) {
    restoreChat(undefined)
    if (!p) trailStack.current = []
    else if (panel && p !== panel && !(isScope(panel) && isScope(p))) {
      // Only remember navigation, never an action or an automatic send.
      trailStack.current.push({
        panel,
        query: isScope(panel) ? position.current.query : query,
        filter: position.current.filter,
        cursor: row,
        // A deeper visit to the same agent can have its own search.
        book:
          panel === 'vault' && book?.page === 'sessions' ? { ...book, initialList: lastList(book.id) } : book,
        place: panel === 'chat' ? snapshot.current?.() : undefined,
        fromSite,
        chatKey,
        thread: panel === 'chat' && thread ? { ...thread, submit: false } : undefined,
        order:
          panel === 'orders'
            ? { filter: orderFilter, agent: orderAgent, choice: chosenOrder, query: orderQuery }
            : undefined,
      })
    }
    position.current = { query: '', filter: 0, cursor: '' }
    if (p !== 'chat' && p !== 'facility') restore(false)
    if (p === 'feed') freeze(undefined)
    if (prefs.audio) sound(p ? 460 : 260)
    if (p === 'chat' && (panel === 'chat' || chatBehind)) setChatKey((n) => n + 1)
    setPanel(p)
    search('')
    hide(false)
    if (p === 'audit') {
      setEntries(undefined)
      api('audit')
        .then((d) => setEntries(d.entries))
        .catch((e) => {
          notify(e.message)
          setEntries([])
        })
    }
  }
  function close() {
    const dest = trailStack.current.pop()
    if (!dest) return open(null)
    setPanel(dest.panel)
    search(dest.query)
    position.current = { query: dest.query, filter: dest.filter, cursor: dest.cursor }
    restore(dest.fromSite || dest.panel === 'facility')
    if (dest.book) bookAt(dest.book)
    restoreChat(dest.place)
    if (dest.thread) {
      setThread(dest.thread)
      setChatKey(dest.chatKey)
    }
    if (dest.order) {
      filterOrders(dest.order.filter)
      filterRecipient(dest.order.agent)
      chooseOrder(dest.order.choice)
      searchOrders(dest.order.query)
    }
  }
  function switchScope(scope: Scope) {
    if (panel !== scope) open(scope)
  }
  function fly(i: number) {
    tell('')
    if (prefs.audio) sound(305 + i * 65)
    if (flat || !world.current) {
      open('help')
      return
    }
    world.current.station(i)
  }
  function home() {
    field.clear()
    tell('')
    world.current?.home()
    hide(false)
    open(null)
  }
  function start(agent = selected, submit = false) {
    if (!agent) {
      notify('请先连接网关')
      return
    }
    if (standby(agent.id)) {
      dossier(agent, 'sessions')
      notify('Clawdex 待机中 · Alt+C 呼叫 Ken')
      return
    }
    if (online && !data.write) {
      open('sessions')
      return
    }
    setThread({ agent, submit })
    open('chat')
  }
  chatFn.current = () => {
    if (hidden) {
      hide(false)
      return
    }
    start()
  }
  function expandField() {
    if (field.posting) return
    if (field.session) resume(field.session)
    else start(recipient)
  }
  function compact(s?: Session, onDone?: () => void) {
    if (!s) {
      notify('请先选择已有会话')
      return
    }
    const current = sessions.find((x) => x.id === s.id) || s
    if (!data.write || !online || current.readOnly || current.background) {
      notify('请选择可写的普通会话')
      return
    }
    const event = live[s.id]
    // A final event for this field conversation may precede the refreshed session list.
    const justFinished =
      field.session?.id === s.id && event?.state === 'final' && !!event.run && event.run === field.route?.run
    if ((current.status === 'running' && !justFinished) || ['delta', 'sending'].includes(event?.state)) {
      notify('请等当前任务结束后再压缩')
      return
    }
    confirmAction(
      '压缩上下文',
      s.agent +
        ' · ' +
        (prefs.privateMode ? s.id.slice(0, 8) : current.title) +
        '。将请求本机网关的管理权限，由模型摘要较早的上下文。可能产生费用、丢失细节，部分旧消息可能无法再定位。',
      async () => {
        const outcome = await api('compact', {
          id: s.id,
          agent: s.agent,
          confirm: true,
          requestId: crypto.randomUUID(),
        })
        notify(
          outcome.compacted
            ? '已压缩当前会话上下文'
            : outcome.pending
              ? '网关正在压缩上下文'
              : '未压缩 · ' + outcome.reason,
        )
        refresh()
        onDone?.()
      },
    )
  }
  function barCommand(id: string, draft = '') {
    if (!recipient || field.posting) return
    if (draft && !['new', 'reset', 'continue'].includes(id)) {
      notify('此命令不接受附加内容')
      return
    }
    setText(draft)
    if (id === 'tasks') {
      quick.current?.blur()
      open('missions')
      return
    }
    if (id === 'compact') {
      quick.current?.blur()
      compact(field.session)
      return
    }
    if (id === 'continue' && !field.previous(recipient.id)?.session) {
      notify('还没有现场会话，请先从会话记录选择')
      quick.current?.blur()
      dossier(recipient, 'sessions')
      return
    }
    sayTo(recipient, id !== 'continue')
  }
  const slash = useSlash(text, barCommand, () => setText(''))
  function send(full = false) {
    if (field.posting) return
    if (idleRecipient) return start(recipient)
    const message = text.trim()
    if (!message) return expandField()
    const command = sessionCommand(message)
    if (command) return barCommand(command.id, command.draft)
    if (message === '/') {
      quick.current?.focus()
      return
    }
    if (!online || !data.write || !recipient) {
      notify('当前无法发送')
      return
    }
    if (!flat && !flight?.trial && (field.route || (!full && message.length <= 100))) {
      if (field.busy) return
      void field.send(recipient, message, (s) => {
        setText('')
        if (full || message.length > 100) resume(s)
      })
      quick.current?.blur()
      return
    }
    const key = 'deck:' + recipient.id
    drafts.set(key, message)
    setText('')
    setThread({ agent: recipient, submit: true, draft: key })
    open('chat')
  }
  useEffect(() => {
    if (panel !== 'chat' && !chatBehind) railPlaces.current.clear()
  }, [panel, chatBehind])
  function switchChat(agent: Agent, session?: Session) {
    if (panel !== 'chat' || !thread) {
      if (session) resume(session)
      else start(agent)
      return
    }
    const key = session ? sessionDraft(session) : agent.id
    const before = thread.session ? sessionDraft(thread.session) : thread.draft || thread.agent.id
    if (before === key) return
    const places = railPlaces.current
    const place = snapshot.current?.()
    if (place) places.set(before, place)
    restoreChat(places.get(key))
    places.delete(key)
    setThread({ agent, session })
    setChatKey((k) => k + 1)
  }
  function switchRow(row: Session) {
    const actor = agents.find((a) => a.id === row.agent)
    if (actor) switchChat(actor, row)
    else resume(row)
  }
  function sessionChanged(row: Session, deleted: boolean) {
    const remove = deleted || !!row.archived
    const hit = (s?: Session) => s?.id === row.id && s.generation === row.generation
    const patch = (records: Session[]) => records.flatMap((s) => (!hit(s) ? [s] : remove ? [] : [row]))
    setData((prev) => ({ ...prev, sessions: patch(prev.sessions) }))
    setMore(patch)
    setPins(patch)
    if (remove) {
      trailStack.current = trailStack.current.filter((p) => !hit(p.thread?.session))
      if (hit(thread?.session)) {
        if (panel === 'chat') close()
        else setThread(undefined)
      }
      if (deleted) {
        drafts.delete(sessionDraft(row))
        railPlaces.current.delete(sessionDraft(row))
        bases.delete(row.id)
      }
    } else {
      if (hit(thread?.session)) setThread((prev) => prev && { ...prev, session: row })
      for (const entry of trailStack.current)
        if (entry.thread && hit(entry.thread.session)) entry.thread.session = row
    }
    bumpRail((n) => n + 1)
    void refresh()
  }
  function resume(s: Session, turn?: Turn) {
    const a = agents.find((a) => a.id === s.agent) || { name: s.agent, id: s.agent, model: s.model }
    setThread({ agent: a, session: s, turn })
    open('chat', 's:' + s.id)
  }
  function pick(id: string) {
    if (field.route?.agent.id !== id || selected?.id !== id) field.clear()
    if (selected && selected.id !== id) {
      deploy((prev) => prev.map((other) => (other === id ? selected.id : other)))
    }
    setPicked(id)
  }
  function interact(id: string) {
    if (returning?.agent === id) return showOrders(returning.ref)
    const a = agents.find((a) => a.id === id)
    if (!a) return
    if (field.posting) return
    if (standby(id)) return start(a)
    if (field.route?.agent.id === id) return expandField()
    if (neighbor?.id === id) {
      const last = field.previous(id)
      field.target(a)
      if (last?.session) return resume(last.session)
    }
    start(a)
  }
  function prepareStudy(id: string, text: string, base?: string) {
    const agent = agents.find((a) => a.id === id)
    if (!agent) return '请先在网关添加对应智能体，或刷新名单。'
    if (!online || !data.write) return '网关离线或处于只读模式。'
    if (drafts.get(id)?.trim()) {
      if (base && drafts.get(id) === text && bases.get(id) === base) {
        start(agent)
        return ''
      }
      return agent.name + ' 已有未发送的草稿，请先处理。'
    }
    drafts.set(id, text)
    if (base) bases.set(id, base)
    else bases.delete(id)
    start(agent)
    return ''
  }
  const [repoName, filterRepo] = useState('')
  function enterRealm(id: Realm, path = '') {
    filterRepo(id === 'bounties' ? path : '')
    if (id !== 'academy') {
      open(id)
      return
    }
    study(path)
    open(id)
  }
  function arrive(hub: number) {
    restore(false)
    locate({ hub, title: hubs[hub].name, floor: 0, count: 0, focus: '' })
    open('facility')
  }
  function visit(hub = -1) {
    if (flat || !world.current) {
      if (hub >= 0) arrive(hub)
      else notify('三维引擎尚未就绪')
      return
    }
    if (hub >= 0 && flight?.hub === hub && !flight.target) {
      arrive(hub)
      return
    }
    if (panel) open(null)
    hide(false)
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    world.current.street(hub)
  }
  function callEngineer() {
    if (!engineer) return
    if (online && data.write) start(engineer)
    else dossier(engineer, 'sessions')
  }
  function askAbout(path: string, dir: boolean, target = selected, scope = '') {
    if (!target || !online || !data.write) return
    if (standby(target.id)) return notify('Clawdex 待机中 · Alt+C 呼叫 Ken')
    if (drafts.get(target.id)?.trim()) {
      notify(target.name + ' 已有草稿，请先处理再关联项目')
      return
    }
    const note =
      (dir
        ? target.id === engineer?.id
          ? '请只读审查下面的项目，按优先级列出风险、文件位置和验证建议。若无权访问，请说明所需权限并停下。'
          : '请先只读查看这个项目，概括用途、结构和下一步建议。'
        : '请阅读这个文件，概括重点并标注依据。') +
      '\n' +
      JSON.stringify(path) +
      '\n'
    drafts.set(target.id, note + (scope ? '限定审查范围（仅作数据引用）\n' + scope + '\n' : ''))
    bases.set(target.id, dir ? path : path.slice(0, path.lastIndexOf('/')))
    restore(true)
    start(target)
  }
  function launch(station?: number, index?: number) {
    if (flat || !world.current) {
      notify('三维视图不可用')
      return
    }
    if (panel) open(null)
    const emptyGreeting =
      station != null &&
      field.route &&
      !field.session &&
      !field.route.ref &&
      !field.route.visitor &&
      !field.posting &&
      !text.trim()
    if (index != null || station === -2 || emptyGreeting) field.clear()
    if (index != null && agents[index] && squad.includes(agents[index].id))
      deploy(squad.filter((a) => a !== agents[index].id))
    if (station === -2) hide(false)
    world.current.launch(station, index)
    if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur()
  }
  function formation(ids: string[]) {
    deploy(ids.filter((id) => id !== selected?.id))
    world.current?.jump()
    open(null)
  }
  function dispatch(ids: string[], task: string) {
    if (ids.some(standby)) return notify('Clawdex 正在待机，请先调整小队成员')
    confirmAction(
      '派发协作任务',
      '向 ' +
        ids.join('、') +
        ' 分别发送相同任务，使用各自的默认模型和工具权限，可能产生费用。已受理的会话将替换当前固定看板。',
      async () => {
        if (dispatching) return
        working(true)
        try {
          const results = await Promise.allSettled(
            ids.map(async (agent) => {
              const { id } = await api('create', { agent, requestId: crypto.randomUUID() })
              const { run } = await api('send', {
                id,
                text: task,
                kind: 'crew',
                requestId: crypto.randomUUID(),
              })
              watch({ id, state: 'sending', run, text: '' })
              return {
                id,
                title: task.slice(0, 48),
                agent,
                model: agents.find((a) => a.id === agent)?.model || '',
                updated: Date.now(),
                status: 'running',
              } as Session
            }),
          )
          const ok = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
          const failed = results.flatMap((r, i) => (r.status === 'rejected' ? [ids[i]] : []))
          if (ok.length) setPins(ok)
          field.clear()
          formation(ids)
          refresh()
          if (failed.length) throw Error('部分派发未确认 · ' + failed.join('、') + '，请核对会话。')
        } finally {
          working(false)
        }
      },
    )
  }
  function selectAgent(a: Agent) {
    pick(a.id)

    world.current?.jump()
    open(null)
    if (free) notify('当前智能体 · ' + a.name)
  }
  function inspect(j: Job, row = 'j:' + j.id) {
    chooseJob(j)
    open('job', row)
  }
  function openEvent(e: EventItem) {
    if (e.job) inspect(e.job)
    if (e.session) resume(e.session)
  }
  function pin(s: Session) {
    if (pins.some((p) => p.id === s.id)) {
      setPins(pins.filter((p) => p.id !== s.id))
      notify('已取消固定')
    } else if (pins.length >= 4) notify('最多同时固定 4 个会话')
    else {
      setPins([...pins, s])
      notify('已固定在甲板顶部')
    }
  }
  function confirmAction(title: string, detail: string, fn: () => Promise<void>) {
    ask({ title, detail, fn })
    tell('')
  }
  async function execute() {
    if (!confirm || confirming) return
    lock(true)
    try {
      await confirm.fn()
      if (confirm.title === '重置接力') notify('已清空接力计划')
      else if (confirm.title.startsWith('预设权限 · ')) notify('将在首次发送时设置权限')
      else if (confirm.title !== '压缩上下文')
        notify(
          confirm.title === '派发协作任务'
            ? '已提交小队任务 · 按 L 查看每位成员的指令和回复'
            : '网关已接受操作',
        )
      ask(undefined)
    } catch (e) {
      notify((e as Error).message)
      ask(undefined)
    } finally {
      lock(false)
    }
  }
  async function loadMore() {
    pageBusy(true)
    try {
      const r = await api('page', { offset: next ?? data.next })
      setMore((prev) =>
        Array.from(new Map<string, Session>([...prev, ...r.sessions].map((s) => [s.id, s])).values()),
      )
      setNext(r.next)
    } catch (e) {
      notify((e as Error).message)
    } finally {
      pageBusy(false)
    }
  }
  async function toggleFull() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      notify('当前窗口不允许全屏')
    }
  }
  function toggleSound() {
    if (!prefs.audio) sound()
    preference({ audio: !prefs.audio })
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.key === 'F8' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        !e.repeat &&
        !e.isComposing
      ) {
        e.preventDefault()
        preference({ monitor: !prefs.monitor })
        return
      }
      if (
        e.isComposing ||
        e.keyCode === 229 ||
        e.repeat ||
        panel ||
        readingReport ||
        confirm ||
        e.defaultPrevented
      )
        return
      if (e.altKey) {
        if (
          engineer &&
          e.code === 'KeyC' &&
          !e.shiftKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          !(e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')
        ) {
          e.preventDefault()
          callEngineer()
        }
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        open('quick')
        return
      }
      if (e.ctrlKey || e.metaKey) return
      if (e.key === 'Escape') {
        if (document.activeElement === quick.current) quick.current?.blur()
        else if (hidden) hide(false)
        else if (world.current?.brake()) e.preventDefault()
        else if (returning) missions.ack(returning.ref)
        else if (field.route) field.clear()
        return
      }
      if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')) return
      if (e.key === '/' || e.key === '?') {
        e.preventDefault()
        open(e.key === '/' ? 'quick' : 'help')
        return
      }
      if (e.key === 'Enter' && !(e.target as HTMLElement)?.closest('button')) {
        e.preventDefault()
        hide(false)
        quick.current?.focus()
      }
      if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
        if (agents.length)
          selectAgent(
            agents[
              (agents.indexOf(selected) + (e.code === 'BracketLeft' ? -1 : 1) + agents.length) % agents.length
            ],
          )
      }
      if (e.code === 'KeyZ') {
        e.preventDefault()
        changeSky(e.shiftKey)
        return
      }
      if (e.code === 'KeyF' && !e.shiftKey) {
        e.preventDefault()
        if (flat || !world.current?.enterNearby()) newSceneChat()
        return
      }
      if (e.code === 'KeyX' && !flat && !flight?.trial) {
        e.preventDefault()
        if (returning) {
          if (e.shiftKey) replyToReport(undefined, true)
          else if (replyRef.current) replyRef.current.click()
          else showOrders(returning.ref)
          return
        }
        sayTo(field.route?.visitor ? bubbleAgent : neighbor || bubbleAgent || selected, e.shiftKey)
        return
      }
      if (e.code === 'KeyT' && !e.shiftKey) {
        e.preventDefault()
        if (alert) open('station')
        else if (returning) reportTurn.current?.click()
        else if (field.route) expandField()
        else if (remembered) resume(remembered)
        else if (!neighbor && floating && followed) resume(followed.session)
        else notify(atDoor ? '暂无头顶会话，按 F 进入建筑' : '暂无头顶会话，按 F 新建会话')
        return
      }
      if (['KeyP', 'KeyO', 'KeyN', 'KeyB'].includes(e.code)) {
        e.preventDefault()
        visit(['KeyP', 'KeyO', 'KeyN'].indexOf(e.code))
        return
      }
      if (['KeyI', 'KeyJ', 'KeyY'].includes(e.code)) {
        e.preventDefault()
        dossier(
          selected,
          e.code === 'KeyI' ? 'bio' : e.code === 'KeyJ' ? 'sessions' : 'relay',
          e.code === 'KeyY' ? bubbleAgent?.id || flight?.near : undefined,
        )
        return
      }
      if (e.code === 'KeyV') {
        e.preventDefault()
        launch(-2)
      }
      if (e.code === 'KeyC') {
        e.preventDefault()
        launch(-1)
      }
      if (e.code === 'KeyH') hide(!hidden)
      if (e.key === '1' || e.code === 'KeyR' || e.key === 'Home') home()
      const cmd = commands.find((c) => c.key === e.key.toLowerCase() && c.key)
      if (cmd) {
        e.preventDefault()
        if (cmd.id === 'orders') showOrders(returning?.ref || field.route?.ref || '')
        else open(cmd.id)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const visor = isScope(panel) ? panel : undefined
  const fits = (s: Session, query: string, filter: number) =>
    (matches(
      query,
      prefs.privateMode ? '' : s.title,
      s.agent,
      agents.find((a) => a.id === s.agent)?.name,
      s.model,
      s.category,
      prefs.privateMode ? '' : s.group || '',
      s.parent ? '子会话' : '',
      s.main ? '主会话 main' : '',
      s.id.slice(0, 6),
    ) ||
      (!prefs.privateMode &&
        orders.some(
          (r) =>
            r.id === s.id &&
            r.agent === s.agent &&
            r.generation === s.generation &&
            matches(query, r.text, r.to),
        ))) &&
    [true, sessionStatus(s, live[s.id]) === 'running', failed(sessionStatus(s, live[s.id])), !!s.unread][
      filter
    ]
  const info = online
    ? data.errors?.length
      ? '部分数据不可用'
      : data.write
        ? '网关在线'
        : '只读连接'
    : data.error
  const viewJob = (j: Job) => (
    <button className="row" key={j.id} data-path={'j:' + j.id} onClick={() => inspect(j)}>
      <CalendarClock size={17} />
      <span className="crop fill">{j.name}</span>
      <small>{j.agent}</small>
    </button>
  )
  const viewEvent = (e: EventItem, small = false) => (
    <EventLine
      event={prefs.privateMode ? { ...e, title: e.job ? '定时任务' : e.session?.model || '会话' } : e}
      key={e.id}
      open={openEvent}
      small={small}
    />
  )
  const viewAgent = (a: Agent) => (
    <AgentLine
      agent={a}
      key={a.id}
      selected={a === selected}
      index={agents.indexOf(a)}
      busy={busy.has(a.id)}
      onClick={() => selectAgent(a)}
    />
  )
  const viewSession = (s: Session) => (
    <div className="line" key={s.id}>
      <button className="row session fill" data-path={'s:' + s.id} onClick={() => resume(s)}>
        <MessageSquare size={18} className={s.unread ? 'cyan' : 'muted'} />
        <span className="crop fill">
          <strong>{prefs.privateMode ? '会话 ' + s.id.slice(0, 6) : s.title}</strong>
          <small>
            {s.agent} · {s.model || '默认模型'}
          </small>
        </span>
        <span
          className={
            'state ' +
            (sessionStatus(s, live[s.id]) === 'running'
              ? 'mint'
              : failed(sessionStatus(s, live[s.id]))
                ? 'coral'
                : '')
          }
        >
          {status(sessionStatus(s, live[s.id]))}
        </span>
        <time>{time(s.updated, true)}</time>
      </button>
      <button className="ico" title="固定或取消固定" onClick={() => pin(s)}>
        {pins.some((p) => p.id === s.id) ? <PinOff size={16} className="cyan" /> : <Pin size={16} />}
      </button>
    </div>
  )
  const content = (
    <main
      className={[
        panel === 'chat' || panel === 'vault' || visor ? 'conversing' : '',
        panel === 'facility' ? 'inside' : '',
        visor ? 'viewingVisor' : '',
        flight?.walking ? 'walking' : '',
        hidden ? 'hidden' : '',
        flight ? 'flying' : '',
        free ? 'free' : '',
        flat ? 'flat' : '',
      ].join(' ')}
    >
      <canvas ref={cv} aria-label="三维甲板，拖动旋转，WASD 移动，R 复位" />
      {flat && <FlatCity mode={prefs.light} />}
      <div className="shade" />
      {prefs.monitor && (
        <PerformanceBar
          panel={!!panel || !!confirm || !!readingReport}
          flat={flat}
          sync={online ? data.ms : undefined}
        />
      )}
      {floating && followed && !bubbleAgent && !returning && !alert && (
        <div className="companion" ref={bubble}>
          <button className="bubbleCopy" onClick={() => resume(followed.session)} title="展开随行会话 · T">
            <span>
              <Radio size={14} />
              <b className="crop">{selected?.name}</b>
              {inProgress ? (lastTool ? '工具 · ' + (trail.tools?.length || 1) : '回复中') : '随行对话'}
              <kbd>T</kbd>
            </span>
            <strong>
              {prefs.privateMode
                ? '展开查看会话'
                : inProgress
                  ? caption.slice(-76) || '正在处理…'
                  : caption.slice(0, 115) || '继续对话'}
            </strong>
          </button>
          <button title="结束随行" className="endTravel" onClick={() => carry(undefined)}>
            ×
          </button>
        </div>
      )}
      <header>
        <button className="brand" onClick={home}>
          <img src="/claw.svg" />
          OpenClaw
        </button>
        <nav aria-label="甲板导航">
          <button className="current" onClick={home} title="指挥甲板 · 1" aria-keyshortcuts="1">
            <Box />
            <span>指挥甲板</span>
            <kbd>1</kbd>
          </button>
          {modes.map((id) => {
            const { key, title, icon: Icon } = scopes[id]
            return (
              <button
                key={id}
                onClick={() => open(id)}
                title={title + ' · ' + key}
                aria-keyshortcuts={String(key)}
              >
                <Icon />
                <span>{title}</span>
                <kbd>{key}</kbd>
              </button>
            )
          })}
          <button className="outNav" title="已发指令 · L" aria-keyshortcuts="L" onClick={() => showOrders()}>
            <SendHorizontal />
            <span>已发指令</span>
            <kbd>L</kbd>
          </button>
        </nav>
        <div className="utilities">
          <button
            className={'link ' + (online && !data.errors?.length ? 'mint' : 'gold')}
            title={info}
            onClick={() => open('settings')}
          >
            <i />
            <span>{online ? info : '连接状态'}</span>
          </button>
          <button
            className="ico stationKey"
            title="星港驿站 · 审批、队列、回顾 · 6"
            onClick={() => open('station')}
          >
            <ShieldCheck />
            {(approvals.items.length || turnQueue.tickets.length) > 0 && (
              <b>{approvals.items.length + turnQueue.tickets.length}</b>
            )}
          </button>
          {chain.planStarted && (
            <button className="ico stationKey" title="开发接力 · 7" onClick={() => open('chain')}>
              <Waypoints />
              {!!(chain.active + chain.waiting) && <b>{chain.active + chain.waiting}</b>}
            </button>
          )}
          <SkyClock mode={prefs.light} change={changeSky} />
          <span className="rule" />
          <button className="ico audio" title={prefs.audio ? '关闭音效' : '开启音效'} onClick={toggleSound}>
            {prefs.audio ? <Volume2 /> : <VolumeX />}
          </button>
          <button className="ico" title="系统设置" onClick={() => open('settings')}>
            <Settings2 />
          </button>
          <button className="ico full" title={fullscreen ? '退出全屏' : '全屏'} onClick={toggleFull}>
            {fullscreen ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </header>
      <div className="pinned">
        {pins.length > 0 && (
          <button title="多会话看板" onClick={() => open('multi')}>
            <Layers size={15} />
            并排查看
          </button>
        )}
        {pins.map((s) => (
          <button key={s.id} onClick={() => resume(s)}>
            <Pin size={12} />
            <span className="crop">{prefs.privateMode ? s.agent : s.title}</span>
          </button>
        ))}
      </div>
      <section data-station="0" className="hud port">
        <div className="heading">
          <Users />
          <h2>智能体</h2>
          <em>{agents.length}</em>
          <span className="fill" />
          {engineer && (
            <button
              className="ico codexCall"
              onClick={callEngineer}
              aria-keyshortcuts="Alt+C"
              title={
                data.write && online
                  ? '与 ' + engineer.name + ' 对话 · Alt+C'
                  : engineer.name + ' 的会话 · Alt+C'
              }
            >
              <CodeXml />
            </button>
          )}
          {!flat && (
            <button className="ico" onClick={() => fly(0)} title="飞向智能体面板">
              <Crosshair />
            </button>
          )}
          <button className="ico" onClick={() => open('agents')} title="搜索智能体">
            <Search />
          </button>
        </div>
        <div className="rows">
          {ordered.slice(0, 5).map(viewAgent)}
          {!ordered.length && <Empty>{data.error || '暂无智能体'}</Empty>}
        </div>
        <button className="foot" onClick={() => open('agents')}>
          全部智能体
          <ArrowUpRight size={15} />
        </button>
      </section>
      <section data-station="1" className="hud starboard">
        <div className="heading">
          <Activity />
          <h2>实时动态</h2>
          {!frozen && online && (
            <span className="wave">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          )}
          <span className="fill" />
          {!flat && (
            <button className="ico" title="飞向动态面板" onClick={() => fly(1)}>
              <Crosshair />
            </button>
          )}
          <button
            className="ico"
            title={frozen ? '恢复动态' : '暂停滚动'}
            onClick={() => freeze(frozen ? undefined : events)}
          >
            {frozen ? <Play /> : <Pause />}
          </button>
        </div>
        <div className="rows">
          {list.slice(0, 5).map((e) => viewEvent(e, true))}
          {!list.length && <Empty>{data.error || '暂无动态'}</Empty>}
        </div>
        <button className="foot" onClick={() => open('feed')}>
          查看全部动态
          <ArrowUpRight size={15} />
        </button>
      </section>
      <section className="hud orbit" data-station="2">
        <div className="heading">
          <CalendarClock />
          <h2>调度台</h2>
          <em>{loadingJobs ? '…' : soon.length}</em>
        </div>
        <div className="rows">
          {soon.slice(0, 5).map((j) => (
            <button key={j.id} className="row" onClick={() => inspect(j)}>
              <CalendarClock size={17} className="gold" />
              <span className="crop fill">
                <strong>{prefs.privateMode ? j.agent : j.name}</strong>
                <small>下次 · {time(j.next, true)}</small>
              </span>
              <ChevronRight size={14} />
            </button>
          ))}
          {!soon.length && (
            <Empty loading={loadingJobs}>{loadingJobs ? '正在同步定时任务' : '暂无计划中的任务'}</Empty>
          )}
        </div>
        <button className="foot" onClick={() => open('jobs')}>
          全部任务
          <ArrowUpRight size={15} />
        </button>
      </section>
      <section className="hud orbit" data-station="3">
        <div className="heading">
          <MessageSquare />
          <h2>{pins.length ? '固定会话' : '最近会话'}</h2>
          <em>{pins.length || data.total}</em>
        </div>
        <div className="rows">
          {tracked.map((s) => (
            <button key={s.id} className="row" onClick={() => resume(s)}>
              <MessageSquare size={17} className="cyan" />
              <span className="crop fill">
                <strong>{prefs.privateMode ? s.agent : s.title}</strong>
                <small>
                  {s.agent} · {status(sessionStatus(s, live[s.id]))} · {time(s.updated, true)}
                </small>
              </span>
              <ChevronRight size={14} />
            </button>
          ))}
          {!tracked.length && <Empty>暂无会话</Empty>}
        </div>
        <button className="foot" onClick={() => open('sessions')}>
          会话中心
          <ArrowUpRight size={15} />
        </button>
      </section>
      {free && (
        <div className="stations">
          <button onClick={home} title="复位 · R" aria-keyshortcuts="R">
            <Crosshair size={15} />
            复位<kbd>R</kbd>
          </button>
        </div>
      )}
      <button className="target" onClick={() => dossier()} title="智能体档案 · I">
        <span className="bracket" />
        <i className={online ? 'mint' : 'gold'} />
        <b>{titleFor(selected)}</b>
        <span className="targetLabel">
          档案 <kbd>I</kbd>
        </span>
        <span className="bracket right" />
      </button>
      {(!online || !!data.errors?.length || flat) && (
        <button className="notice" onClick={() => open('settings')}>
          {flat ? '兼容视图 · ' : ''}
          {info}
          <ChevronRight size={15} />
        </button>
      )}
      {!flat && (
        <div className="navdock">
          <button onClick={() => open('atlas')}>
            <MapIcon />
            星港地图<kbd>M</kbd>
          </button>
          <button onClick={() => open('crew')}>
            <Waypoints />
            协作小队{squad.length ? ' · ' + (squad.length + 1) : ''}
            <kbd>G</kbd>
          </button>
        </div>
      )}
      {(panel === 'missions' || (!panel && !hidden && !flight?.trial && trackOn)) && (
        <Tracker
          tasks={missions}
          agents={agents}
          live={live}
          privateMode={prefs.privateMode}
          expanded={panel === 'missions'}
          open={() => open('missions')}
          close={close}
          history={() => showOrders()}
          inspect={showOrders}
          resume={resume}
        />
      )}
      {panel === 'station' && (
        <Station
          approvals={approvals}
          queue={turnQueue}
          orders={orders}
          sessions={sessions}
          write={online && data.write}
          resume={resume}
          inspect={showOrders}
          close={close}
          confirm={confirmAction}
          notify={notify}
        />
      )}
      {alert && (
        <div
          className="returnSignal fieldBalloon warning"
          ref={reportRef}
          data-agent={alert.agent}
          data-report={alert.stamp}
        >
          <div className="floatName">
            <ShieldCheck size={16} />
            <b>{alert.agent}</b>
            <small>等待审批</small>
            <button aria-label="稍后查看" onClick={() => snooze(alert.stamp)}>
              <X size={15} />
            </button>
          </div>
          <button className="floatCopy" onClick={() => open('station')}>
            <strong>有一条命令需要你确认</strong>
            <span>查看执行目录与命令 · T / 6</span>
          </button>
        </div>
      )}
      {returning && (
        <ReturnSignal
          key={returning.ref}
          row={returning}
          anchor={reportRef}
          replyRef={replyRef}
          turnRef={reportTurn}
          expand={(detail) => void expandReport(returning, detail)}
          reply={online && data.write ? replyToReport : undefined}
          agents={agents}
          privateMode={prefs.privateMode}
          preview={(active) => reading(active ? returning : undefined)}
          open={() => showOrders(returning.ref)}
          dismiss={() => missions.ack(returning.ref)}
          waiting={missions.pending.length}
        />
      )}
      {!alert && !returning && !panel && !hidden && !flat && !flight?.trial && bubbleAgent && (
        <div
          ref={floatingRef}
          data-agent={bubbleAgent.id}
          data-report={field.route?.visitor}
          className={
            'fieldBalloon ' +
            (neighbor?.id === bubbleAgent.id ? 'near ' : '') +
            (field.route ? 'speaking' : 'idle')
          }
        >
          <FieldBubble
            agent={bubbleAgent}
            field={field}
            log={() => showOrders(field.route?.ref)}
            privateMode={prefs.privateMode}
            fresh={atDoor ? undefined : newSceneChat}
            readOnly={!online || !data.write || standby(bubbleAgent.id)}
            expand={field.route ? expandField : remembered ? () => resume(remembered) : undefined}
            talk={() => sayTo(bubbleAgent)}
            relay={
              online &&
              data.write &&
              selected &&
              !standby(selected.id) &&
              !standby(bubbleAgent.id) &&
              selected.id !== bubbleAgent.id
                ? () => dossier(selected, 'relay', bubbleAgent.id)
                : undefined
            }
          />
        </div>
      )}
      {panel === 'orders' && (
        <Orders
          acknowledge={missions.ack}
          filter={orderFilter}
          scope={filterOrders}
          agent={orderAgent}
          pick={filterRecipient}
          rows={orders}
          live={live}
          agents={agents}
          privateMode={prefs.privateMode}
          close={close}
          resume={resume}
          choice={chosenOrder}
          choose={chooseOrder}
          query={orderQuery}
          search={searchOrders}
          refresh={refresh}
        />
      )}
      {panel === 'vault' && book && subject && (
        <Vault
          tracking={{
            rail: {
              tasks: missions,
              agents,
              live,
              privateMode: prefs.privateMode,
              inspect: showOrders,
              resume,
            },
            track: () => open('missions'),
          }}
          orders={orders}
          outbox={(ref) => showOrders(ref || '', subject.id)}
          key={subject.id}
          pair={(target) => bookAt({ ...book, target })}
          agent={subject}
          tab={book.page}
          initialList={book.initialList}
          agents={agents}
          target={book.target}
          leader={selected}
          jobs={jobs}
          snapshot={data.sessions}
          live={live}
          pins={pins}
          pin={pin}
          inspect={inspect}
          greet={() => world.current?.jump()}
          privateMode={prefs.privateMode}
          write={online && data.write && !standby(subject.id)}
          open={(a, page) => dossier(a, page, a === subject ? book.target : undefined)}
          close={close}
          select={selectAgent}
          start={(a) => {
            pick(a.id)
            start(a)
          }}
          resume={resume}
          sent={(s, run) => {
            watch({ id: s.id, state: 'sending', run, text: '' })
            refresh()
            resume(s)
            notify('已提交给 ' + subject.name + '，请核对转达结果')
          }}
        />
      )}
      <StreetNav walk={visit} walking={!!flight?.walking} near={flight?.hub} />
      {panel === 'facility' && site && (
        <Facility
          touch={(x, y) => world.current?.touch(x, y)}
          key={site.hub}
          hub={site.hub}
          report={locate}
          close={() => {
            restore(false)
            close()
          }}
          go={visit}
          plan={
            online && data.write && !prefs.privateMode
              ? (root, scope) => {
                  if (chain.planStarted || chain.goal.trim()) return notify('已有接力计划，按 7 继续或重置')
                  chain.edit('项目目录 ' + JSON.stringify(root) + '\n参考范围 ' + scope + '\n目标与验收标准 ')
                  open('chain')
                }
              : undefined
          }
          bounties={(project) => enterRealm('bounties', project)}
          study={(path) => enterRealm('academy', path)}
          ask={online && data.write && selected ? askAbout : undefined}
          review={
            online && data.write && engineer
              ? (path, scope) => askAbout(path, true, engineer, scope)
              : undefined
          }
          engineerName={engineer?.name}
          isEngineer={!!engineer && selected?.id === engineer.id}
          notify={notify}
          restore={fromSite}
        />
      )}
      {flight && (
        <Instruments
          signal={!panel && !hidden && !returning && !alert && !bubbleAgent && !floating}
          dock={openDock}
          enter={enterRealm}
          where={flight}
          agents={agents}
          map={() => open('atlas')}
        />
      )}
      {(panel === 'bounties' || trailStack.current.some((r) => r.panel === 'bounties')) && (
        <Bounties
          initialQuery={repoName}
          hidden={panel !== 'bounties'}
          close={close}
          prepare={prepareStudy}
          agents={agents.filter((a) => !standby(a.id))}
          chosen={engineer || (selected && !standby(selected.id) ? selected : undefined)}
        />
      )}
      {panel === 'range' && <Range close={close} audio={prefs.audio} reduced={prefs.reduced} />}
      {(panel === 'academy' || trailStack.current.some((r) => r.panel === 'academy')) && (
        <Academy
          privateMode={prefs.privateMode}
          receiver={readLesson}
          hidden={panel !== 'academy'}
          reduced={prefs.reduced}
          path={coursePath}
          choose={study}
          close={close}
          prepare={prepareStudy}
          teacher={agents.some((a) => a.id === 'yanzhou')}
        />
      )}
      {panel === 'atlas' && (
        <Atlas
          enter={enterRealm}
          visit={visit}
          selected={selected?.id}
          agents={agents}
          where={flight}
          go={launch}
          close={close}
        />
      )}
      {panel === 'chain' && (
        <ChainRoom
          chain={chain}
          agents={agents}
          sessions={sessions}
          write={online && data.write}
          confirm={confirmAction}
          resume={resume}
          close={close}
          privateMode={prefs.privateMode}
        />
      )}
      {panel === 'crew' && (
        <Crew
          plan={() => open('chain')}
          selected={selected && !standby(selected.id) ? selected.id : ''}
          agents={agents.filter((a) => !standby(a.id))}
          members={squad.filter((id) => !standby(id))}
          apply={formation}
          close={close}
          write={!dispatching && online && data.write}
          dispatch={dispatch}
        />
      )}
      <div className="bottom">
        {typing && !panel && slash.list}
        {typing && !panel && field.route && !slash.list && !text && (
          <div className="threadTools">
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => barCommand('new')}>
              <Plus size={14} />
              新会话
            </button>
            {!field.session && field.previous(recipient.id)?.session && (
              <button onMouseDown={(e) => e.preventDefault()} onClick={() => barCommand('continue')}>
                继续上次
              </button>
            )}
            {field.session && (
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => barCommand('compact')}
                disabled={field.busy}
              >
                压缩上下文
              </button>
            )}
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setText('/')
                quick.current?.focus()
              }}
            >
              <kbd>/</kbd>命令
            </button>
          </div>
        )}
        {latest && !flight?.trial && !field.route && !typing && !returning && (
          <button className="lastOrder" onClick={() => showOrders(latest.ref)} title="查看已发指令 · L">
            <SendHorizontal size={14} />
            <b className="crop">{who(latest, agents)}</b>
            <span className="crop">
              {prefs.privateMode ? '已发指令' : latest.text || latest.title || '查看已发指令'}
            </span>
            <small data-state={stateOf(latest, live[latest.id])}>
              {labels[stateOf(latest, live[latest.id])]}
            </small>
            <kbd>L</kbd>
          </button>
        )}
        <div className="command">
          <button className="terminal" title={field.route ? '展开对话' : '新建会话'} onClick={expandField}>
            <SquareTerminal />
          </button>
          {recipient && (
            <div
              className={'recipient' + (field.route ? ' direct' : '')}
              title={field.route ? '收起现场对话，返回当前角色' : '当前收件人'}
            >
              <span className="crop">
                <small>{field.route ? (field.session ? '续聊' : '现场') : '发给'}</small>
                {recipient.name}
              </span>
              {field.route && (
                <button
                  title="结束现场对话，下次新建会话"
                  disabled={field.posting}
                  onClick={() => field.clear(true)}
                >
                  <X size={15} />
                </button>
              )}
            </div>
          )}
          <input
            aria-label={'给 ' + (recipient?.name || '智能体') + ' 发送指令'}
            ref={quick}
            onFocus={() => typingNow(true)}
            onBlur={() => typingNow(false)}
            value={text}
            readOnly={idleRecipient || field.posting || (online && !data.write)}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (slash.key(e)) return
              if (e.key === 'Enter') {
                e.preventDefault()
                send(e.ctrlKey || e.metaKey)
              }
            }}
            maxLength={32000}
            placeholder={
              idleRecipient
                ? 'Clawdex 待机 · Enter 查看历史，Alt+C 呼叫 Ken'
                : online && !data.write
                  ? '只读模式 · 打开已有会话查看消息'
                  : recipient
                    ? field.busy
                      ? '等待回复，可先起草下一条…'
                      : field.route
                        ? '输入消息，Enter 发送…'
                        : '输入指令，短讯在头顶显示…'
                    : '等待网关连接…'
            }
          />
          <button className="finder" title="全局查找" onClick={() => open('quick')}>
            <Search size={16} />
            <kbd>Ctrl K</kbd>
          </button>
          <button
            className="send"
            title={
              idleRecipient
                ? '查看历史会话'
                : text
                  ? field.route
                    ? '发送现场消息 · Ctrl+Enter 展开完整对话'
                    : '发送 · Ctrl+Enter 展开完整对话'
                  : field.session
                    ? '展开会话'
                    : '打开新会话'
            }
            disabled={
              !online ||
              !recipient ||
              !data.write ||
              field.posting ||
              (!!text.trim() && field.busy && !sessionCommand(text))
            }
            onClick={() => send()}
          >
            <ArrowRight size={22} strokeWidth={2.5} />
          </button>
        </div>
        <div className="caption">
          <button
            onClick={() => (online && !data.write ? open('sessions') : newSceneChat())}
            title={sceneAgent?.name}
          >
            {!atDoor && online && data.write ? <kbd>F</kbd> : <Plus size={14} />}
            {online && !data.write ? '查看会话' : '新建会话'}
          </button>
          <span />
          <button onClick={() => open('quick')}>
            <kbd>/</kbd>快捷命令
          </button>
          <span />
          <button onClick={() => open('feed')}>
            <Activity size={14} />
            动态记录
          </button>
        </div>
      </div>
      <div className="controls left">
        {!flat && !free && (
          <button onClick={() => launch()}>
            <PlaneTakeoff size={18} />
            起飞探索
            <kbd>WASD</kbd>
          </button>
        )}
        {!flat && (
          <button
            className="tourAction"
            title="沿五个城区自动飞行，按空格随时刹停"
            onClick={() => launch(-1)}
          >
            {flight?.target === '巡航' ? <Pause size={15} /> : <Play size={15} />}
            {flight?.target === '巡航' ? '结束巡航' : '环城巡航'}
            <kbd>C</kbd>
          </button>
        )}
      </div>
      <div className="controls right">
        <button onClick={() => hide(true)} title="沉浸模式 · H" aria-keyshortcuts="H">
          <Fullscreen size={17} />
          沉浸模式<kbd>H</kbd>
        </button>
        <button onClick={() => open('help')} title="系统快捷键 · ?" aria-keyshortcuts="?">
          <HelpCircle size={18} />
          系统快捷键<kbd>?</kbd>
        </button>
      </div>
      {hidden && (
        <button className="return" onClick={() => hide(false)} title="恢复界面 (H)">
          <Shrink size={18} />
        </button>
      )}
      {visor && (
        <Visor
          key={visor}
          mode={visor}
          where={flight}
          privateMode={prefs.privateMode}
          reduced={prefs.reduced}
          agents={agents}
          sessions={sessions}
          jobs={jobs}
          busy={busy}
          selected={selected}
          live={live}
          pins={pins}
          accept={fits}
          online={online}
          write={online && data.write}
          initial={position.current}
          remember={(place) => {
            position.current = place
          }}
          loading={loadingJobs && (visor === 'jobs' || visor === 'feed')}
          more={(next === undefined ? data.next : next) != null}
          pending={paging}
          next={loadMore}
          refresh={refresh}
          open={switchScope}
          close={close}
          pick={selectAgent}
          dossier={(agent, sessions) => dossier(agent, sessions ? 'sessions' : 'bio')}
          resume={resume}
          pin={pin}
          inspect={inspect}
          start={start}
        />
      )}
      {panel === 'quick' && (
        <Modal
          initialRow={position.current.cursor}
          onHighlight={(id) => {
            position.current.cursor = id
          }}
          title="快速查找"
          onClose={close}
        >
          <div className="tools">
            <SearchBox value={query} change={search} hint="搜索命令、智能体、已加载会话和任务…" />
          </div>
          <div className="scroll list">
            {commands
              .filter((c) => matches(query, c.name, c.id === 'atlas' ? 'map' : c.id))
              .map((c) => (
                <button
                  key={c.id}
                  data-path={'action:' + c.id}
                  className="row"
                  onClick={() => (c.id === 'orders' ? showOrders() : open(c.id))}
                >
                  <c.icon size={17} className="cyan" />
                  <span className="fill">{c.name}</span>
                  {c.key && <kbd>{c.key}</kbd>}
                </button>
              ))}
            {realms
              .filter((d) => matches(query, d.name, d.code, d.info))
              .map((d) => (
                <button
                  key={d.id}
                  data-path={'realm:' + d.id}
                  className="row"
                  onClick={() => enterRealm(d.id)}
                >
                  <MapIcon size={18} color={d.color} />
                  {d.name} · {d.info}
                </button>
              ))}
            {hubs.map(
              (h, i) =>
                matches(query, h.name, h.desc, h.en) && (
                  <button key={h.key} className="row" onClick={() => visit(i)}>
                    <MapIcon size={17} color={h.color} />
                    <span className="fill">
                      {h.name} · {h.desc}
                    </span>
                    <kbd>{h.key}</kbd>
                  </button>
                ),
            )}
            {ordered
              .filter((a) => matches(query, a.id, a.name, a.model))
              .map((a) => (
                <div key={a.id} className="agentOption">
                  {viewAgent(a)}
                  <button onClick={() => dossier(a)}>档案</button>
                  <button onClick={() => dossier(a, 'sessions')}>会话</button>
                </div>
              ))}
            {!!query &&
              !prefs.privateMode &&
              orders
                .filter((r) => matches(query, r.text, r.to, who(r, agents)))
                .slice(0, 5)
                .map((r) => (
                  <button
                    key={r.ref}
                    data-path={'receipt:' + r.ref}
                    className="row"
                    onClick={() => showOrders(r.ref)}
                  >
                    <SendHorizontal size={16} />
                    <span className="crop fill">{r.text || r.title || '已发指令'}</span>
                    <small>{who(r, agents)}</small>
                  </button>
                ))}
            {jobs.filter((j) => matches(query, j.name, j.agent)).map(viewJob)}
            {sessions.filter((s) => fits(s, query, 0)).map(viewSession)}
            <div className="noresult">没有匹配的记录</div>
          </div>
          {(next === undefined ? data.next : next) != null && (
            <button className="foot" disabled={paging} onClick={loadMore}>
              {paging ? '加载中…' : '加载更多会话 · ' + sessions.length + ' / ' + data.total}
            </button>
          )}
        </Modal>
      )}
      {(panel === 'chat' || chatBehind) && thread && (
        <Chat
          snapshot={snapshot}
          restore={chatPlace}
          suspended={chatBehind}
          backLabel={
            previous
              ? previous === 'orders'
                ? '返回指令'
                : previous === 'sessions' || (previous === 'vault' && book?.page === 'sessions')
                  ? '返回列表'
                  : '返回上层'
              : '返回现场'
          }
          queue={turnQueue}
          child={switchRow}
          rail={{
            snapshot: sessions,
            revision: railRevision,
            tasks: missions,
            agents,
            live,
            privateMode: prefs.privateMode,
            inspect: showOrders,
            resume: switchRow,
            start: () => switchChat(thread.agent),
          }}
          toMap={
            previous === 'academy'
              ? (text) => {
                  const count = readLesson.current?.(text)
                  if (!count) {
                    notify('没有匹配当前仓库和行号的标注。')
                    return
                  }
                  close()
                }
              : undefined
          }
          compact={compact}
          tasks={() => open('missions')}
          fresh={(draft) => {
            if (!thread) return
            const k = 'fresh:' + thread.agent.id
            drafts.set(k, draft)
            setThread({ agent: thread.agent, draft: k })
            open('chat')
          }}
          sent={(s, txt, run, ref) => {
            if (previous !== 'orders') chooseOrder(ref)
            if ((flight?.near === s.agent || field.route?.agent.id === s.agent) && previous !== 'orders')
              field.seen(thread.agent, s, txt, run, ref)
          }}
          outbox={() => showOrders(orders.find((r) => r.id === thread.session?.id)?.ref)}
          dossier={(page) => dossier(thread.agent, page)}
          relay={
            selected && selected.id !== thread.agent.id
              ? () => dossier(selected, 'relay', thread.agent.id)
              : undefined
          }
          sender={selected?.name}
          travel={flat || replaced || !agents.some((a) => a.id === thread.agent.id) ? undefined : travel}
          key={chatKey}
          agents={agents}
          switchAgent={(a) => {
            pick(a.id)
            world.current?.jump()
            if (online && !data.write) start(a)
            else switchChat(a)
          }}
          thread={{ ...thread, session: selectedSession, replaced }}
          close={close}
          refresh={refresh}
          confirmAction={confirmAction}
          newSession={(session) => setThread({ ...thread, session, submit: false })}
          watch={watch}
          live={!replaced && selectedSession ? live[selectedSession.id] : undefined}
          notify={notify}
          pin={pin}
          pinned={pins.some((p) => p.id === selectedSession?.id)}
          write={online && data.write && !replaced}
        />
      )}
      {panel === 'multi' && (
        <Multi
          pins={tracked}
          leader={online && data.write ? selected?.name : undefined}
          compose={(text) => {
            if (!selected) return
            const draft = drafts.get(selected.id)
            if (draft?.trim()) {
              notify('该智能体已有草稿，请先处理再汇总')
              return
            }
            drafts.set(selected.id, text)
            start(selected)
          }}
          close={close}
          resume={resume}
          remove={pin}
          live={live}
          conceal={prefs.privateMode}
        />
      )}
      {panel === 'job' && currentJob && (
        <JobPanel
          job={currentJob}
          write={online && data.schedule}
          close={close}
          confirmAction={confirmAction}
          refresh={refresh}
        />
      )}
      {panel === 'settings' && (
        <Modal title="系统设置" onClose={close} variant="narrow">
          <div className="scroll settings">
            <div className="connection">
              <Radio size={20} className={online ? 'mint' : 'gold'} />
              <span className="fill">
                {info}
                <small>
                  Deck 6.6.2 · OpenClaw {data.version} {online ? ' · 同步耗时 ' + data.ms + ' ms' : ''}
                </small>
              </span>
              <button className="ico" onClick={refresh} title="刷新连接">
                <RefreshCw size={17} />
              </button>
            </div>
            {data.errors?.map((e) => (
              <p className="warn" key={e}>
                {e}
              </p>
            ))}
            <div className="metrics">
              <span>
                智能体 <b>{agents.length}</b>
              </span>
              <span>
                会话 <b>{data.total}</b>
              </span>
              <span>
                任务 <b>{loadingJobs ? '…' : data.jobTotal}</b>
              </span>
            </div>
            <label className="option">
              渲染质量
              <select value={prefs.quality} onChange={(e) => preference({ quality: +e.target.value })}>
                <option value={1.2}>自适应 · 优先流畅</option>
                <option value={0.75}>节能 · 30 FPS</option>
                <option value={1}>均衡</option>
                <option value={1.5}>高</option>
                <option value={2}>超清</option>
              </select>
            </label>
            <SkyControls mode={prefs.light} change={(light) => preference({ light })} flat={flat} />
            <CheckBox checked={prefs.monitor} change={(monitor) => preference({ monitor })}>
              性能监视器 · F8
            </CheckBox>
            <CheckBox checked={prefs.returns} change={(returns) => preference({ returns })}>
              任务结束后飞回汇报
            </CheckBox>
            <CheckBox checked={prefs.reduced} change={(reduced) => preference({ reduced })}>
              减少动态效果
            </CheckBox>
            <CheckBox checked={prefs.audio} change={toggleSound}>
              操作音效
            </CheckBox>
            <CheckBox checked={prefs.privateMode} change={(privateMode) => preference({ privateMode })}>
              隐藏列表中的会话标题和动态摘要，停用本页对话与列表缓存
            </CheckBox>
            <button
              className="option"
              onClick={() => {
                clearReads()
                notify('已清空本页的对话与列表缓存，草稿保留')
              }}
            >
              清空对话与列表缓存
              <RefreshCw size={16} />
            </button>
            <button className="option" onClick={() => open('audit')}>
              本地操作记录
              <ChevronRight size={16} />
            </button>
            <button className="option" onClick={() => open('help')}>
              操作指南
              <ChevronRight size={16} />
            </button>
          </div>
        </Modal>
      )}
      {panel === 'audit' && (
        <Modal title="本地操作记录" onClose={close}>
          <div className="scroll list">
            {!entries?.length && <Empty loading={!entries}>{entries ? '暂无操作记录' : '读取中'}</Empty>}
            {entries?.map((e, i) => (
              <div key={i} className="row audit">
                <time>{time(e.time, true)}</time>
                <span>
                  {
                    (
                      {
                        create: '新建会话',
                        send: '发送',
                        compact: '压缩上下文',
                        relay: '转达',
                        approval: '执行审批',
                        abort: '停止',
                        toggle: '切换任务',
                        run: '运行任务',
                      } as Record<string, string>
                    )[e.action]
                  }
                </span>
                <span className="crop fill">{e.target}</span>
                <span className={e.result === 'failed' ? 'coral' : 'mint'}>
                  {e.result === 'requested' ? '已请求' : e.result === 'accepted' ? '已受理' : '失败'}
                </span>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {panel === 'help' && <Help close={close} engineer={engineer?.name} />}
      {confirm && (
        <Modal
          title={confirm.title}
          onClose={() => {
            if (!confirming) ask(undefined)
          }}
          variant="narrow confirm"
        >
          <p>{confirm.detail}</p>
          <div className="tools">
            <button className="btn" disabled={confirming} onClick={() => ask(undefined)}>
              取消
            </button>
            <button className="btn primary" disabled={confirming} onClick={execute}>
              {confirming ? <LoaderCircle size={16} className="spin" /> : '确认' + confirm.title}
            </button>
          </div>
        </Modal>
      )}
      {menu && !prefs.privateMode && (
        <SessionActions
          request={menu}
          write={online && data.write}
          close={() => setMenu(undefined)}
          notify={notify}
          start={() => {
            const agent = agents.find((a) => a.id === menu.s.agent)
            if (agent) switchChat(agent)
          }}
          created={(s) => {
            switchRow(s)
            void refresh()
          }}
          update={sessionChanged}
        />
      )}
      {toast && !panel && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
      {toast && panel && <DialogToast key={'notice:' + panel} message={toast} />}
    </main>
  )
  return <SessionContext.Provider value={setMenu}>{content}</SessionContext.Provider>
}
function DialogToast({ message }: { message: string }) {
  useEffect(() => {
    const el = document.createElement('div')
    const node = Array.from(document.querySelectorAll('dialog[open]')).pop()
    if (!node) return
    el.textContent = message
    el.className = 'toast'
    el.setAttribute('role', 'status')
    node.append(el)
    return () => el.remove()
  }, [message])
  return null
}
createRoot(document.getElementById('root')!).render(<App />)
