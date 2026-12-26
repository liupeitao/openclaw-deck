import { useEffect, useState, useRef, useCallback, useMemo, type RefObject } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  Clock3,
  FileSearch,
  RadioTower,
  ScanLine,
  ShieldAlert,
  X,
} from 'lucide-react'
import { api, matches, type Live, type Session, type Agent } from './api'
import { type Order, type Detail, stateOf, underway, who } from './orders'
import { parseRef, attachments } from './links'
import { Avatar, Modal, Empty, SearchBox } from './ui'
import { FilePreview } from './content'
import { bases } from './chat'
import { missionTurns, sessionStatus } from './progress'

const storage = 'oc.deck:acknowledged'
function readAcknowledged() {
  try {
    const value = JSON.parse(sessionStorage.getItem(storage) || '[]')
    if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string').slice(-150)
  } catch {}
  return [] as string[]
}
const isRunning = (o: Order, live?: Live) => !o.endedAt && !!o.run && underway(stateOf(o, live))
const seconds = (ms: number) => {
  const n = Math.max(0, Math.floor(ms / 1000))
  return (
    (n >= 3600 ? Math.floor(n / 3600) + '时' : '') +
    (n >= 60 ? Math.floor((n % 3600) / 60) + '分' : '') +
    (n % 60) +
    '秒'
  )
}
export function useMissions(
  orders: Order[],
  live: Record<string, Live>,
  sessions: Session[],
  refresh: () => void,
) {
  const [acks, setAcks] = useState(readAcknowledged)
  const [visible, show] = useState(!document.hidden)
  useEffect(() => {
    function changed() {
      show(!document.hidden)
    }
    document.addEventListener('visibilitychange', changed)
    return () => document.removeEventListener('visibilitychange', changed)
  }, [])
  const ack = useCallback((ref: string) => {
    setAcks((old) => (old.includes(ref) ? old : [...old.slice(-149), ref]))
  }, [])
  useEffect(() => {
    try {
      sessionStorage.setItem(storage, JSON.stringify(acks))
    } catch {}
  }, [acks])
  const turns = useMemo(() => missionTurns(orders), [orders])
  const running = turns.filter((o) => isRunning(o, live[o.id]))
  const pending = turns
    .filter((o) => o.endedAt && o.state !== 'aborted' && !o.refs.some((ref) => acks.includes(ref)))
    .sort((a, b) => a.endedAt! - b.endedAt!)
  const external = sessions.filter(
    (s) =>
      sessionStatus(s, live[s.id]) === 'running' &&
      !running.some((o) => o.id === s.id) &&
      !orders.some((o) => o.id === s.id && o.endedAt && o.endedAt >= s.updated),
  )
  // Reconcile missing completion events only for runs already tracked here.
  const reconcile = turns
    .filter(
      (o) =>
        o.run &&
        !o.endedAt &&
        ['active', 'accepted', 'unknown'].includes(o.state) &&
        !sessions.some((s) => s.id === o.id && s.status === 'running'),
    )
    .map((o) => o.ref)
    .join(',')
  useEffect(() => {
    if (!visible || !reconcile) return
    const candidates = reconcile.split(',')
    let i = 0,
      stale = false
    const timer = setInterval(async () => {
      if (i >= candidates.length * 3) {
        clearInterval(timer)
        return
      }
      const next = candidates[i++ % candidates.length]
      const d = await api<Detail>('order', { ref: next }).catch(() => undefined)
      if (!stale && d?.state === 'replied') refresh()
    }, 10000)
    return () => {
      stale = true
      clearInterval(timer)
    }
  }, [reconcile, visible, refresh])
  return { running, pending, external, visible, ack, active: running.length + external.length }
}
type Missions = ReturnType<typeof useMissions>
type Props = {
  tasks: Missions
  agents: Agent[]
  live: Record<string, Live>
  privateMode: boolean
  inspect: (ref: string) => void
  resume: (s: Session) => void
}
export function MissionRows({
  tasks,
  agents,
  live,
  privateMode,
  inspect,
  resume,
  small = false,
  query = '',
}: Props & { small?: boolean; query?: string }) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (!tasks.active) return
    const i = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(i)
  }, [tasks.active])
  const entries = [...tasks.running, ...tasks.pending, ...tasks.external].filter((r) => {
    if (!query.trim()) return true
    const order = 'ref' in r ? r : undefined
    const agent = agents.find((a) => a.id === r.agent)
    const name = order ? who(order, agents) : agent?.name
    return matches(
      query,
      r.agent,
      name,
      r.id.slice(0, 6),
      order?.endedAt ? (order.state === 'error' ? '需关注 异常' : '汇报 待查看') : '执行中',
      ...(privateMode ? [] : [...(order?.prompts || []), r.title, order?.currentTool]),
    )
  })
  if (query && !entries.length) return <Empty>没有匹配的任务</Empty>
  return (
    <>
      {entries.slice(0, small ? 4 : undefined).map((r) => {
        const order = 'ref' in r ? r : undefined
        const evt = live[r.id] && (!order || live[r.id].run === order.run) ? live[r.id] : undefined
        const end = order?.endedAt
        const activeTool = evt?.tools?.filter((t) => t.phase === 'running').at(-1)?.name || order?.currentTool
        const count = Math.max(evt?.tools?.length || 0, order?.toolCount || 0)
        const stage = end
          ? 4
          : activeTool
            ? 2
            : evt?.state === 'delta' && evt.text
              ? 3
              : count || order?.state === 'active' || !order
                ? 2
                : 1
        const warn = order?.state === 'error'
        const detail = end
          ? warn
            ? '需关注'
            : order?.to
              ? '转达汇报'
              : '待查看'
          : activeTool
            ? '工具 · ' + activeTool
            : stage === 3
              ? '正在回复'
              : stage === 1
                ? '已提交'
                : '执行中'
        const actor = agents.find((a) => a.id === r.agent)
        const name = order ? who(order, agents) : actor?.name || r.agent
        const title = order?.prompts.at(-1) || r.title || '会话任务'
        const since = order?.at || ('started' in r ? r.started : undefined)
        return (
          <button
            key={order?.ref || r.id}
            className={
              (small ? 'missionRow ' : 'missionRow row ') + (end ? (warn ? 'trouble' : 'landed') : 'inflight')
            }
            onClick={() => ('ref' in r ? inspect(r.ref) : resume(r))}
          >
            {actor ? <Avatar index={agents.indexOf(actor)} agent={actor} /> : <RadioTower size={20} />}
            <span className="missionInfo">
              <b>
                <span className="crop">{name}</span>
                {!!since && (
                  <time>
                    <Clock3 size={11} />
                    {seconds((end || now) - since)}
                  </time>
                )}
              </b>
              <span className="crop missionTitle">{privateMode ? '会话 ' + r.id.slice(0, 6) : title}</span>
              <span className="missionPhase">
                <span className="crop">{privateMode && activeTool && !end ? '使用工具' : detail}</span>
                {order && order.refs.length > 1 && <em>补充 {order.refs.length - 1}</em>}
                {count > 0 && <em>工具 {count}</em>}
              </span>
              <span className="milestones" aria-hidden="true">
                {[1, 2, 3, 4].map((n) => (
                  <i key={n} className={n <= stage ? 'lit' : ''} />
                ))}
              </span>
            </span>
            {!small && <ChevronRight size={17} />}
          </button>
        )
      })}
    </>
  )
}
export function Tracker({
  expanded,
  open,
  close,
  history,
  ...props
}: Props & { expanded: boolean; open: () => void; close: () => void; history: () => void }) {
  const { active, pending } = props.tasks
  const [query, search] = useState('')
  useEffect(() => {
    if (!expanded) search('')
  }, [expanded])
  if (expanded)
    return (
      <Modal title="任务追踪" variant="missions" onClose={close}>
        <div className="missionStats">
          <b>{active} 执行中</b>
          <span>{pending.length} 待查看</span>
          <button onClick={history}>
            全部已发指令 <ArrowUpRight size={14} />
          </button>
        </div>
        <div className="tools">
          <SearchBox
            value={query}
            change={search}
            hint={props.privateMode ? '搜索角色、状态或会话编号' : '搜索任务、角色或状态'}
          />
        </div>
        <div className="missionRows scroll list">
          {active || pending.length ? (
            <MissionRows {...props} query={query} />
          ) : (
            <Empty>暂无执行中的任务或待查看的汇报</Empty>
          )}
        </div>
        <div className="phaseGuide">已提交　→　执行中　→　正在回复　→　已结束</div>
      </Modal>
    )
  return (
    <aside className="questDock hud">
      <button className="questHead" onClick={open} title="展开任务追踪 · U">
        <ScanLine size={17} />
        <b>任务追踪</b>
        <span>{active} 执行中</span>
        {!!pending.length && <strong>{pending.length} 汇报</strong>}
        <kbd>U</kbd>
      </button>
      <div className="missionRows">
        <MissionRows small {...props} />
      </div>
      {active + pending.length > 4 && (
        <button className="moreQuests" onClick={open}>
          其余 {active + pending.length - 4} 条 <ChevronRight size={12} />
        </button>
      )}
    </aside>
  )
}

export function ReturnSignal({
  row,
  anchor,
  agents,
  privateMode,
  open,
  dismiss,
  preview,
  waiting,
  reply,
  replyRef,
  turnRef,
  expand,
}: {
  row: Order
  anchor: RefObject<HTMLDivElement | null>
  agents: Agent[]
  privateMode: boolean
  open: () => void
  dismiss: () => void
  preview: (value: boolean) => void
  waiting: number
  reply?: (session?: Session) => void
  replyRef: RefObject<HTMLButtonElement | null>
  turnRef: RefObject<HTMLButtonElement | null>
  expand: (detail?: Detail) => void
}) {
  const [data, set] = useState<Detail>()
  const [file, view] = useState('')
  const [failed, fail] = useState(false)
  const root = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (privateMode) return
    let gone = false,
      timeout = 0,
      n = 0
    async function load() {
      const d = await api<Detail>('order', { ref: row.ref }).catch(() => undefined)
      if (gone) return
      if (d) set(d)
      if (!d) fail(true)
      else if (!d.answer && !d.error && ++n <= 3) timeout = window.setTimeout(load, n * 1200)
    }
    void load()
    return () => {
      gone = true
      clearTimeout(timeout)
    }
  }, [row.ref, privateMode])
  const files = attachments(data?.answer || '')
  const text = (data?.error || data?.answer || '')
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(^|\n)#+\s|\*\*|`/g, '')
    .trim()
  const error = row.state === 'error'
  const name = agents.find((a) => a.id === row.agent)?.name || row.agent
  const Icon = error ? ShieldAlert : RadioTower
  return (
    <>
      <div
        className={'returnSignal fieldBalloon' + (error ? ' warning' : '')}
        ref={anchor}
        data-agent={row.agent}
        data-report={row.ref}
      >
        <div className="floatName">
          <Icon size={16} />
          <b className="crop">{name}</b>
          <small>{error ? '执行异常' : row.to ? '转达汇报' : '任务汇报'}</small>
          <button aria-label="收下汇报" onClick={dismiss}>
            <X size={15} />
          </button>
        </div>
        <button ref={root} className="floatCopy" onClick={open} title="查看汇报结果 · L">
          {!privateMode && <span className="crop">{row.text || data?.text}</span>}
          <strong aria-live="polite">
            {privateMode
              ? '有一条新的汇报'
              : text.slice(0, 160) ||
                (failed
                  ? '暂时无法读取，打开记录核对'
                  : data
                    ? '任务已结束，打开记录查看详情'
                    : '正在读取汇报…')}
          </strong>
        </button>
        {!privateMode && !!data?.session && !!files.length && (
          <div className="loot">
            {files.slice(0, 2).map((f) => (
              <button
                key={f}
                title={'预览 ' + f}
                onClick={() => {
                  view(f)
                  preview(true)
                }}
              >
                <FileSearch size={14} />
                <span className="crop">{parseRef(f).path.split('/').pop()}</span>
              </button>
            ))}
          </div>
        )}
        <div className="floatActions">
          <button ref={turnRef} className="fieldSay" onClick={() => expand(data)}>
            <kbd>T</kbd>展开会话
            <ArrowUpRight size={14} />
          </button>
          {reply && data?.session && !data.session.readOnly && !privateMode && (
            <button ref={replyRef} onClick={() => reply(data.session)}>
              <kbd>X</kbd>追问
            </button>
          )}
          <button onClick={dismiss}>
            <Check size={14} />
            {waiting > 1 ? '下一份 · ' + (waiting - 1) : '收到'}
          </button>
        </div>
      </div>
      {file && (
        <FilePreview
          path={file}
          hints={files}
          base={bases.get(row.id)}
          id={row.id}
          close={() => {
            view('')
            preview(false)
            root.current?.focus({ preventScroll: true })
          }}
        />
      )}
    </>
  )
}
