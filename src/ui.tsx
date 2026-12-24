import { isEngineer } from '../server/codex.mjs'
import { useEffect, useRef, type ReactNode } from 'react'
import {
  Activity,
  CodeXml,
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
import { useSearchRouting } from './search'
import { suit } from './atlas'
const sprites = [
  ['  X    X  ', '   XXXX   ', 'X XXXXXX X', 'XXXXXXXXXX', 'X XX..XX X', '  XXXXXX  ', '  XX  XX  '],
  ['    XX    ', '     X    ', ' XXXXXXXX ', 'XX......XX', 'XX.C..C.XX', ' XXXXXXXX ', '   X  X   '],
  [' X      X ', ' XX    XX ', ' XXXXXXXX ', 'XXXXXXXXXX', 'XX.CXXC.XX', ' XXXXXXXX ', '  XX  XX  '],
  ['   XXXX   ', '  XXXXXX  ', 'XXXXXXXXXX', 'X.X.XX.X.X', 'X.X.XX.X.X', ' X XXXX X ', ' X X  X X '],
  ['   XXXX   ', '  XXXXXX  ', ' XX.XX.XX ', ' XX.CC.XX ', ' XXXXXXXXX', 'XXXXXXXXXX', 'XX X XX X '],
  ['  X    X  ', '  XXXXXX  ', ' XXX..XXX ', 'XX.C..C.XX', 'XXXXXXXXXX', '  XXXXXX  ', ' XX    XX '],
]
export function Avatar({ agent, index }: { agent: Agent; index: number }) {
  const color = suit(agent.id, index)
  return (
    <span className="avatar" style={{ color }} aria-hidden="true">
      {isEngineer(agent.id) ? (
        <CodeXml strokeWidth={2.25} />
      ) : index === 0 ? (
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
    <button
      className="row event"
      data-path={(e.job ? 'j:' : 's:') + e.id}
      onClick={() => open(e)}
      title={e.title}
    >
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
      <input
        data-search=""
        autoFocus
        value={value}
        onChange={(e) => change(e.target.value)}
        aria-label={hint}
        placeholder={hint}
      />
      {value && (
        <button
          aria-label="清空搜索"
          onClick={(event) => {
            event.currentTarget.closest('label')?.querySelector('input')?.focus()
            change('')
          }}
        >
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
  suspended = false,
  onClose,
  title,
  children,
  onHighlight,
  initialRow,
  onBackdrop,
  variant = '',
}: {
  suspended?: boolean
  onClose: () => void
  title: string
  children: ReactNode
  onHighlight?: (key: string) => void
  initialRow?: string
  onBackdrop?: (x: number, y: number) => boolean
  variant?: string
}) {
  const node = useRef<HTMLDialogElement>(null)
  useSearchRouting(node)
  useEffect(() => {
    if (suspended) return
    const d = node.current!
    d.showModal()
    const input = d.querySelector<HTMLInputElement>('input[data-search],textarea:not(:disabled)')
    input?.focus({ preventScroll: true })
    if (input?.matches('.search input')) {
      const list = d.querySelector<HTMLElement>('.list')
      if (list) {
        const selector = 'button.row:not(:disabled)'
        let active: HTMLButtonElement | undefined
        input.setAttribute('role', 'combobox')
        input.setAttribute('aria-expanded', 'true')
        const uid = 'list-' + crypto.randomUUID()
        list.id = uid
        input.setAttribute('aria-controls', uid)
        function highlight(n: number, scroll = true) {
          const rows = [...list!.querySelectorAll<HTMLButtonElement>(selector)]
          active?.classList.remove('keyActive')
          active = rows[n < 0 ? rows.length - 1 : n % rows.length]
          input!.removeAttribute('aria-activedescendant')
          onHighlight?.(active?.dataset.path || '')
          if (!active) return
          active.id = uid + '-' + rows.indexOf(active)
          active.classList.add('keyActive')
          input!.setAttribute('aria-activedescendant', active.id)
          if (scroll) active.scrollIntoView({ block: 'nearest' })
        }
        // A tab stop, a mouse click and a restored folder all select the same row as Enter.
        const focused = (event: FocusEvent) => {
          const row = (event.target as HTMLElement)?.closest<HTMLButtonElement>(selector)
          if (row && list.contains(row)) highlight([...list.querySelectorAll(selector)].indexOf(row), false)
        }
        list.addEventListener('focusin', focused)
        let restore = initialRow
        const update = () => {
          if (!active || active.disabled || !list.contains(active)) {
            const rows = [...list.querySelectorAll<HTMLButtonElement>(selector)]
            const restored = restore
              ? rows.find((row) => row.dataset.path === restore)
              : list.querySelector('[data-restore]')
            if (rows.length) restore = undefined
            highlight(
              restored ? Math.max(0, rows.indexOf(restored as HTMLButtonElement)) : 0,
              !!restored && !!initialRow,
            )
          }
        }
        const observer = new MutationObserver(update)
        observer.observe(list, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['disabled'],
        })
        // Wait for React's delegated input handler before selecting the first result.
        // An earlier onHighlight update can render the old controlled value over the keystroke.
        const reset = (event: Event) => {
          if (event.target !== input) return
          restore = undefined
          list.scrollTop = 0
          highlight(0, false)
        }
        const shortcut = (e: KeyboardEvent) => {
          if (e.isComposing || e.keyCode === 229) return
          if (e.altKey || e.ctrlKey || e.metaKey) return
          const moving = ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'].includes(e.key)
          if (!moving && e.key !== 'Enter') return
          const row = (e.target as HTMLElement)?.closest<HTMLButtonElement>(selector)
          if (e.target !== input && !(moving && row && list.contains(row))) return
          const index = [...list.querySelectorAll(selector)].indexOf(row || active!)
          if (row) input.focus({ preventScroll: true })
          switch (e.key) {
            case 'ArrowDown':
              highlight(index + 1)
              break
            case 'ArrowUp':
              highlight(index - 1)
              break
            case 'PageDown':
              highlight(Math.min(index + 7, list.querySelectorAll(selector).length - 1))
              break
            case 'PageUp':
              highlight(Math.max(index - 7, 0))
              break
            case 'Enter':
              if (!e.repeat) active?.click()
              break
            default:
              return
          }
          e.preventDefault()
          e.stopPropagation()
        }
        window.addEventListener('input', reset)
        d.addEventListener('keydown', shortcut)
        update()
        return () => {
          observer.disconnect()
          list.removeEventListener('focusin', focused)
          window.removeEventListener('input', reset)
          d.removeEventListener('keydown', shortcut)
          d.close()
        }
      }
    }
    return () => d.close()
  }, [suspended])
  return (
    <dialog
      ref={node}
      aria-label={title}
      className={variant}
      onKeyDown={(e) => {
        if (
          e.nativeEvent.isComposing ||
          e.keyCode === 229 ||
          e.defaultPrevented ||
          !e.altKey ||
          e.ctrlKey ||
          e.shiftKey ||
          e.metaKey ||
          e.code !== 'KeyN'
        )
          return
        if ((e.target as HTMLElement).closest('dialog') !== e.currentTarget) return
        const action = e.currentTarget.querySelector<HTMLButtonElement>(
          'button[aria-keyshortcuts="Alt+N"]:enabled',
        )
        if (!action) return
        e.preventDefault()
        if (!e.repeat) action.click()
      }}
      onClick={(e) => {
        if (e.target === node.current && !onBackdrop?.(e.clientX, e.clientY)) onClose()
      }}
      onCancel={(e) => {
        e.stopPropagation()
        e.preventDefault()
        onClose()
      }}
    >
      <div className="inner">
        {variant !== 'chat' && variant !== 'vault' && variant !== 'facility' && variant !== 'visor' && (
          <div className="bar">
            <span className="accent" />
            <h2>{title}</h2>
            <button className="ico close" aria-label="关闭" onClick={onClose}>
              <X size={19} />
            </button>
          </div>
        )}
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
