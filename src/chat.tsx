import { SessionInfo } from './sessionInfo'
import { Gauge } from 'lucide-react'
import { Questions, Asked } from './questions'
import { Fragment } from 'react'
import { TaskDock } from './taskDock'
import { PanelRightOpen } from 'lucide-react'
import { AgentPicker } from './agentPicker'
import { SessionRail, type RailProps } from './sessionRail'
import { Portrait } from './visor'
import { download } from './sessionActions'
import { isEngineer } from '../server/codex.mjs'
import { usePacedText, useStreamText } from './streamText'
import { groupWork, WorkSummary, type Step } from './workGroup'
import { readChat } from './readKeys'
import { accept, checkFiles } from '../server/formats.mjs'
import { AttachmentShelf, DraftFiles, FileStrip, readUpload } from './attachments'
import './conversation.css'
import { HistoryDialog, type PathTarget } from './rewind'
import { Bookmark, Search, Rewind } from 'lucide-react'
import { useMessageSearch } from './findInChat'
import { MessageIndex, markOf, useReading } from './readerIndex'
import { TicketActions } from './station'
import type { TurnQueue } from './turnQueue'
import { Paperclip, FolderOpen, Shield, GitBranch, ListOrdered, CornerDownLeft } from 'lucide-react'
import { lists } from './cache'
import { primeHistory, useHistory } from './history'
import {
  memo,
  useCallback,
  useImperativeHandle,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Rich, ToolGroup, FilePreview } from './content'
import { Chooser, depth, type Pick, type Choice } from './chooser'
import { ChevronDown, Cpu, BrainCircuit } from 'lucide-react'
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  X,
  PanelLeftOpen,
  History,
  ListEnd,
  FileText,
} from 'lucide-react'
import type { ToolCall, Model } from './api'
import { ArrowUp, Copy, Download, LoaderCircle, Pin, PinOff, RefreshCw, Square } from 'lucide-react'
import { api, fmt, requestId, time, type Agent, type Session, type Live, type Msg } from './api'
import { Modal, Empty } from './ui'
import { useSlash, sessionCommand } from './slash'

import { streamBlocks } from './streamMarkdown'

const engineeringPrompts: Record<string, string> = {
  审查代码: '请只读审查以下改动，按严重度给出风险、位置和复现方式。\n',
  定位故障: '请分析以下故障，先给出最小复现步骤和验证方法。\n',
  设计测试: '请为以下行为设计测试，覆盖正常路径、边界条件和回归风险。\n',
}
const StreamingReply = memo(function StreamingReply({
  live,
  preview,
  follow,
  playing,
}: {
  playing: (run?: string) => void
  live?: Live
  preview: (path: string, refs?: string[]) => void
  follow: () => void
}) {
  const target = useStreamText(live)
  const final = live?.state === 'final'
  const text = usePacedText(target, final, final || Date.now() - (live?.received || 0) > 400)
  const blocks = useMemo(() => streamBlocks(text), [text])
  const complete = final && text === target
  useLayoutEffect(() => {
    if (!final) playing(live?.run)
    else if (complete) playing(undefined)
  }, [final, live?.run, complete, playing])
  useLayoutEffect(follow, [text, follow])
  return (
    <div className="typing" aria-live="polite">
      {blocks.map((block, i) => (
        <Rich key={i} text={block} preview={preview} />
      ))}
    </div>
  )
})

export const bases = new Map<string, string>()
// Short-lived navigation state only. Never persist local File objects to storage.
export type ChatPlace = {
  uploads: File[]
  top?: number
  turn: number | null
  renderCount: number
  mode: 'steer' | 'queue'
  model: string
  thinking: string
}
export type Thread = {
  agent: Agent
  session?: Session
  submit?: boolean
  draft?: string
  replaced?: boolean
  turn?: import('./orders').Turn
}
export const drafts = new Map<string, string>()
export const sessionDraft = (session: { id: string; generation?: string }) =>
  'session:' + session.id + ':' + (session.generation || '')
const permissions: Choice[] = [
  { id: '', label: '角色默认', detail: '沿用当前智能体的权限设置' },
  { id: 'read-only', label: '只读', detail: '仅查看工作区文件，不可编辑或执行命令' },
  { id: 'guarded', label: '先询问我', detail: '工作区外的操作需先征得你的同意' },
  { id: 'workspace', label: '自动审核', detail: '工作区外的操作由 AI 审核' },
  { id: 'full', label: '完全访问', detail: '可在任意目录编辑文件、执行命令，无需审核' },
]
function Note({ text }: { text: string }) {
  return (
    <details className="mindNote">
      <summary>
        <BrainCircuit size={16} />
        <span className="crop">{text}</span>
        <ChevronDown size={14} />
      </summary>
      <p>{text}</p>
    </details>
  )
}
type ChatProps = {
  viewKey: number
  rail: RailProps
  snapshot: React.Ref<() => ChatPlace>
  restore?: ChatPlace
  suspended: boolean
  backLabel: string
  queue: TurnQueue
  child: (s: Session) => void
  toMap?: (text: string) => void
  dossier: (page: 'bio' | 'sessions') => void
  relay?: () => void
  sender?: string
  travel?: (s: Session, last: string) => void
  agents: Agent[]
  switchAgent: (agent: Agent) => void
  thread: Thread
  close: () => void
  newSession: (s: Session) => void
  live?: Live
  notify: (message: string) => void
  refresh: () => void
  write: boolean
  pinned: boolean
  pin: (s: Session) => void
  watch: (live: Live) => void
  confirmAction: (title: string, detail: string, fn: () => Promise<void>) => void
  sent: (session: Session, text: string, run: string, ref: string) => void
  compact: (s?: Session, onDone?: () => void) => void
  fresh: (draft: string) => void
  tasks: () => void
  outbox: () => void
}
type ThreadControls = { back: () => void; focus: () => void }
type ShellState = { posting: boolean; busy: boolean; speaking: string }

// Retain the native dialog and tree while replacing the thread's history, draft and file state.
export function Chat(props: ChatProps) {
  const { rail, agents, thread, write, suspended, dossier, relay, sender, backLabel, viewKey } = props
  const { agent, session: s } = thread
  const controls = useRef<ThreadControls>(null)
  const [{ posting, busy, speaking }, setShell] = useState<ShellState>({
    posting: false,
    busy: false,
    speaking: '',
  })
  const [drawer, openDrawer] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  function treeFocus() {
    if (matchMedia('(max-width: 960px)').matches) openDrawer(true)
    stage.current?.querySelector<HTMLInputElement>('.railSearch input')?.focus()
  }
  useLayoutEffect(() => {
    if (drawer) stage.current?.querySelector<HTMLInputElement>('.railSearch input')?.focus()
  }, [drawer])
  const collapse = useCallback(() => {
    openDrawer(false)
    controls.current?.focus()
  }, [])

  useLayoutEffect(() => {
    openDrawer(false)
  }, [viewKey])
  function back() {
    if (drawer) collapse()
    else controls.current?.back()
  }
  return (
    <Modal
      title={agent.name + '  /  ' + (s?.title || '新建会话')}
      variant="chat"
      suspended={suspended}
      onClose={back}
    >
      {drawer && <button className="railShade" tabIndex={-1} aria-label="关闭会话树" onClick={collapse} />}
      <div ref={stage} className={'stage sessionStage' + (drawer ? ' open' : '')} data-busy={!!busy}>
        <button className="backWorld" onClick={back} disabled={posting}>
          <ChevronLeft size={17} />
          {backLabel} <kbd>Esc</kbd>
        </button>
        <SessionRail
          key={agent.id}
          rail={rail}
          agent={agent.id}
          current={s}
          locked={posting || suspended}
          write={write && !isEngineer(agent.id)}
          collapse={collapse}
        />
        <div className="signature">
          <button
            className="person"
            disabled={posting}
            onClick={() => dossier('bio')}
            title="查看角色档案"
            aria-label="查看角色档案"
          >
            <Portrait item={{ agent: agent.id }} agents={agents} />
          </button>
          <button
            className="nameBio"
            disabled={posting}
            title="查看该角色档案"
            onClick={() => dossier('bio')}
          >
            <strong>{agent.name}</strong>
            <ChevronRight size={16} />
          </button>
          {relay && (
            <button className="travel askRelay" disabled={posting} onClick={relay}>
              请 {sender} 转达
            </button>
          )}
          <span className="signalState">
            <i />
            {speaking}
          </span>
        </div>
      </div>
      <ThreadBody
        key={viewKey}
        {...props}
        controls={controls}
        setShell={setShell}
        collapse={collapse}
        treeFocus={treeFocus}
      />
    </Modal>
  )
}
function ThreadBody({
  rail,
  snapshot,
  restore,
  suspended,
  queue,
  child,
  toMap,
  dossier,
  thread,
  travel,
  agents,
  switchAgent,
  close,
  newSession,
  live,
  notify,
  refresh,
  write,
  pinned,
  pin,
  watch,
  confirmAction,
  sent,
  outbox,
  compact,
  fresh,
  tasks,
  controls,
  setShell,
  collapse,
  treeFocus,
}: ChatProps & {
  controls: React.Ref<ThreadControls>
  setShell: React.Dispatch<React.SetStateAction<ShellState>>
  collapse: () => void
  treeFocus: () => void
}) {
  const { agent, session: s } = thread
  const [info, inspect] = useState(false)
  const [details, showDetails] = useState(false)
  const lecturer = agent.id === 'yanzhou'
  const engineer = agent.id === 'ken'
  const draftKey = s ? sessionDraft(s) : thread.draft || agent.id
  const [text, setText] = useState(drafts.get(draftKey) || '')
  const [pathTarget, showPath] = useState<PathTarget>()
  const [posting, setPosting] = useState(false)
  const {
    messages,
    older,
    paging,
    pageError,
    loadOlder,
    loading,
    syncing,
    error,
    settled,
    refresh: refreshHistory,
    append: addMessage,
    warn: setError,
    busy,
  } = useHistory(s, live, false, thread.turn, posting)
  const [mode, setMode] = useState<'steer' | 'queue'>(restore?.mode ?? 'steer')
  const [permission, setPermission] = useState(s?.permission || '')
  useEffect(() => setPermission(s?.permission || ''), [s?.id, s?.generation, s?.permission])
  const waiting = queue.tickets.filter((t) => t.payload.id === s?.id)
  const [size, zoom] = useState(() => {
    try {
      return Math.max(15, Math.min(23, Number(localStorage.getItem('deck.font')) || 17))
    } catch {
      return 17
    }
  })
  const [turn, focusTurn] = useState<number | null>(restore?.turn ?? null)
  const reading = useReading((s?.id || 'new') + '.' + s?.generation, queue.privateMode)
  const pages = useRef(0)
  const located = useRef(restore?.turn != null)
  useEffect(() => {
    if (!thread.turn || located.current || loading || !messages.length) return
    const turns = messages.filter((m) => m.role === 'user')
    const n = turns.findIndex((m) => m.time === thread.turn!.time && m.text === thread.turn!.text)
    if (n < 0 && (syncing || paging)) return
    if (n < 0 && older && !error && pages.current < 8) {
      pages.current++
      void loadOlder()
      return
    }
    located.current = true
    if (n >= 0) {
      sticky.current = false
      focusTurn(n)
      if (scroller.current) scroller.current.scrollTop = 0
    } else notify('最近记录已变化，未找到对应轮次')
  }, [loading, syncing, messages, thread.turn, paging, older, error])
  function scale(n: number) {
    const value = Math.min(23, Math.max(15, size + n))
    zoom(value)
    try {
      localStorage.setItem('deck.font', String(value))
    } catch {}
  }
  const scroller = useRef<HTMLDivElement>(null),
    sticky = useRef(restore?.top == null),
    input = useRef<HTMLTextAreaElement>(null)
  // A visit to orders, tasks or the agent's sessions should not discard a
  // file selection, undo stack, open tool details or position in the log.
  const resumeTop = useRef<number | undefined>(restore?.top)
  useLayoutEffect(() => {
    const log = scroller.current
    if (!log || suspended) return
    return () => {
      resumeTop.current = log.scrollTop
    }
  }, [suspended])
  useEffect(() => {
    const log = scroller.current
    if (suspended || !log || loading) return
    // The parent dialog's showModal effect runs after the thread's effects.
    // Wait for that layout before consuming a saved position on a cache hit.
    let active = true
    queueMicrotask(() => {
      if (!active || !log.isConnected) return
      if (sticky.current) log.scrollTop = log.scrollHeight
      else if (resumeTop.current != null) log.scrollTop = resumeTop.current
      resumeTop.current = undefined
    })
    return () => {
      active = false
    }
  }, [suspended, loading])
  const lastReq = useRef({ key: '', text: '', id: '' }),
    creating = useRef('')
  const actorButton = useRef<HTMLButtonElement>(null)
  const [picker, showPicker] = useState<Pick>(),
    [file, setFile] = useState('')
  const [picked, showPicked] = useState<File>()
  const origin = useRef<string | undefined>(undefined)
  const hints = useRef<string[]>([])
  const preview = useCallback((path: string, refs: string[] = [], source?: string, upload?: File) => {
    hints.current = refs
    origin.current = source
    showPicked(upload)
    setFile(path)
  }, [])
  const [models, setModels] = useState<Model[]>([]),
    [model, chooseModel] = useState(restore?.model ?? ''),
    [thinking, think] = useState(restore?.thinking ?? '')
  const [catalogError, setCatalogError] = useState(''),
    [listing, setListing] = useState(false),
    [follow, setFollow] = useState(restore?.top == null)
  const [renderCount, expand] = useState(restore?.renderCount ?? 12)
  const { indexOpen, openIndex, cancelIndex, jumpTo, destination } = useMessageSearch({
    log: scroller,
    sticky,
    messages,
    turn,
    focusTurn,
    follow: setFollow,
    expand,
  })
  const base = s || agent
  const chosen = models.find((m) => m.id === model)
  const levels = chosen?.levels || base.levels || []
  const actual = chosen?.name || s?.model || agent.model || '默认模型'
  const blocked =
    !s &&
    !model &&
    isEngineer(agent.id) &&
    agent.codexBlocked?.filter((id) =>
      id === 'openai' ? agent.modelId?.startsWith('openai/') : agent.runtime === 'codex',
    )
  const thought = thinking || chosen?.thinking || base.thinking
  const items: Record<Exclude<Pick, 'agent'>, Choice[]> = {
    permission: permissions,
    model: [
      { id: '', label: '保持当前模型', detail: base.modelId || base.model || '网关默认' },
      ...models.map((m) => ({
        id: m.id,
        label: m.name,
        detail: m.id + (m.window ? ' · ' + fmt(m.window) + ' 上下文' : '') + (m.available ? '' : ' · 不可用'),
        disabled: !m.available,
      })),
    ],
    thinking: [
      { id: '', label: '跟随默认', detail: depth(chosen?.thinking || base.thinking || '网关默认') },
      ...levels.map((id) => ({ id, label: depth(id), detail: id })),
    ],
  }
  useEffect(() => {
    if (picker !== 'model') return
    let stale = false
    setCatalogError('')
    const key = 'models:' + JSON.stringify([agent.id, s?.id, s?.generation])
    const cached = lists.get<{ models: Model[] }>(key, 15000)
    setListing(!cached)
    if (cached) setModels(cached.models)
    lists
      .read(key, () => api<{ models: Model[] }>('models', { agent: agent.id, id: s?.id }), 15000)
      .then((r) => {
        if (!stale) setModels(r.models)
      })
      .catch((e) => {
        if (!stale) setCatalogError(e.message)
      })
      .finally(() => {
        if (!stale) setListing(false)
      })
    return () => {
      stale = true
    }
  }, [picker, agent.id, s?.id, s?.generation])
  function choose(id: string) {
    showPicker(undefined)
    if (picker === 'model') {
      chooseModel(id)
      think('')
    } else if (picker === 'permission') {
      if (permission === id) return
      const item = permissions.find((p) => p.id === id)!
      confirmAction(
        (s ? '切换权限 · ' : '预设权限 · ') + item.label,
        item.detail + '。仅作用于' + (s ? '当前会话。' : '即将创建的会话。'),
        async () => {
          if (s) {
            await api('permission', {
              id: s.id,
              generation: s.generation,
              permission: id || null,
              previous: permission || null,
              confirm: true,
              requestId: requestId(),
            })
            refresh()
            refreshHistory()
          }
          setPermission(id)
        },
      )
    } else think(id)
    requestAnimationFrame(() => input.current?.focus())
  }
  function branch(quote?: Msg) {
    if (!s?.generation || restricted || posting) return notify('请选择一个可写的父会话')
    confirmAction(
      '新建子会话',
      '新会话权限为「' +
        (permissions.find((p) => p.id === permission)?.label || '未知') +
        '」。' +
        (permission === 'full' ? '可在任意目录执行命令，无需审核。' : '') +
        (quote ? '仅把所选消息前 6000 字引用到新草稿，确认后仍需手动发送。' : '保留父会话，不复制历史消息。'),
      async () => {
        const res = await api('create', {
          agent: agent.id,
          group: s.group,
          parent: s.id,
          parentGeneration: s.generation,
          parentPermission: permission || null,
          confirm: true,
          requestId: requestId(),
        })
        if (quote)
          drafts.set(
            sessionDraft(res),
            '引用父会话中的消息（仅供参考）\n> ' +
              quote.text.slice(0, 6000).replaceAll('\n', '\n> ') +
              '\n\n',
          )
        const branchSession = {
          id: res.id,
          generation: res.generation,
          parent: s.id,
          parentGeneration: s.generation,
          permission: res.permission,
          title: '子会话',
          category: '子任务',
          agent: agent.id,
          model: agent.model,
          levels: agent.levels,
          status: '',
          updated: Date.now(),
        }
        primeHistory(branchSession)
        child(branchSession)
        refresh()
      },
    )
  }
  function accompany() {
    if (!s || !travel || posting) return
    travel(
      s,
      busy
        ? live?.text || ''
        : [...messages].reverse().find((m) => m.role === 'assistant' && !!m.text)?.text || '',
    )
  }
  const restricted = isEngineer(agent.id) || !write || !!s?.readOnly
  const pathBlock =
    restricted || !s?.generation || s.background
      ? '此会话不可修改'
      : busy
        ? '请等待当前任务结束'
        : waiting.length
          ? '请先处理排队消息'
          : paging
            ? '请等待历史读取完成'
            : ''
  function rewind(message?: Msg) {
    if (pathBlock) return notify(pathBlock)
    if (!message?.rewind) return notify('这条消息还没有可用的回退位置，请刷新历史后重试')
    const count = messages.slice(messages.indexOf(message)).filter((m) => m.role === 'user').length
    showPath({ message, count })
  }
  const pickerFile = useRef<HTMLInputElement>(null)
  const [uploads, attach] = useState<File[]>(restore?.uploads ?? [])
  const [shelf, listFiles] = useState(false)
  const [dropping, drag] = useState(false)
  const sessionStamp = s && s.id + ':' + (s.generation || '')
  const priorSession = useRef(sessionStamp)
  useEffect(() => {
    if (priorSession.current && priorSession.current !== sessionStamp) {
      attach([])
      showPicked(undefined)
      listFiles(false)
      setFile('')
    }
    priorSession.current = sessionStamp
  }, [sessionStamp])
  function addFiles(files: FileList | null) {
    if (restricted || posting || !files?.length) return
    const next = [...uploads, ...Array.from(files)]
    try {
      checkFiles(next)
      attach(next)
      lastReq.current.key = ''
      setError('')
      input.current?.focus()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  useEffect(() => {
    if (suspended) return
    function key(e: KeyboardEvent) {
      if (info) {
        if (
          e.altKey &&
          !e.shiftKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.isComposing &&
          e.keyCode !== 229 &&
          e.code === 'KeyY'
        ) {
          e.preventDefault()
          if (!e.repeat) inspect(false)
        }
        return
      }
      if (
        pathTarget ||
        details ||
        document.querySelector(
          'dialog.stationEdit[open],dialog.sessionMenu[open],dialog.groupEditor[open]',
        ) ||
        picker ||
        file ||
        shelf ||
        posting ||
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        document.querySelector('dialog.confirm[open]')
      )
        return
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && ['KeyQ', 'KeyS', 'KeyI'].includes(e.code)) {
        e.preventDefault()
        if (!e.repeat) {
          if (e.code === 'KeyQ') tasks()
          else if (e.code === 'KeyS') treeFocus()
          else collapse()
        }
        return
      }
      if (s && (e.ctrlKey || e.metaKey) && e.code === 'KeyF' && !e.altKey) {
        e.preventDefault()
        if (!e.repeat) openIndex()
        return
      }
      if (indexOpen) return
      if (e.altKey && e.code === 'ArrowUp') {
        e.preventDefault()
        move(-1)
        return
      }
      if (e.altKey && e.code === 'ArrowDown') {
        e.preventDefault()
        move(1)
        return
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.code === 'PageUp' && older && !paging) {
          e.preventDefault()
          if (!e.repeat) earlier()
          return
        }
        if (e.code === 'KeyY' && s && !thread.replaced && !e.shiftKey) {
          e.preventDefault()
          if (!e.repeat) inspect(true)
          return
        }
        if (e.code === 'KeyU' && !restricted) {
          e.preventDefault()
          pickerFile.current?.click()
          return
        }
        if (e.code === 'KeyB' && s) {
          e.preventDefault()
          listFiles(true)
          return
        }
        const kind = (
          { KeyA: 'agent', KeyM: 'model', KeyT: 'thinking', KeyP: 'permission' } as Record<string, Pick>
        )[e.code]
        if (kind) {
          e.preventDefault()
          if (
            kind === 'agent' ||
            (!busy &&
              !restricted &&
              (kind !== 'permission' ||
                (!s?.permissionPending && (!s || !!s.generation) && !waiting.length)) &&
              (kind !== 'model' || !s?.locked) &&
              (kind !== 'thinking' || levels.length > 0))
          )
            showPicker(kind)
        }
        if (s && !e.shiftKey && (e.code === 'KeyZ' || e.code === 'KeyV')) {
          e.preventDefault()
          if (!e.repeat) {
            if (e.code === 'KeyV') showPath('versions')
            else rewind(stages[offsets[current]]?.msg)
          }
          return
        }
        if (e.code === 'KeyW' && travel && s) {
          e.preventDefault()
          accompany()
          return
        }
        if (e.code === 'KeyR' && s) {
          e.preventDefault()
          if (!e.repeat) refreshHistory()
          return
        }
        if (e.code === 'KeyL') {
          e.preventDefault()
          scroller.current?.focus({ preventScroll: true })
        }
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [
    suspended,
    info,
    details,
    indexOpen,
    pathTarget,
    pathBlock,
    s?.id,
    picker,
    file,
    shelf,
    posting,
    busy,
    restricted,
    s?.locked,
    levels.length,
    turn,
    messages,
    travel,
    older,
    paging,
    renderCount,
    s?.permissionPending,
    waiting.length,
  ])
  const initiated = useRef(false)
  useEffect(() => {
    if (thread.submit && !initiated.current) {
      initiated.current = true
      send()
    }
  }, [])
  function edit(value: string) {
    setText(value)
    drafts.set(draftKey, value)
    if (!s && !value.trim()) bases.delete(draftKey)
  }
  function chatCommand(id: string, draft = '') {
    if (posting || restricted) return
    if (id.startsWith('/')) return void send(undefined, id)
    if (id === 'queue' || id === 'steer') {
      if (draft) return void send(id, draft)
      setMode(id)
      edit('')
      input.current?.focus()
      return
    }
    if (uploads.length) {
      setError('请先发送或移除待发送附件，再执行会话命令。')
      return
    }
    if (draft && !['new', 'reset', 'continue'].includes(id)) {
      notify('此命令不接受附加内容')
      return
    }
    edit('')
    if (['model', 'think', 'permissions'].includes(id)) {
      if (busy) return notify('请等待本轮结束')
      if (id === 'permissions' && (s?.permissionPending || waiting.length || (s && !s.generation)))
        return notify('请等待队列结束或刷新会话')
      if (id === 'model' && s?.locked) return notify('网关已锁定模型')
      showPicker(id === 'permissions' ? 'permission' : id === 'model' ? 'model' : 'thinking')
    } else if (id === 'rewind') rewind(stages[offsets[current]]?.msg)
    else if (id === 'versions') s?.generation ? showPath('versions') : notify('请先打开已有会话')
    else if (id === 'branch') branch()
    else if (id === 'sessions') dossier('sessions')
    else if (id === 'files') s ? listFiles(true) : notify('请先打开已有会话')
    else if (id === 'stop') busy ? stop() : notify('没有正在进行的任务')
    else if (id === 'compact') compact(s, refreshHistory)
    else if (id === 'tasks') tasks()
    else if (id === 'continue') {
      if (s) {
        edit(draft)
        input.current?.focus()
      } else dossier('sessions')
    } else fresh(draft)
  }
  const slash = useSlash(text, chatCommand, edit, suspended || restricted ? undefined : agent.id, s, true)
  async function send(via?: 'queue' | 'steer', override?: string) {
    const message = override || text.trim() || (uploads.length ? '请查看所附文件。' : '')
    const cmd = !override && sessionCommand(message, true)
    if (cmd) return chatCommand(cmd.id, cmd.draft)
    if (!message || message === '/' || posting || restricted) return
    setPosting(true)
    setError('')
    let session = s
    try {
      const payload = await Promise.all(uploads.map(readUpload))
      if (!session) {
        creating.current ||= requestId()
        const res = await api('create', {
          agent: agent.id,
          model,
          thinking,
          ...(permission ? { permission, confirm: true } : {}),
          requestId: creating.current,
        })
        session = {
          id: res.id,
          generation: res.generation,
          permission: res.permission,
          title: message.slice(0, 60),
          agent: agent.id,
          model: actual,
          modelId: model || agent.modelId,
          levels,
          thinking: thought,
          status: '',
          updated: Date.now(),
        }
        primeHistory(session)
        drafts.set(sessionDraft(session), message)
        if (bases.has(draftKey)) bases.set(session.id, bases.get(draftKey)!)
        bases.delete(draftKey)
        drafts.delete(draftKey)
        newSession(session)
      }
      const id = session.id
      if (lastReq.current.key !== id || lastReq.current.text !== message)
        lastReq.current = { key: id, text: message, id: requestId() }
      const outgoing = {
        id,
        text: message,
        generation: session.generation,
        ...(payload.length ? { attachments: payload } : {}),
        model: s ? model : '',
        thinking: s ? thinking : '',
        requestId: lastReq.current.id,
        kind: thread.submit ? 'deck' : 'chat',
      }
      const followUp = via || mode
      if ((busy || waiting.length) && followUp === 'queue') {
        queue.add({ ...outgoing, agent: agent.id })
        lastReq.current.key = ''
        edit('')
        attach([])
        notify('已排到下一轮 · 保持此窗口打开')
        return
      }
      const result = await api('send', {
        ...outgoing,
        ...(busy ? { queueMode: 'steer', busy: true, activeRun: live?.run } : {}),
      })
      chooseModel('')
      think('')
      lastReq.current.key = ''
      focusTurn(null)
      sticky.current = true
      setFollow(true)
      drafts.delete(sessionDraft(session))
      attach([])
      setText('')
      // Keep draft bytes available until the gateway echoes the persisted media.
      addMessage(session, {
        text: message,
        role: 'user',
        time: Date.now(),
        ...(uploads.length
          ? {
              files: uploads.map((f) => ({
                path: 'deck-picked:' + requestId(),
                name: f.name,
                size: f.size,
                picked: f,
              })),
            }
          : {}),
      })
      if (!result.followUp) watch({ id, state: 'sending', run: result.run, text: '' })
      else notify(result.queued ? '网关已排队' : '已补充到当前任务')
      sent(session, message, result.run, result.ref)
      refresh()
    } catch (e) {
      setError((e as Error).message)
      notify((e as Error).message.includes('队列') ? (e as Error).message : '发送未确认，请核对历史后重试')
    } finally {
      setPosting(false)
      requestAnimationFrame(() => input.current?.focus({ preventScroll: true }))
    }
  }
  function stop() {
    if (!s) return
    confirmAction('停止本次运行', '仅停止此会话中当前的运行。已经完成的工具操作无法撤回。', async () => {
      await api('abort', { id: s.id, run: live?.run, confirm: true, requestId: requestId() })
      watch({ id: s.id, state: 'aborted', text: '', run: live?.run || '' })
      refresh()
    })
  }
  const exportLog = () =>
    download(
      messages
        .filter((m) => !m.tool && m.role !== 'reasoning')
        .map(
          (m) =>
            '### ' + (m.role === 'user' ? '我' : agent.name) + ' · ' + time(m.time, true) + '\n\n' + m.text,
        )
        .join('\n\n'),
      'Deck-' + (s?.id || 'new').slice(0, 8) + '.md',
    )
  const copy = useCallback(
    async (m: Msg) => {
      try {
        await navigator.clipboard.writeText(m.text)
        notify('已复制消息')
      } catch {
        notify('浏览器未允许剪贴板写入')
      }
    },
    [notify],
  )
  const [playing, setPlaying] = useState<string>()
  const finishing = !!(playing && live?.run === playing && live.state === 'final' && live.text)
  // History can already contain the final reply while the last frames are
  // being painted. Reveal the saved row once, with its normal actions.
  const holdLast =
    finishing && messages.at(-1)?.role === 'assistant' && messages.at(-1)?.text.trim() === live?.text.trim()
  // A final event may be just a notification. Do not treat the last progress
  // message as the answer before the corresponding history read settles.
  const pendingFinal = live?.state === 'final' && !!live.run && settled !== live.run
  const keepLast =
    busy ||
    finishing ||
    pendingFinal ||
    ['aborted', 'error', 'failed', 'timeout', 'cancelled'].includes(live?.state || s?.status || '')
  const { stages, offsets } = useMemo(() => {
    const stages: Step[] = []
    const offsets: number[] = []
    function append(t: ToolCall, idx: number) {
      const group = stages.at(-1)?.tools
      if (group) group.push(t)
      else stages.push({ tools: [t], idx })
    }
    const liveMap = new Map((live?.tools || []).map((t) => [t.id, t]))
    messages.forEach((m, idx) => {
      if (holdLast && idx === messages.length - 1) return
      if (m.tool) {
        const t = m.tool
        append(t.output && t.phase !== 'recorded' ? t : liveMap.get(t.id) || t, idx)
        liveMap.delete(t.id)
      } else {
        if (m.role === 'user') offsets.push(stages.length)
        stages.push({ msg: m, idx })
      }
    })
    if (liveMap.size) {
      const reply =
        stages.at(-1)?.msg?.role === 'assistant' && live?.state === 'final' ? stages.pop() : undefined
      for (const t of liveMap.values()) append(t, messages.length)
      if (reply) stages.push(reply)
    }
    return groupWork(stages, offsets, messages, keepLast)
  }, [messages, live?.tools, live?.state, holdLast, keepLast])
  // Keep the reading exception until the work summary actually appears,
  // even when the status and the saved answer arrive on separate ticks.
  const observed = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    const start = offsets.at(-1)
    const user = start == null ? undefined : stages[start].msg
    if (busy || finishing) observed.current = user && markOf(user)
    else if (start != null && stages[start + 1]?.work) observed.current = undefined
  }, [busy, finishing, stages, offsets])
  const current = turn == null ? offsets.length - 1 : Math.min(turn, offsets.length - 1)
  function move(delta: number) {
    const n = current + delta
    if (n < 0) return
    focusTurn(n >= offsets.length ? null : n)
    sticky.current = true
    setFollow(true)
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }
  // Render the visible tail first. Prepend the rest between frames without moving the reader.
  // One chat stays mounted behind a child panel. If that panel opens a
  // second chat, keep a small snapshot instead of mounting another history.
  useImperativeHandle(snapshot, () => () => ({
    uploads,
    top: sticky.current ? undefined : scroller.current?.scrollTop,
    turn,
    renderCount,
    mode,
    model,
    thinking,
  }))
  const hidden = turn === null ? Math.max(0, stages.length - renderCount) : 0
  useEffect(() => {
    if (indexOpen || !hidden || renderCount >= 120) return
    const handle = window.setTimeout(() => expand((n) => n + 10), 75)
    return () => window.clearTimeout(handle)
  }, [hidden, turn, indexOpen])
  const rows = useMemo(
    () => (turn == null ? stages.slice(hidden) : stages.slice(offsets[current], offsets[current + 1])),
    [turn, stages, hidden, offsets, current],
  )
  const historyRows = useMemo(() => {
    const counts = new Map<string, number>()
    function rowKey(m: Msg) {
      const base = m.role + ':' + (m.seq ?? m.time ?? '') + ':' + m.text.slice(0, 25)
      const n = (counts.get(base) || 0) + 1
      counts.set(base, n)
      return base + ':' + n
    }
    function renderStep({ msg: m, tools, idx: i }: Step) {
      const toolbar = m && (
        <div className="who">
          <b>{m.role === 'user' ? '你' : agent.name}</b>
          <time>{time(m.time, true)}</time>
          {m.rewind && s?.generation && (
            <button
              className="rewindKey"
              disabled={posting || !!pathBlock}
              aria-label="回退到此处"
              title={pathBlock || '回退到此消息之前，重新编辑 · 当前轮 Alt Z'}
              onClick={() => rewind(m)}
            >
              <Rewind size={14} />
              <span>回退</span>
            </button>
          )}
          {s && (
            <button
              title={reading.marks.includes(markOf(m)) ? '移除书签' : '添加书签'}
              aria-pressed={reading.marks.includes(markOf(m))}
              onClick={() => reading.toggle(m)}
            >
              <Bookmark size={14} fill={reading.marks.includes(markOf(m)) ? 'currentColor' : 'none'} />
            </button>
          )}
          {s?.generation && !restricted && (
            <button disabled={posting} title="引用此消息新建子会话" onClick={() => branch(m)}>
              <GitBranch size={14} />
            </button>
          )}
          <button title="复制" onClick={() => copy(m)}>
            <Copy size={13} />
          </button>
        </div>
      )
      return tools ? (
        <Fragment key={'t' + (tools[0]?.id || i)}>
          {tools.some((t) => t.name === 'ask_user') && <Asked calls={tools} />}
          <ToolGroup calls={tools} session={s} preview={s ? preview : undefined} />
        </Fragment>
      ) : m?.role === 'reasoning' ? (
        <Note key={rowKey(m)} text={m.text} />
      ) : (
        m && (
          <div
            data-index={i}
            data-mark={markOf(m)}
            className={'msg ' + m.role}
            key={rowKey(m)}
            onContextMenu={
              m.rewind && !pathBlock && !posting
                ? (e) => {
                    if (
                      e.shiftKey ||
                      window.getSelection()?.toString() ||
                      (e.target as HTMLElement).closest('button,a,pre')
                    )
                      return
                    e.preventDefault()
                    rewind(m)
                  }
                : undefined
            }
          >
            {m.role === 'user' && toolbar}
            <Rich
              text={
                s && m.files?.some((f) => f.line)
                  ? m.text
                      .split('\n')
                      .filter((line) => !m.files?.some((f) => f.line === line.trim()))
                      .join('\n')
                  : m.text
              }
              source={m.source}
              preview={s ? preview : undefined}
            />
            {lecturer && toMap && m.role === 'assistant' && /#L\d+/.test(m.text) && (
              <button className="btn bringMap" onClick={() => toMap(m.text)}>
                带回图谱 ↗
              </button>
            )}
            <FileStrip files={m.files} session={s} preview={s ? preview : undefined} />
            {m.role !== 'user' && toolbar}
          </div>
        )
      )
    }
    return rows.map((row) => {
      const work = row.work
      if (!work) return renderStep(row)
      const followed = observed.current === markOf(work.user) && work.user === stages[offsets.at(-1)!]?.msg
      return (
        <WorkSummary
          key={'work:' + rowKey(work.user) + ':' + work.firstCall}
          work={work}
          reading={followed && !sticky.current}
          reveal={
            destination && work.steps.some((step) => step.idx === destination.index) ? destination : undefined
          }
        >
          {work.steps.map(renderStep)}
        </WorkSummary>
      )
    })
  }, [
    rows,
    destination,
    s,
    agent.name,
    preview,
    copy,
    lecturer,
    toMap,
    reading.marks,
    pathBlock,
    messages,
    restricted,
    posting,
    permission,
    queue.privateMode,
  ])
  const lastTop = useRef(0)
  const touchY = useRef<number | undefined>(undefined)
  const anchor = useRef<{ row: HTMLElement | null; top: number; bottom: number } | undefined>(undefined)
  function rememberPosition() {
    const el = scroller.current
    if (!el?.clientHeight || sticky.current) return
    // Prepending can also regroup tool calls. Keep the existing message in place
    // even if the live reply at the other end grows while the request is pending.
    const row = el.querySelector<HTMLElement>(':scope > [data-mark]')
    anchor.current = {
      row,
      top: row ? row.getBoundingClientRect().top - el.getBoundingClientRect().top : 0,
      bottom: el.scrollHeight - el.scrollTop,
    }
  }
  function earlier() {
    if (!scroller.current || paging || (!hidden && !older)) return
    sticky.current = false
    setFollow(false)
    focusTurn(null)
    if (hidden) {
      rememberPosition()
      expand(stages.length)
      return
    }
    expand(Number.MAX_SAFE_INTEGER)
    // Measure just before the DOM changes, not on every scroll while waiting.
    void loadOlder(rememberPosition)
  }
  function atStart() {
    if (
      turn !== null ||
      suspended ||
      indexOpen ||
      destination ||
      loading ||
      paging ||
      pageError ||
      thread.replaced ||
      (thread.turn && !located.current)
    )
      return
    earlier()
  }
  useLayoutEffect(() => {
    const el = scroller.current
    const saved = anchor.current
    if (paging || !saved) return
    anchor.current = undefined
    if (!el || sticky.current || suspended || indexOpen || destination || turn !== null) return
    if (saved.row && el.contains(saved.row)) {
      el.scrollTop += saved.row.getBoundingClientRect().top - el.getBoundingClientRect().top - saved.top
    } else el.scrollTop = el.scrollHeight - saved.bottom
    lastTop.current = el.scrollTop
  }, [paging, messages, hidden])
  const followTail = useCallback(() => {
    if (sticky.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [])
  // The dialog opens in a passive effect. Cached rows have no layout until showModal().
  useEffect(followTail, [
    messages,
    live?.tools,
    loading,
    turn,
    hidden,
    followTail,
    waiting.length,
    busy,
    finishing,
    keepLast,
  ])
  function updateFollow(el: HTMLDivElement) {
    if (indexOpen) return
    // When reading from the keyboard, even one step up should pause live following.
    const threshold = el.matches(':focus-within') ? 4 : 84
    sticky.current = el.scrollHeight - el.scrollTop - el.clientHeight < threshold
    setFollow(sticky.current)
  }
  const isEnd = turn === null || current >= offsets.length - 1
  const baseDir = bases.get(s?.id || draftKey)
  const speaking = busy
    ? live?.tools?.some((t) => t.phase === 'running')
      ? '正在使用工具'
      : live?.text
        ? '正在回复'
        : '正在思考'
    : restricted
      ? '只读会话'
      : '等待指令'
  const stateLabel = s?.title || '新建会话'
  function back() {
    if (indexOpen) return cancelIndex()
    if (!posting && s && scroller.current) reading.remember(scroller.current, turn === null && sticky.current)
    if (!posting) close()
  }
  useImperativeHandle(controls, () => ({ back, focus: () => input.current?.focus({ preventScroll: true }) }))
  useLayoutEffect(() => {
    setShell((prev) =>
      prev.posting === posting && prev.busy === !!busy && prev.speaking === speaking
        ? prev
        : { posting, busy: !!busy, speaking },
    )
  }, [posting, busy, speaking, setShell])
  useLayoutEffect(() => {
    if (!suspended && !restore) input.current?.focus({ preventScroll: true })
  }, [])
  return (
    <>
      <section
        className={'speechZone' + (dropping ? ' dropping' : '')}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault()
            if (!restricted && !posting) drag(true)
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) drag(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          drag(false)
          addFiles(e.dataTransfer.files)
        }}
      >
        <div className="speech">
          <div className="speechTitle">
            <button className="ico openRail" disabled={posting} title="会话树 · Alt+S" onClick={treeFocus}>
              <PanelLeftOpen size={17} />
            </button>
            <h2 className="crop fill" title={stateLabel}>
              {agent.name} <span> / {stateLabel}</span>
            </h2>
            <button
              className="ico openDetails"
              disabled={posting}
              title="会话详情与任务追踪"
              onClick={() => showDetails(true)}
            >
              <PanelRightOpen size={17} />
            </button>
            {s && (
              <button
                className="ico indexKey"
                title="检索对话与书签 · Ctrl+F"
                onClick={openIndex}
                aria-expanded={indexOpen}
              >
                <Search size={16} />
              </button>
            )}
            <button disabled={posting} title="查看已发指令" className="travel ordersLink" onClick={outbox}>
              已发指令
            </button>
            <button
              disabled={posting}
              title="该智能体的会话"
              className="travel"
              onClick={() => dossier('sessions')}
            >
              会话
            </button>
            {s && travel && (
              <button className="travel" title="带着回复漫游 · Alt W" disabled={posting} onClick={accompany}>
                随行
              </button>
            )}
            <button className="ico typeSize" onClick={() => scale(-1)} title="缩小字号">
              <Minus size={14} />
            </button>
            <small className="typeSize">{size}</small>
            <button className="ico typeSize" onClick={() => scale(1)} title="放大字号">
              <Plus size={14} />
            </button>
            {s && (
              <>
                <button
                  className={'ico ' + (pinned ? 'cyan' : '')}
                  title={pinned ? '取消固定' : '固定到空间'}
                  onClick={() => pin(s)}
                >
                  {pinned ? <PinOff size={16} /> : <Pin size={16} />}
                </button>
                {s.generation && (
                  <button
                    className="ico versionKey"
                    title="会话版本 · Alt V"
                    aria-keyshortcuts="Alt+V"
                    aria-label="会话版本"
                    onClick={() => showPath('versions')}
                    disabled={posting}
                  >
                    <History size={16} />
                  </button>
                )}
                <button className="ico" title="导出最近消息" disabled={!messages.length} onClick={exportLog}>
                  <Download size={16} />
                </button>
                <button
                  className="ico"
                  title="刷新历史"
                  aria-keyshortcuts="Alt+R"
                  aria-label={syncing ? '正在同步历史' : '刷新历史 · Alt+R'}
                  onClick={refreshHistory}
                >
                  <RefreshCw size={15} className={syncing ? 'spin' : undefined} />
                </button>
              </>
            )}
            <button className="ico close" title="离开对话" onClick={back} disabled={posting}>
              <X size={19} />
            </button>
          </div>
          {indexOpen && (
            <MessageIndex
              messages={messages}
              suspended={suspended}
              marks={reading.marks}
              last={reading.last}
              older={!!older}
              error={error}
              paging={paging}
              load={loadOlder}
              close={() => cancelIndex()}
              go={jumpTo}
              agent={agent.name}
              size={size}
            />
          )}
          <div
            style={{ fontSize: size }}
            className="scroll log"
            tabIndex={0}
            aria-label="对话记录"
            aria-keyshortcuts="Alt+L j k d u t Shift+t [ ]"
            onKeyDown={(e) => {
              const el = e.currentTarget
              const atTop = el.scrollTop <= 0
              readChat(e.nativeEvent, el)
              if (e.nativeEvent.defaultPrevented) updateFollow(el)
              if (
                atTop &&
                !e.altKey &&
                !e.metaKey &&
                !e.ctrlKey &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                ['k', 'u', 'ArrowUp', 'PageUp', 'Home'].includes(e.key) &&
                !(e.target as HTMLElement).closest('pre')
              )
                atStart()
            }}
            ref={scroller}
            onLoadCapture={(e) => {
              if (e.target instanceof HTMLImageElement) followTail()
            }}
            onScroll={(e) => {
              const el = e.currentTarget
              const up = el.scrollTop < lastTop.current
              lastTop.current = el.scrollTop
              updateFollow(el)
              if (up && el.scrollTop <= 16) atStart()
            }}
            onWheel={(e) => {
              if (
                e.deltaY < 0 &&
                !e.ctrlKey &&
                e.currentTarget.scrollTop <= 0 &&
                !(e.target as HTMLElement).closest('pre')
              )
                atStart()
            }}
            onTouchStart={(e) => {
              touchY.current = e.touches[0]?.clientY
            }}
            onTouchMove={(e) => {
              if (
                touchY.current != null &&
                e.touches.length === 1 &&
                e.touches[0].clientY - touchY.current > 16 &&
                e.currentTarget.scrollTop <= 0
              ) {
                touchY.current = undefined
                atStart()
              }
            }}
          >
            {posting && !messages.length && !busy ? (
              <Empty loading>正在发送…</Empty>
            ) : loading ? (
              <Empty loading>读取会话记录…</Empty>
            ) : (
              !messages.length &&
              !older &&
              !busy &&
              !error && (
                <div className="intro launchSpeech">
                  {!s && engineer && !model && agent.runtime === 'codex' ? (
                    <span className="engineerTag">
                      <Cpu size={15} /> {agent.name.toUpperCase()}　/　{agent.model}
                    </span>
                  ) : (
                    <span className="speechWave">
                      {Array.from({ length: 21 }, (_, i) => (
                        <i
                          key={i}
                          style={{
                            height: 6 + 18 * Math.sin(i * 0.62) ** 2,
                            animationDelay: i * -0.17 + 's',
                          }}
                        />
                      ))}
                    </span>
                  )}
                  <b>
                    {s
                      ? '这个会话还没有文字消息'
                      : lecturer
                        ? '我是砚舟。今天想读懂哪段代码？'
                        : engineer
                          ? '一起看看代码。'
                          : '我在。想一起做点什么？'}
                  </b>
                  <p>
                    {baseDir
                      ? '路径已写入草稿，工作目录和访问权限保持不变。'
                      : lecturer
                        ? '从书院带来一门课，或贴一段脱敏代码。我会先请你猜，再一起核对。'
                        : engineer
                          ? '独立的 OpenClaw 会话 · 可附上文件，或从项目目录发起审查。'
                          : '输入消息开始对话，或先选一个起点。'}
                  </p>
                  {blocked && blocked.length > 0 && (
                    <details className="codexWarning">
                      <summary>本机已禁用 {blocked.join('、')} 插件 · 查看接入步骤</summary>
                      <p>请先确认网关允许使用该插件，再为 {agent.name} 单独登录。重启 Deck 后重新检测。</p>
                      <code>openclaw models auth login --agent {agent.id} --provider openai</code>
                    </details>
                  )}
                  {!s && !restricted && !text && (
                    <div className="starters">
                      {(lecturer
                        ? ['带我寻找项目入口', '如何追踪一次请求？', '出一道读码练习题']
                        : engineer
                          ? Object.keys(engineeringPrompts)
                          : ['规划今天的工作', '检查项目进度', '整理最近的文件']
                      ).map((q) => (
                        <button
                          key={q}
                          onClick={() => {
                            edit(engineeringPrompts[q] || q)
                            input.current?.focus()
                          }}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            )}
            {older && turn === null && !indexOpen && (paging || pageError) && (
              <div className="readingOlder" role="status">
                {paging ? (
                  '正在加载更早记录…'
                ) : (
                  <button
                    onClick={() => {
                      scroller.current?.focus({ preventScroll: true })
                      earlier()
                    }}
                  >
                    加载失败，点击重试
                  </button>
                )}
              </div>
            )}
            {historyRows}
            {isEnd &&
              busy &&
              live?.note &&
              !messages.slice(-4).some((m) => m.role === 'reasoning' && m.text === live.note) && (
                <Note text={live.note} />
              )}
            {isEnd &&
              !busy &&
              !finishing &&
              live?.state === 'final' &&
              live.text &&
              settled !== live.run &&
              messages.at(-1)?.text !== live.text && (
                <div className="msg assistant">
                  <div className="who">
                    <b>{agent.name}</b>
                  </div>
                  <Rich text={live.text} preview={preview} />
                  {lecturer && toMap && /#L\d+/.test(live.text) && (
                    <button className="btn bringMap" onClick={() => toMap(live.text!)}>
                      带回图谱 ↗
                    </button>
                  )}
                </div>
              )}
            {isEnd && (busy || finishing) && (
              <div className="msg">
                <div className="who cyan">
                  {busy && <LoaderCircle className="spin" size={16} />}
                  {agent.name}
                  {busy && ' ' + speaking}
                </div>
                <StreamingReply
                  key={JSON.stringify([s?.id, s?.generation, live?.run])}
                  live={live}
                  playing={setPlaying}
                  preview={preview}
                  follow={followTail}
                />
              </div>
            )}
          </div>
          {offsets.length > 0 && (
            <div className="turns">
              <button title="上一轮 · Alt ↑" onClick={() => move(-1)} disabled={current < 1}>
                <ChevronLeft size={16} />
              </button>
              <button
                title="切换单轮阅读与完整记录"
                onClick={() => focusTurn(turn === null ? current : null)}
              >
                <History size={14} />
                {turn == null ? offsets.length + ' 轮对话' : current + 1 + ' / ' + offsets.length + ' · 单轮'}
              </button>
              <button title="下一轮 · Alt ↓" onClick={() => move(1)} disabled={turn == null}>
                <ChevronRight size={16} />
              </button>
              <span className="fill" />
              <button
                className="readLog"
                title="聚焦对话记录 · Alt L"
                onClick={() => scroller.current?.focus({ preventScroll: true })}
              >
                <kbd>Alt L</kbd> 阅读
              </button>
              <span
                className="logKeys"
                title="J K 滚动 · D U 半屏 · [ ] 切换工具组 · T 展开或收起 · Shift T 收起全部 · Alt I 输入"
              >
                <span>J K 滚动</span>　D U 半屏{rows.some((row) => row.tools || row.work) && '　T 过程与工具'}
                {!restricted && '　Alt I 输入'}
              </span>
              <span className="fill" />
              {s?.tokens != null && (
                <small>
                  {fmt(s.tokens)} / {fmt(s.budget)} tokens
                </small>
              )}
              {(!follow || turn !== null) && (
                <button
                  className="latest"
                  onClick={() => {
                    focusTurn(null)
                    sticky.current = true
                    setFollow(true)
                    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
                  }}
                >
                  <ListEnd size={16} />
                  最新
                </button>
              )}
            </div>
          )}
        </div>
        {thread.replaced ? (
          <p role="alert" className="warn">
            会话已重置，请复制需要保留的草稿，再从会话列表重新打开。
          </p>
        ) : (
          (error || live?.error) && <p className="warn">{error || live?.error}</p>
        )}
        {s?.generation && !thread.replaced && !s.archived && (
          <Questions
            key={s.generation}
            session={s}
            locked={restricted || posting}
            signal={live?.tools?.find((t) => t.name === 'ask_user' && t.phase === 'running')?.id}
          />
        )}
        <div className="writeBox">
          {baseDir && (
            <span className="basePath crop" title={baseDir}>
              <FileText size={13} />
              {baseDir}
            </span>
          )}
          <input
            ref={pickerFile}
            hidden
            type="file"
            multiple
            accept={accept}
            onChange={(e) => {
              addFiles(e.currentTarget.files)
              e.currentTarget.value = ''
            }}
          />
          {!!uploads.length && (
            <DraftFiles
              files={uploads}
              open={(f) => preview(f.name, [], undefined, f)}
              locked={posting}
              remove={(i) => {
                attach(uploads.filter((_, k) => k !== i))
                lastReq.current.key = ''
                setError('')
              }}
            />
          )}
          {waiting.length > 0 && (
            <div className="pendingTurns" aria-label="本窗口待发送">
              {waiting.map((t, index) => (
                <div key={t.payload.requestId}>
                  <ListOrdered size={14} />
                  <b>{index + 1}</b>
                  <span className="crop fill">
                    {t.payload.text}
                    {t.payload.attachments?.length ? ' · 含附件' : ''}
                  </span>
                  {t.blocked && (
                    <small className="coral crop" title={t.blocked}>
                      {t.blocked}
                    </small>
                  )}
                  <button
                    disabled={restricted || t.sending || posting || t.payload.generation !== s?.generation}
                    onClick={() => void queue.deliver(t, busy)}
                  >
                    {t.sending ? '发送中' : busy ? '立即补充' : '现在发送'}
                  </button>
                  <TicketActions queue={queue} ticket={t} />
                  <button title="移出队列" disabled={t.sending} onClick={() => queue.remove(t)}>
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="chatControls">
            <button
              ref={actorButton}
              aria-haspopup="dialog"
              aria-expanded={picker === 'agent'}
              aria-keyshortcuts="Alt+A"
              onClick={() => showPicker('agent')}
              title="切换智能体 · Alt A"
              disabled={posting}
            >
              <Portrait item={{ agent: agent.id }} agents={agents} />
              <span className="crop">{agent.name}</span>
              <ChevronDown />
            </button>
            <button
              onClick={() => showPicker('model')}
              title={s?.locked ? '网关已锁定模型' : '选择会话模型 · Alt M'}
              disabled={restricted || busy || posting || s?.locked}
            >
              <Cpu />
              <span className="crop">{actual}</span>
              <ChevronDown />
            </button>
            <button
              onClick={() => showPicker('thinking')}
              title="思考等级 · Alt T"
              disabled={restricted || busy || posting || !levels.length}
            >
              <BrainCircuit />
              <span className="crop">
                {levels.length ? '思考 · ' + depth(thought || '默认') : '无思考选项'}
              </span>
              <ChevronDown />
            </button>
            <button
              className={'permBtn ' + permission}
              title="会话权限 · Alt P"
              disabled={
                busy ||
                posting ||
                restricted ||
                !!s?.permissionPending ||
                !!waiting.length ||
                !!(s && !s.generation)
              }
              onClick={() => showPicker('permission')}
            >
              <Shield />
              <span>
                {s?.permissionPending
                  ? '变更中'
                  : permissions.find((p) => p.id === permission)?.label || '未知权限'}
              </span>
            </button>
            {s && (
              <button
                className="branchBtn"
                title="新建子会话 · /branch"
                aria-label="新建子会话"
                onClick={() => branch()}
                disabled={restricted || posting || !s.generation}
              >
                <GitBranch />
              </button>
            )}
            {s && !thread.replaced && (
              <button
                className="usageKey"
                title="会话信息 · Alt Y"
                aria-label="会话信息"
                aria-keyshortcuts="Alt+Y"
                aria-haspopup="dialog"
                disabled={posting}
                onClick={() => inspect(true)}
              >
                <Gauge size={16} />
                <span>会话信息</span>
                <kbd>Alt Y</kbd>
              </button>
            )}
            <button
              className="uploadBtn"
              aria-label="添加附件"
              title="添加附件 · Alt U · 也可粘贴或拖入 · 最多 8 个，共 16 MiB"
              disabled={restricted || posting}
              onClick={() => pickerFile.current?.click()}
            >
              <Paperclip />
              <span>附件</span>
            </button>
            {s && (
              <button
                className="shelfBtn"
                title="会话附件 · Alt B"
                aria-label="会话附件"
                onClick={() => listFiles(true)}
              >
                <FolderOpen />
              </button>
            )}
          </div>
          {model && s && <div className="switchHint">发送时将此会话切换至 {model}，会话后续沿用该模型。</div>}
          {slash.list}
          <div className="composer">
            <textarea
              ref={input}
              onFocus={() => {
                if (indexOpen) cancelIndex(false)
              }}
              aria-keyshortcuts="Alt+I"
              autoFocus
              disabled={(restricted && !thread.replaced) || posting}
              readOnly={thread.replaced}
              placeholder={
                restricted
                  ? '会话只读或网关离线'
                  : busy
                    ? mode === 'queue'
                      ? 'Enter 排队 · Ctrl Enter 补充'
                      : 'Enter 补充 · Ctrl Enter 排队'
                    : '输入指令，Enter 发送，Shift + Enter 换行'
              }
              rows={2}
              maxLength={32000}
              value={text}
              onPaste={(e) => {
                if (e.clipboardData.files.length) {
                  e.preventDefault()
                  addFiles(e.clipboardData.files)
                }
              }}
              onChange={(e) => edit(e.target.value)}
              onKeyDown={(e) => {
                if (slash.key(e)) return
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  if (!e.repeat && e.keyCode !== 229)
                    void send(
                      busy && (e.ctrlKey || e.metaKey) ? (mode === 'queue' ? 'steer' : 'queue') : undefined,
                    )
                }
              }}
            />
            {busy && (
              <>
                <button
                  className="followMode"
                  disabled={restricted || posting}
                  onClick={() => {
                    setMode(mode === 'steer' ? 'queue' : 'steer')
                    input.current?.focus()
                  }}
                  title="点击切换 · Enter 使用当前方式，Ctrl / ⌘ Enter 使用另一种"
                >
                  {mode === 'queue' ? <ListOrdered size={16} /> : <CornerDownLeft size={16} />}
                  {mode === 'queue' ? '排队' : '补充'}
                  <ChevronDown size={12} />
                </button>
                <button className="stopRun" title="停止运行" disabled={restricted || posting} onClick={stop}>
                  <Square size={15} />
                </button>
              </>
            )}
            <button
              className="send"
              title={busy ? (mode === 'queue' ? '排到下一轮' : '补充当前任务') : '发送'}
              disabled={restricted || (!text.trim() && !uploads.length) || posting}
              onClick={() => void send()}
            >
              {posting ? (
                <LoaderCircle className="spin" />
              ) : busy && mode === 'queue' ? (
                <ListOrdered size={18} />
              ) : (
                <ArrowUp size={21} />
              )}
            </button>
          </div>
        </div>
      </section>
      <TaskDock
        rail={rail}
        track={tasks}
        locked={posting || suspended}
        session={thread.replaced ? undefined : s}
        busy={busy}
        preview={preview}
        opened={details}
        close={() => showDetails(false)}
      />
      {info && s && !thread.replaced && (
        <SessionInfo
          key={s.generation}
          session={s}
          messages={messages}
          older={older}
          live={live?.tools}
          close={() => inspect(false)}
        />
      )}
      {shelf && s && (
        <AttachmentShelf session={s} rows={messages} preview={preview} close={() => listFiles(false)} />
      )}
      {picker === 'agent' ? (
        <AgentPicker
          chat
          anchor={actorButton}
          agents={agents}
          current={agent}
          close={() => {
            showPicker(undefined)
            input.current?.focus()
          }}
          choose={(next) => {
            showPicker(undefined)
            switchAgent(next)
          }}
        />
      ) : (
        picker && (
          <Chooser
            kind={picker}
            items={items[picker]}
            current={picker === 'permission' ? permission : picker === 'model' ? model : thinking}
            choose={choose}
            close={() => {
              showPicker(undefined)
              input.current?.focus()
            }}
            loading={picker === 'model' && listing}
            error={picker === 'model' ? catalogError : undefined}
          />
        )
      )}
      {file && (s || picked) && (
        <FilePreview
          picked={picked}
          sourceRef={origin.current}
          hints={hints.current}
          path={picked?.name || file}
          base={baseDir}
          id={s?.id}
          generation={s?.generation}
          close={() => preview('')}
        />
      )}
      {pathTarget && s && (
        <HistoryDialog
          target={pathTarget}
          session={s}
          blocked={pathBlock}
          dirty={!!text || !!uploads.length}
          privateMode={queue.privateMode}
          pending={setPosting}
          close={() => showPath(undefined)}
          done={(draft) => {
            showPath(undefined)
            lastReq.current.key = ''
            if (draft) {
              edit(draft.text)
              attach(draft.files)
              if (draft.missing) setError('部分附件无法恢复，请重新添加后发送。')
            }
            located.current = true
            anchor.current = undefined
            focusTurn(null)
            sticky.current = true
            setFollow(true)
            setFile('')
            listFiles(false)
            refresh()
            notify(
              pathTarget === 'versions'
                ? '已切换会话版本'
                : draft
                  ? '已回退，编辑后再发送'
                  : '已回退，保留了原草稿',
            )
            requestAnimationFrame(() => input.current?.focus({ preventScroll: true }))
          }}
        />
      )}
    </>
  )
}
