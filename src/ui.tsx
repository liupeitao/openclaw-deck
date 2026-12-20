import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Activity,
  CalendarClock,
  Check,
  CircleAlert,
  CircleCheck,
  Clock3,
  LoaderCircle,
  MessageSquare,
  Radio,
  Search,
  X,
} from 'lucide-react'
import { time, status, failed, type Session, type Job, type Agent } from './api'
const palette = ['#ff543e', '#4ad5fd', '#bf96ff', '#72eeac', '#ffb54d', '#96aaff', '#f199d3']
const sprites = [
  ['  X    X  ', '   XXXX   ', 'X XXXXXX X', 'XXXXXXXXXX', 'X XX..XX X', '  XXXXXX  ', '  XX  XX  '],
  ['    XX    ', '     X    ', ' XXXXXXXX ', 'XX......XX', 'XX.C..C.XX', ' XXXXXXXX ', '   X  X   '],
  [' X      X ', ' XX    XX ', ' XXXXXXXX ', 'XXXXXXXXXX', 'XX.CXXC.XX', ' XXXXXXXX ', '  XX  XX  '],
  ['   XXXX   ', '  XXXXXX  ', 'XXXXXXXXXX', 'X.X.XX.X.X', 'X.X.XX.X.X', ' X XXXX X ', ' X X  X X '],
  ['   XXXX   ', '  XXXXXX  ', ' XX.XX.XX ', ' XX.CC.XX ', ' XXXXXXXXX', 'XXXXXXXXXX', 'XX X XX X '],
  ['  X    X  ', '  XXXXXX  ', ' XXX..XXX ', 'XX.C..C.XX', 'XXXXXXXXXX', '  XXXXXX  ', ' XX    XX '],
]
export function Avatar({ agent, index }: { agent: Agent; index: number }) {
  const color = palette[index % palette.length]
  return (
    <span className="avatar" style={{ color }} aria-hidden="true">
      {index === 0 ? (
        <img src="/claw.svg" alt="" />
      ) : (
        <svg viewBox="0 0 10 8" shapeRendering="crispEdges">
          {sprites[index % sprites.length].map((line, y) =>
            line
              .split('')
              .map((ch, x) =>
                ch !== ' ' ? (
                  <rect
                    key={y + '-' + x}
                    x={x}
                    y={y + 0.5}
                    width="1"
                    height="1"
                    fill={ch === 'X' ? color : ch === 'C' ? 'white' : '#031221'}
                  />
                ) : null,
              ),
          )}
        </svg>
      )}
      <span className="a11y">{agent.id}</span>
    </span>
  )
}
export function AgentLine({
  agent,
  index,
  busy,
  selected,
  onClick,
}: {
  agent: Agent
  index: number
  busy: boolean
  selected: boolean
  onClick: () => void
}) {
  return (
    <button
      className={'agent row ' + (selected ? 'selected' : '')}
      onClick={onClick}
      title={agent.id + ' · ' + agent.model}
    >
      <Avatar agent={agent} index={index} />
      <span className="crop fill">
        <strong>{agent.name}</strong>
        <small>{agent.model || '默认模型'}</small>
      </span>
      <span className={'state ' + (busy ? 'mint' : '')}>
        <i />
        {busy ? '运行中' : '待命'}
      </span>
    </button>
  )
}
export type EventItem = {
  id: string
  at: number
  state: string
  title: string
  agent: string
  session?: Session
  job?: Job
}
export function feed(sessions: Session[], jobs: Job[]): EventItem[] {
  return [
    ...sessions.map((session) => ({
      session,
      id: session.id,
      at: session.updated,
      state: session.status,
      title: session.title,
      agent: session.agent,
    })),
    ...jobs
      .filter((j) => j.last)
      .map((job) => ({
        job,
        id: job.id,
        at: job.last!,
        state: job.status,
        title: job.name,
        agent: job.agent,
      })),
  ]
    .filter((e) => e.at)
    .sort((a, b) => b.at - a.at)
}
export function EventLine({
  event: e,
  open,
  small = false,
}: {
  event: EventItem
  open: (e: EventItem) => void
  small?: boolean
}) {
  const err = failed(e.state),
    run = e.state === 'running',
    done = ['done', 'ok'].includes(e.state)
  const Icon = err ? CircleAlert : run ? Activity : e.job ? CalendarClock : done ? CircleCheck : MessageSquare
  const cls = err ? 'coral' : run ? 'cyan' : e.job ? 'gold' : done ? 'mint' : 'lilac'
  const text = (e.job ? '定时任务' : '会话') + (done ? '完成' : status(e.state))
  return (
    <button className="row event" onClick={() => open(e)} title={e.title}>
      <span className={'eventIcon ' + cls}>
        <Icon size={small ? 16 : 18} />
      </span>
      <span className="crop fill">
        <strong>
          {e.agent}
          <span>{text}</span>
        </strong>
        <small>{e.title}</small>
      </span>
      <time>{time(e.at, !small)}</time>
    </button>
  )
}
export function Clock() {
  const [now, set] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => set(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return <time className="clock">{time(now)}</time>
}
export function SearchBox({
  value,
  change,
  hint,
}: {
  value: string
  change: (s: string) => void
  hint: string
}) {
  return (
    <label className="search">
      <Search size={17} />
      <input autoFocus value={value} onChange={(e) => change(e.target.value)} placeholder={hint} />
      {value && (
        <button aria-label="清空搜索" onClick={() => change('')}>
          <X size={15} />
        </button>
      )}
    </label>
  )
}
export function Empty({ children, loading = false }: { children: ReactNode; loading?: boolean }) {
  return (
    <div className="empty">
      {loading ? <LoaderCircle className="spin" /> : <Radio />}
      {children}
    </div>
  )
}
export function CheckBox({
  checked,
  change,
  children,
}: {
  checked: boolean
  change: (next: boolean) => void
  children: ReactNode
}) {
  return (
    <label className="option">
      <span>{children}</span>
      <input type="checkbox" checked={checked} onChange={(e) => change(e.target.checked)} />
      <span className="toggle">
        <Check size={12} />
      </span>
    </label>
  )
}
export function Modal({
  onClose,
  title,
  children,
  variant = '',
}: {
  onClose: () => void
  title: string
  children: ReactNode
  variant?: string
}) {
  const node = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = node.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={node}
      className={variant}
      onClick={(e) => {
        if (e.target === node.current) onClose()
      }}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="inner">
        <div className="bar">
          <span className="accent" />
          <h2>{title}</h2>
          <button className="ico close" aria-label="关闭" onClick={onClose}>
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Duration({ ms }: { ms: number }) {
  return (
    <span className="duration">
      <Clock3 size={13} />
      {ms == null ? '—' : ms > 60000 ? (ms / 60000).toFixed(1) + ' 分钟' : (ms / 1000).toFixed(1) + ' 秒'}
    </span>
  )
}
