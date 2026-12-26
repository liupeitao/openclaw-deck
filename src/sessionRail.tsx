import { memo, useLayoutEffect, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import {
  Activity,
  Archive,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Folder,
  PanelLeftClose,
  Plus,
  Search,
  X,
} from 'lucide-react'
import { api, failed, matches, status, time, type Session } from './api'
import { lists } from './cache'
import { localTitles, sessionForest, pageKey, type SessionPage } from './sessionSearch'
import { useSessionMenu } from './sessionActions'
import { sessionStatus } from './progress'
import { MissionRows } from './missions'
import './sessionRail.css'

export type RailProps = ComponentProps<typeof MissionRows> & {
  snapshot: Session[]
  start: () => void
  revision: number
}
export const SessionRail = memo(function SessionRail({
  rail,
  agent,
  current,
  locked,
  write,
  collapse,
}: {
  rail: RailProps
  agent: string
  current?: Session
  locked: boolean
  write: boolean
  collapse: () => void
}) {
  const { live, privateMode, snapshot, resume, start, revision } = rail
  const [query, search] = useState(''),
    [archived, archive] = useState(!!current?.archived)
  const [folded, fold] = useState(new Set<string>())
  const [cursor, point] = useState(current?.id)
  const [result, show] = useState<SessionPage>(),
    [error, warn] = useState('')
  const [limit, extend] = useState(300)
  const [loading, wait] = useState(false)
  const box = useRef<HTMLInputElement>(null),
    tree = useRef<HTMLDivElement>(null)
  const term = query.trim(),
    remote = privateMode ? '' : term.slice(0, 120)
  useLayoutEffect(() => {
    point(current?.id)
    if (current) archive(!!current.archived)
  }, [current?.id, current?.generation, current?.archived])
  const scope = archived ? 'archived' : ''
  const groups = useMemo(
    () => [...new Set((result?.sessions || []).map((r) => r.group || '').filter(Boolean))],
    [result],
  )
  const menu = useSessionMenu({ groups })
  useEffect(() => {
    let gone = false
    wait(true)
    warn('')
    async function read() {
      let offset = 0
      const sessions: Session[] = []
      try {
        for (;;) {
          const params = { agent, filter: scope, search: remote, offset }
          const page = await lists.read(pageKey(params), () => api<SessionPage>('agentpage', params), 20000)
          if (gone) return
          sessions.push(...page.sessions)
          show({ ...page, sessions: [...sessions] })
          if (page.next == null || page.next <= offset || page.next >= limit || !page.sessions.length) break
          offset = page.next
        }
      } catch (e) {
        if (!gone) warn((e as Error).message)
      } finally {
        if (!gone) wait(false)
      }
    }
    const timer = setTimeout(read, remote ? 190 : 0)
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [agent, scope, remote, revision, limit])
  // A local selection changes just two highlights. Rebuild the tree only if
  // the current row supplies information missing from the index.
  const extra =
    current &&
    !snapshot.some((s) => s.id === current.id && s.updated >= current.updated) &&
    !result?.sessions.some((s) => s.id === current.id && s.updated >= current.updated)
      ? current
      : undefined
  const forest = useMemo(() => {
    const byId = new Map<string, Session>()
    const remoteRows = remote ? new Set(result?.sessions) : undefined
    const cached = remote ? localTitles(lists, { agent, filter: scope }, term) : []
    for (const s of [...cached, ...(result?.sessions || []), ...snapshot, ...(extra ? [extra] : [])]) {
      if ((byId.get(s.id)?.updated ?? -1) > s.updated) continue
      if (s.agent !== agent || !!s.archived !== archived) continue
      if (
        term &&
        !matches(
          term,
          s.id.slice(0, 6),
          ...(privateMode
            ? []
            : [s.title, s.group, s.model, s.main ? '主会话 main' : s.category, s.parent ? '子会话' : '']),
        ) &&
        !remoteRows?.has(s)
      )
        continue
      byId.set(s.id, s)
    }
    const rows = [...byId.values()].sort((a, b) => b.updated - a.updated)
    return privateMode ? [['', rows.map((s) => ({ s, depth: 0 }))] as const] : sessionForest(rows)
  }, [snapshot, extra, agent, result, privateMode, archived, term, remote, scope])
  const data = useMemo(
    () =>
      forest.map(([name, items]) => {
        const key = (archived ? 'archived:' : 'group:') + name
        let hidden = Infinity
        return {
          key,
          name,
          count: items.length,
          rows:
            !term && folded.has(key)
              ? []
              : items.flatMap(({ s, depth }, i) => {
                  if (depth > hidden) return []
                  hidden = !term && folded.has(s.id) ? depth : Infinity
                  return [{ s, depth, parent: (items[i + 1]?.depth || 0) > depth }]
                }),
        }
      }),
    [forest, folded, term, archived],
  )
  const rows = useMemo(() => data.flatMap((g) => g.rows), [data])
  const active = rows.find((r) => r.s.id === cursor)?.s || rows[0]?.s
  const count = forest.reduce((n, [, items]) => n + items.length, 0)
  useLayoutEffect(() => {
    tree.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [active?.id, result?.next])
  function toggle(key: string) {
    fold((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }
  function change(text: string) {
    if (text.trim() !== term) show(undefined)
    search(text)
    point(text ? undefined : current?.id)
    extend(300)
  }
  function choose(row: Session) {
    if (locked) return
    if (row.id === current?.id && row.generation === current.generation) collapse()
    else {
      if (term) change('')
      point(row.id)
      resume(row)
    }
  }
  // Keep the latest navigation closures without re-rendering every row on a streaming delta.
  const handlers = useRef<Handlers>({ menu, choose, toggle })
  useLayoutEffect(() => {
    handlers.current = { menu, choose, toggle }
  })
  return (
    <div
      className="railBody"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229 || e.defaultPrevented) return
        if (e.key === 'Escape') {
          e.preventDefault()
          if (query) change('')
          else collapse()
          return
        }
        const focused = (e.target as HTMLElement).closest<HTMLElement>('[data-rail-id]')
        const row = focused ? rows.find((r) => r.s.id === focused.dataset.railId)?.s : active
        if (
          !privateMode &&
          !locked &&
          (focused || e.target === box.current) &&
          menu.key(row, e.nativeEvent, focused || tree.current?.querySelector('[aria-selected=true]'))
        )
          return
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !row) return
        if (e.key === 'Enter' && e.target === box.current) {
          e.preventDefault()
          if (!e.repeat) choose(row)
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          const i = rows.findIndex((r) => r.s.id === row.id)
          point(rows[(i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length].s.id)
          box.current?.focus()
        }
      }}
    >
      <div className="railHeading">
        <b>{archived ? '已归档' : '会话树'}</b>
        <span>{count}</span>
        <button
          title={archived ? '返回会话树' : '已归档'}
          aria-pressed={archived}
          onClick={() => {
            archive(!archived)
            change('')
            show(undefined)
          }}
        >
          <Archive size={16} />
        </button>
        <button
          title="新会话 · Alt+N"
          className="railNew"
          disabled={!write || locked}
          aria-keyshortcuts="Alt+N"
          onClick={start}
        >
          <Plus size={16} /> 新会话
        </button>
        <button className="railDismiss" title="收起侧栏" onClick={collapse}>
          <PanelLeftClose size={16} />
        </button>
      </div>
      <label className="railSearch">
        <Search size={16} />
        <input
          ref={box}
          value={query}
          autoComplete="off"
          aria-label="搜索会话树"
          role="combobox"
          aria-controls="railTree"
          aria-expanded="true"
          aria-activedescendant={active ? 'rail-' + active.id : undefined}
          placeholder={archived ? '搜索已归档' : privateMode ? '搜索编号' : '搜索会话或分组'}
          onChange={(e) => change(e.target.value)}
        />
        {query ? (
          <button
            title="清空筛选"
            onClick={() => {
              change('')
              box.current?.focus()
            }}
          >
            <X size={14} />
          </button>
        ) : (
          <kbd>Alt S</kbd>
        )}
      </label>
      <div
        className="railTree scroll"
        ref={tree}
        id="railTree"
        role="tree"
        aria-label="会话树"
        aria-busy={loading}
      >
        {data.map((g) => (
          <div key={g.key}>
            <button
              className="railGroup"
              disabled={!!term}
              onClick={() => toggle(g.key)}
              aria-expanded={!!g.rows.length}
            >
              {g.rows.length ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              {archived ? <Archive size={14} color="#ffd096" /> : <Folder size={14} />}
              <span className="crop">{privateMode ? '会话' : g.name || '未分组'}</span>
              <small>{g.count}</small>
            </button>
            {g.rows.map(({ s, depth, parent }) => (
              <RailEntry
                key={s.id}
                s={s}
                group={g.name}
                depth={depth}
                parent={parent && !term}
                folded={folded.has(s.id)}
                active={s.id === active?.id}
                current={s.id === current?.id && s.generation === current.generation}
                state={sessionStatus(s, live[s.id])}
                privateMode={privateMode}
                locked={locked}
                handlers={handlers}
              />
            ))}
          </div>
        ))}
        {!count && <small>{loading ? '读取中…' : '暂无匹配会话'}</small>}
        {error && <small role="alert">{error}</small>}
        {!loading && result?.next != null && (
          <button className="railMore" onClick={() => extend(limit + 300)}>
            继续加载 · {count} / {result.total}
          </button>
        )}
      </div>
    </div>
  )
})

export function SessionTasks({
  rail,
  locked = false,
  track,
}: {
  rail: ComponentProps<typeof MissionRows>
  locked?: boolean
  track: () => void
}) {
  const { tasks } = rail
  const total = tasks.active + tasks.pending.length
  return (
    <div className="railTracking">
      <button disabled={locked} onClick={track} title="全部任务 · Alt+Q">
        <Activity size={16} />
        任务追踪{' '}
        <span>
          {tasks.active} 执行中 · {tasks.pending.length} 待查看
        </span>
        <ChevronRight size={14} />
      </button>
      {!!total && (
        <div className="missionRows scroll" inert={locked}>
          <MissionRows {...rail} small />
        </div>
      )}
    </div>
  )
}
type Handlers = {
  toggle: (id: string) => void
  choose: (s: Session) => void
  menu: ReturnType<typeof useSessionMenu>
}
const RailEntry = memo(function RailEntry({
  s,
  depth,
  parent,
  current,
  active,
  folded,
  locked,
  privateMode,
  state,
  group,
  handlers,
}: {
  s: Session
  depth: number
  parent: boolean
  current: boolean
  active: boolean
  folded: boolean
  locked: boolean
  privateMode: boolean
  state: string
  group: string
  handlers: { current: Handlers }
}) {
  const title = privateMode ? '会话 ' + s.id.slice(0, 6) : s.title
  const note = !privateMode && s.group !== group && s.group ? s.group : ''
  const stamp = time(s.updated, true)
  return (
    <div
      data-rail-id={s.id}
      className="railRow"
      style={{ marginLeft: Math.min(4, depth) * 14 }}
      data-child={!!depth}
      data-active={active}
      data-current={current}
      onContextMenu={privateMode || locked ? undefined : (e) => handlers.current.menu.show(s, e)}
    >
      {parent ? (
        <button
          aria-label={folded ? '展开子会话' : '收起子会话'}
          onClick={() => handlers.current.toggle(s.id)}
        >
          {folded ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
        </button>
      ) : (
        <span className="railIndent" />
      )}
      <button
        id={'rail-' + s.id}
        className="railItem"
        role="treeitem"
        aria-level={depth + 1}
        aria-selected={active}
        aria-current={current}
        aria-expanded={parent ? !folded : undefined}
        title={[title, note, status(state), stamp].filter(Boolean).join(' · ')}
        onClick={() => handlers.current.choose(s)}
        disabled={locked}
      >
        <span className="crop">{title}</span>
        <small>
          <i className={failed(state) ? 'bad' : state === 'running' ? 'working' : ''} />
          {status(state)}
          {s.parent && !privateMode && <span>↳ {depth ? '子会话' : '父 ' + s.parent.slice(0, 6)}</span>}
          {note && <span className="crop">{note}</span>}
          <time>{stamp}</time>
        </small>
      </button>
      {!privateMode && (
        <button
          disabled={locked}
          aria-haspopup="menu"
          title="会话操作 · Shift+F10"
          onClick={(e) => handlers.current.menu.show(s, e)}
        >
          <Ellipsis size={15} />
        </button>
      )}
    </div>
  )
})
