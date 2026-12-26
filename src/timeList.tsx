import { useSessionMenu } from './sessionActions'
import { Fragment, memo, useLayoutEffect, useMemo, useRef, useEffect, useState } from 'react'
import {
  Activity,
  CalendarClock,
  CalendarDays,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CirclePause,
  Clock3,
  History,
  MessageSquare,
  Pin,
  Timer,
  TriangleAlert,
} from 'lucide-react'
import { type Session, status, failed, time } from './api'
import { type Item, type Scope } from './visor'
import { dayLabel, relative } from './timeline'

function indicator(state: string) {
  switch (state) {
    case 'ok':
    case 'done':
      return ['good', CircleCheck] as const
    case 'running':
      return ['live', Activity] as const
    case 'planned':
      return ['upcoming', Clock3] as const
    case 'paused':
      return ['quiet', CirclePause] as const
    case 'stale':
    case 'aborted':
    case 'timeout':
      return ['warn', TriangleAlert] as const
    default:
      return failed(state) ? (['bad', CircleAlert] as const) : (['quiet', CircleDashed] as const)
  }
}
function caption(row: Item, now: number) {
  switch (row.state) {
    case 'planned':
      return relative(row.at, now)
    case 'stale':
      return '待同步'
    case 'unscheduled':
      return '未排期'
    case 'paused':
      return '已暂停'
    default:
      return status(row.state)
  }
}
const kind = (s?: Session) =>
  !s ? '定时任务' : s.main ? '主会话' : s.parent ? '子会话' : s.background ? '后台' : s.category || '对话'

type Props = {
  mode: Exclude<Scope, 'agents'>
  rows: Item[]
  now: number
  index: number
  privateMode: boolean
  empty: string
  split: number
  choose: (plan: boolean) => void
  activate: (entry: Item) => void
  pins: Session[]
}

// Navigation only changes two selected rows. Pass stable metadata through so
// scrolling a long session list does not rebuild every timestamp and icon.
type RowProps = Item & {
  jobs: boolean
  pos: number
  total: number
  active: boolean
  paired: boolean
  privateMode: boolean
  pinned: boolean
  now: number
  onOpen: { current: Props['activate'] }
}
const TimeRow = memo(function TimeRow({
  jobs,
  pos,
  total,
  active,
  paired,
  privateMode,
  pinned,
  now,
  onOpen,
  ...item
}: RowProps) {
  const menu = useSessionMenu()
  const { at, job, session, name, owner, detail, state, plan } = item
  const [tone, Mark] = indicator(state)
  const label = caption(item, now)
  const group = privateMode ? '' : session?.group
  const paused = job && !job.enabled && state !== 'paused'
  const KindIcon = job ? CalendarClock : MessageSquare
  const longTime = useMemo(() => (at ? time(at, true) : '时间未提供'), [at])
  const tooltip = [longTime, owner, name, group, detail, paused ? '已暂停' : '', label]
    .filter(Boolean)
    .join(' · ')
  return (
    <button
      role="option"
      id={'optic-' + pos}
      aria-selected={active}
      aria-posinset={pos + 1}
      aria-setsize={total}
      tabIndex={-1}
      title={tooltip}
      onContextMenu={session && !privateMode ? (e) => menu.show(session, e) : undefined}
      onClick={() => onOpen.current(item)}
      data-tone={tone}
      className={'opticEntry timeRow' + (paired ? ' paired' : '')}
    >
      <time title={longTime}>
        {at ? longTime.slice(-5) : '—'}
        {jobs && (
          <small>{state === 'stale' ? longTime.slice(0, 5) : plan ? '计划' : relative(at, now)}</small>
        )}
      </time>
      <span className="timeSubject">
        {!jobs && (
          <span className={'timeKind' + (job ? ' cron' : '')}>
            <KindIcon size={15} />
            {kind(session)}
          </span>
        )}
        <span className="timeText">
          <strong>
            {session?.unread && <i className="timeUnread" aria-label="未读" />}
            {pinned && <Pin size={14} aria-label="已固定" />}
            {name}
          </strong>
          <small>
            {owner}
            {paused && <b>已暂停</b>}
            {jobs && detail && <span> · {detail}</span>}
          </small>
        </span>
        {group && <span className="timeGroup">{group}</span>}
      </span>
      {!jobs && (
        <>
          <span className="timeOwner">{owner}</span>
          <span className="timeDetail">{detail || '—'}</span>
        </>
      )}
      <span className="timeState">
        <Mark size={15} />
        {label}
      </span>
      <ChevronRight className="timeChevron" size={16} />
    </button>
  )
})

export function TimeList({
  mode,
  rows,
  now,
  index,
  privateMode,
  empty,
  split,
  choose,
  activate,
  pins,
}: Props) {
  const jobs = mode === 'jobs'
  const selected = rows[index]
  const divider = split < 0 ? rows.length : split
  const staleCount = jobs ? rows.filter((r) => r.state === 'stale').length : 0
  const upcoming = rows.length - divider - staleCount
  const dates = useMemo(
    () => rows.map((item) => (item.state === 'stale' ? '已过计划时间' : dayLabel(item.at, now))),
    [rows, now],
  )
  const list = useRef<HTMLDivElement>(null)
  const pinned = new Set(pins.map((p) => p.id))
  // Keep the full scroll range and keyboard indexes from the first paint.
  // Mount the heavier cells in blocks as the viewport approaches them.
  const [loaded, setLoaded] = useState(() => new Set([0]))
  const blockSize = 24
  const selectedBlock = Math.floor(index / blockSize)
  useEffect(() => {
    if (!jobs && !loaded.has(selectedBlock)) setLoaded((prev) => new Set(prev).add(selectedBlock))
  }, [jobs, selectedBlock, loaded])
  useEffect(() => {
    const root = list.current?.querySelector('.timeScroll')
    if (!root || jobs || rows.length <= blockSize || !window.IntersectionObserver) return
    const observer = new IntersectionObserver(
      (entries) => {
        const blocks = new Set<number>()
        for (const entry of entries) {
          if (entry.isIntersecting) blocks.add(Number(entry.target.getAttribute('data-block')))
        }
        if (blocks.size) setLoaded((prev) => new Set([...prev, ...blocks]))
      },
      { root, rootMargin: '480px 0px' },
    )
    for (const node of root.querySelectorAll('[data-block]')) observer.observe(node)
    return () => observer.disconnect()
  }, [jobs, rows, loaded])
  const onOpen = useRef(activate)
  useLayoutEffect(() => {
    onOpen.current = activate
  })
  const onPlan = !!selected?.plan
  useLayoutEffect(() => {
    const node = list.current?.querySelector<HTMLElement>('[aria-selected=true]')
    if (!node) return
    function reveal(node: HTMLElement) {
      node.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
      const scroller = node.closest('.timeScroll')
      if (scroller && (index === 0 || index === divider)) scroller.scrollTop = 0
    }
    if (node.getClientRects().length) reveal(node)
    else {
      const id = requestAnimationFrame(() => reveal(node))
      return () => cancelAnimationFrame(id)
    }
  }, [selected?.id, index, divider])
  function lane(plan: boolean, entries: Item[], base: number) {
    let lastDate = ''
    const title = plan ? '即将执行' : jobs ? '最近执行' : mode === 'sessions' ? '会话' : '动态'
    const Icon = plan ? CalendarClock : History
    const hint = plan ? '从近到远' : '最新在前'
    return (
      <section
        role="group"
        aria-label={title}
        className={'timeLane' + (plan ? ' planned' : '') + (jobs && plan !== onPlan ? ' secondary' : '')}
      >
        {jobs ? (
          <div className="laneHead">
            <Icon size={20} />
            <b>{title}</b>
            <span>{plan ? upcoming : entries.length}</span>
            {plan && staleCount > 0 && <span className="timeStale">待同步 {staleCount}</span>}
            <small>{hint}</small>
          </div>
        ) : (
          <div className="timeLabels" aria-hidden="true">
            <span>{mode === 'sessions' ? '最近更新' : '发生时间'}</span>
            <span>{mode === 'sessions' ? '会话主题' : '动态来源与内容'}</span>
            <span>智能体</span>
            <span>{mode === 'sessions' ? '模型 / 用量' : '模型 / 计划'}</span>
            <span>状态</span>
          </div>
        )}
        <div className="timeScroll">
          {entries.length === 0 && (
            <div className="timeEmpty">
              <Icon />
              {rows.length ? (plan ? '暂无后续计划' : '暂无执行记录') : empty}
            </div>
          )}
          {entries.map((item, k) => {
            const pos = k + base
            const date = dates[pos]
            const newDay = date !== lastDate
            lastDate = date
            return (
              <Fragment key={item.id}>
                {newDay && (
                  <div className="timeDate">
                    <CalendarDays size={14} />
                    {date}
                  </div>
                )}
                {jobs ||
                !window.IntersectionObserver ||
                loaded.has(Math.floor(pos / blockSize)) ||
                Math.floor(pos / blockSize) === selectedBlock ? (
                  <TimeRow
                    {...item}
                    jobs={jobs}
                    pos={pos}
                    total={rows.length}
                    active={pos === index}
                    paired={jobs && selected?.job?.id === item.job?.id && pos !== index}
                    privateMode={privateMode}
                    pinned={!!item.session && pinned.has(item.session.id)}
                    now={jobs ? now : 0}
                    onOpen={onOpen}
                  />
                ) : (
                  <button
                    id={'optic-' + pos}
                    className="opticEntry timeRow"
                    role="option"
                    tabIndex={-1}
                    aria-selected={false}
                    aria-setsize={rows.length}
                    aria-posinset={pos + 1}
                    aria-label={[item.name, item.owner, caption(item, now)].join(' · ')}
                    onClick={() => activate(item)}
                    data-block={Math.floor(pos / blockSize)}
                  />
                )}
              </Fragment>
            )
          })}
        </div>
      </section>
    )
  }
  return (
    <div className="timeBoard" ref={list}>
      {jobs && (
        <div className="laneSwitch">
          <button aria-pressed={!onPlan} disabled={!divider} onClick={() => choose(false)}>
            <History size={15} />
            最近执行 {divider}
          </button>
          <button aria-pressed={onPlan} disabled={split < 0} onClick={() => choose(true)}>
            <Timer size={15} />
            {staleCount && !upcoming ? '待同步 ' + staleCount : '即将执行 ' + upcoming}
          </button>
        </div>
      )}
      <div
        role="listbox"
        id="visor-list"
        aria-label={jobs ? '调度时间线' : mode === 'sessions' ? '会话时间线' : '实时动态时间线'}
        className="timeRails"
      >
        {lane(false, jobs ? rows.slice(0, divider) : rows, 0)}
        {jobs && lane(true, rows.slice(divider), divider)}
      </div>
    </div>
  )
}
