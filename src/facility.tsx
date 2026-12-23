import { GitRoom } from './project'
import { GitBranch } from 'lucide-react'
import { lists } from './cache'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Activity,
  Building2,
  ChevronRight,
  Clock,
  CodeXml,
  GraduationCap,
  Cpu,
  Database,
  File,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Layers3,
  Network,
  ArrowUp,
  RefreshCw,
  Star,
  MessageCircle,
  Server,
  Footprints,
  X,
} from 'lucide-react'
import { hubs, type WorkSite } from './atlas'
import { api, matches, time } from './api'
import { Modal, Empty, SearchBox } from './ui'
import { FilePreview } from './content'

export type Entry = {
  name: string
  path: string
  dir: boolean
  size?: number
  updated?: number
  sub?: string
}
type Listing = { items: Entry[]; next?: number | null; total?: number; partial?: boolean }
function listing(path: string | undefined, deep: string, tower: boolean) {
  const params = { path, search: deep }
  const load = () => api<Listing>(tower ? 'projects' : 'browse', params)
  // Deep search and continuation pages should reflect the live filesystem.
  if (deep) return load()
  return lists.read('directory:' + JSON.stringify([tower, path]), load, 3000)
}
type Host = {
  os: string
  cores: number
  ram: number
  free: number
  disk: number
  available: number
  load: number
  uptime: number
}
type Device = { name: string; connected: boolean; platform: string; caps: string[] }
type Vitals = { host: Host; nodes: Device[]; warning?: string }
const icon = [Building2, Database, Network]
export function StreetNav({
  walk,
  walking,
  near,
}: {
  walk: (i?: number) => void
  walking: boolean
  near?: number
}) {
  return (
    <>
      <div className="districtLinks">
        <button title="步行进入项目街区" onClick={() => walk()}>
          <Footprints />
          步行街<kbd>B</kbd>
        </button>
        {hubs.map((h, i) => {
          const Glyph = icon[i]
          return (
            <button
              key={h.key}
              title={h.name + ' · ' + h.desc}
              onClick={() => walk(i)}
              style={{ color: h.color }}
            >
              <Glyph />
              {h.name}
              <kbd>{h.key}</kbd>
            </button>
          )
        })}
      </div>
      {near != null && near >= 0 ? (
        <button className="atGate" onClick={() => walk(near)}>
          <kbd>F</kbd>进入{hubs[near].name}
          <ChevronRight size={17} />
        </button>
      ) : walking ? (
        <div className="pedestrian">WASD 移动　·　Shift 奔跑　·　空格跳跃　·　E 起飞</div>
      ) : null}
    </>
  )
}
export const departments = new Map<string, Entry>()
const size = (n: number = 0) =>
  n >= 2 ** 30
    ? (n / 2 ** 30).toFixed(1) + ' GB'
    : n >= 2 ** 20
      ? (n / 2 ** 20).toFixed(1) + ' MB'
      : n >= 1024
        ? Math.ceil(n / 1024) + ' KB'
        : n + ' B'
function NodeBoard({
  report,
  view,
  pick,
}: {
  view: number
  pick: (n: number) => void
  report: (info: WorkSite) => void
}) {
  const [stats, set] = useState<Vitals>()
  const [error, warn] = useState('')
  const [samples, save] = useState<number[]>([])
  useEffect(() => {
    let live = true,
      busy = false
    async function read() {
      if (busy || document.hidden) return
      busy = true
      try {
        const r = await api<Vitals>('resources')
        if (!live) return
        set(r)
        warn('')
        save((old) => [...old.slice(-29), r.host.load])
      } catch (e) {
        if (live) warn((e as Error).message)
      } finally {
        busy = false
      }
    }
    void read()
    const timer = setInterval(read, 5000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [])
  const h = stats?.host
  useEffect(() => {
    if (!stats || !h) return
    const cursor = ((view % (stats.nodes.length + 1)) + stats.nodes.length + 1) % (stats.nodes.length + 1)
    const d = stats.nodes[cursor - 1]
    report({
      hub: 2,
      floor: 0,
      title: d ? d.name : '本机',
      count: stats.nodes.length + 1,
      focus: d
        ? (d.connected ? '在线' : '离线') + '   /   ' + (d.platform || 'OpenClaw')
        : '内存占用 ' + Math.round(100 * (1 - h.free / h.ram)) + '%   /   ' + h.cores + ' 核',
      item: d ? d.caps.slice(0, 3).join(' · ') || '未声明能力' : h.os,
      action: '切换节点',
      cursor,
    })
  }, [view, stats])
  const selected = stats
    ? ((view % (stats.nodes.length + 1)) + stats.nodes.length + 1) % (stats.nodes.length + 1)
    : 0
  return (
    <div className="scroll nodeList">
      {error && <p className="warn">{error}</p>}
      {!h || !stats ? (
        <Empty loading={!error}>正在读取本机状态</Empty>
      ) : (
        <>
          <div className="machineTitle">
            <Server size={20} />
            本机 <small>{h.os}</small>
            <span className="fill" />
            <small className="mint">每 5 秒更新</small>
          </div>
          <div className="graph">
            <div>
              <Activity size={17} /> 1 分钟平均负载 <b>{h.load.toFixed(2)}</b>
            </div>
            <svg viewBox="0 0 300 48" preserveAspectRatio="none">
              {samples.map((v, i) => (
                <rect
                  key={i}
                  x={i * 10}
                  width="6"
                  rx="2"
                  y={47 - Math.max(2, Math.min(46, (v / h.cores) * 46))}
                  height={Math.max(2, Math.min(46, (v / h.cores) * 46))}
                />
              ))}
            </svg>
            <small>
              <Cpu size={14} />
              {h.cores} 个逻辑核心 <span className="fill" />
              <Clock size={14} />
              已运行 {Math.floor(h.uptime / 3600)} 小时
            </small>
          </div>
          {[
            { name: '内存', used: h.ram - h.free, total: h.ram },
            { name: '主目录所在磁盘', used: h.disk - h.available, total: h.disk },
          ].map((m) => (
            <div className="gauge" key={m.name}>
              <b>
                {m.name}
                <span className="fill" />
                {size(m.used)} / {size(m.total)}
              </b>
              <progress max={m.total} value={m.used} />
            </div>
          ))}
          <div className="machineTitle">
            <Network size={20} />
            OpenClaw 节点
            <small>
              {stats.nodes.filter((n) => n.connected).length} / {stats.nodes.length} 在线
            </small>
          </div>
          {stats.warning ? (
            <p className="warn">{stats.warning}</p>
          ) : !stats.nodes.length ? (
            <p>网关暂未报告其他设备。</p>
          ) : (
            stats.nodes.map((n, i) => (
              <button
                className="device"
                aria-pressed={i + 1 === selected}
                onClick={() => pick(i + 1)}
                key={i}
              >
                <b>{n.name}</b>{' '}
                <span className={n.connected ? 'mint' : 'muted'}>{n.connected ? '在线' : '离线'}</span>
                <small>
                  {n.platform}　{n.caps.join(' · ') || '未声明能力'}
                </small>
              </button>
            ))
          )}
        </>
      )}
    </div>
  )
}
type View = { query: string; deep: string; selected: string; top: number; count: number }
type Level = Entry & { parent?: View; via?: number }
type Context = { chain: Level[]; floor: number; view?: View }
const memory = new Map<number, Context>()
export function Facility({
  hub,
  report,
  close,
  go,
  ask,
  study,
  bounties,
  plan,
  review,
  engineerName,
  isEngineer,
  notify,
  restore,
  touch,
}: {
  touch: (x: number, y: number) => number | undefined
  hub: number
  report: (state: WorkSite) => void
  close: () => void
  go: (hub: number) => void
  ask?: (path: string, dir: boolean) => void
  study: (path: string) => void
  bounties: (project: string) => void
  plan?: (root: string, scope: string) => void
  review?: (path: string, scope?: string) => void
  engineerName?: string
  isEngineer: boolean
  notify: (msg: string) => void
  restore: boolean
}) {
  const [ctx, update] = useState<Context>((restore && memory.get(hub)) || { chain: [], floor: 0 })
  const { chain, floor } = ctx,
    here = chain.at(-1),
    path = here?.path
  const atTower = hub === 0 && !path
  const h = hubs[hub]
  const [items, set] = useState<Listing>({ items: [] }),
    [revision, refresh] = useState(0)
  const pending = useRef<View | undefined>(ctx.view)
  const [query, search] = useState(ctx.view?.query || ''),
    [deep, scope] = useState(ctx.view?.deep || ''),
    [err, warn] = useState(''),
    [loading, busy] = useState(true)
  const [git, versions] = useState(false)
  const [file, preview] = useState(''),
    [featured, feature] = useState([...departments.keys()])
  const order = useRef(0)
  const [opening, queue] = useState(false)
  const all = atTower
    ? [...departments.values(), ...items.items.filter((i) => !departments.has(i.path))]
    : items.items
  const showing = all.filter((i) => matches(query, i.name, i.sub, atTower ? i.path : undefined))
  const anchor = useRef<HTMLDivElement>(null)
  const trail = useRef<HTMLDivElement>(null)
  const fullPath = useRef<HTMLInputElement>(null)
  const [address, showAddress] = useState(false)
  useLayoutEffect(() => {
    if (address) {
      fullPath.current?.select()
      return
    }
    const strip = trail.current
    if (!strip) return
    const reveal = () => {
      strip.scrollLeft = strip.scrollWidth
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(strip)
    return () => observer.disconnect()
  }, [address, path])
  const [key, mark] = useState(''),
    [view, setView] = useState(0)
  const target = showing.find((e) => e.path === key) || showing[0]
  function wall(x: number, y: number) {
    const action = touch(x, y)
    if (action == null) return false
    if (hub === 2) {
      setView((i) => i + (action || 1))
      return true
    }
    if (!target || loading) return true
    if (action === 0) enter(target)
    else {
      const input = document.querySelector<HTMLInputElement>('dialog.facility .search input')
      input?.focus()
      input?.dispatchEvent(
        new KeyboardEvent('keydown', { key: action < 0 ? 'ArrowUp' : 'ArrowDown', bubbles: true }),
      )
    }
    return true
  }
  useEffect(() => {
    memory.set(hub, {
      chain,
      floor,
      view: { query, deep, selected: key, top: anchor.current?.scrollTop || 0, count: items.items.length },
    })
    if (hub === 2) return
    report({
      hub,
      floor,
      title: here?.name || h.name,
      focus: loading ? '读取中' : showing.length + ' 项 · ' + (floor ? '项目层' : h.en),
      count: showing.length,
      ...(target && !loading
        ? {
            item:
              (atTower ? 'F' + String(all.indexOf(target) + 1).padStart(2, '0') + '   ' : '') + target.name,
            cursor: showing.indexOf(target),
            action: atTower ? '上楼' : target.dir ? '进入' : '预览',
          }
        : {}),
    })
  }, [hub, ctx, showing.length, loading, key, target?.path, featured, query, deep, items.items.length])
  useEffect(() => {
    if (hub === 2) return
    const gen = ++order.current
    set({ items: [] })
    busy(true)
    warn('')
    queue(false)
    if (anchor.current) anchor.current.scrollTop = 0
    listing(path, deep, atTower)
      .then(async (data) => {
        // Recreate only pages the user had already opened before descending.
        while (
          gen === order.current &&
          pending.current &&
          data.next != null &&
          data.items.length < pending.current.count
        ) {
          const extra = await api<Listing>('browse', { path, search: deep, offset: data.next })
          if (extra.next != null && extra.next <= data.next) break
          data = { ...extra, items: [...data.items, ...extra.items] }
        }
        if (gen === order.current) set(data)
      })
      .catch((e) => {
        if (gen === order.current) warn(e.message)
      })
      .finally(() => {
        if (gen === order.current) busy(false)
      })
    return () => {
      order.current++
    }
  }, [path, deep, hub, revision])
  async function more() {
    if (opening) return
    const gen = order.current
    queue(true)
    try {
      const r = await api<Listing>('browse', { path, search: deep, offset: items.next })
      if (gen === order.current) set({ ...r, items: [...items.items, ...r.items] })
    } catch (e) {
      if (gen === order.current) warn((e as Error).message)
    } finally {
      if (gen === order.current) queue(false)
    }
  }
  function focusSearch() {
    anchor.current
      ?.closest('dialog')
      ?.querySelector<HTMLInputElement>('.search input')
      ?.focus({ preventScroll: true })
  }
  useEffect(() => {
    const state = pending.current
    const list = anchor.current
    if (loading || !state || !list) return
    pending.current = undefined
    const row = [...list.querySelectorAll<HTMLButtonElement>('button[data-path]')].find(
      (el) => el.dataset.path === state.selected,
    )
    if (!row) return
    list.scrollTop = state.top
    row.scrollIntoView({ block: 'nearest' })
  }, [loading, items])
  function move(chain: Level[], floor: number, view?: View) {
    showAddress(false)
    pending.current = view
    set({ items: [] })
    busy(true)
    search(view?.query || '')
    scope(view?.deep || '')
    update({ chain, floor })
    focusSearch()
  }
  function enter(e: Entry) {
    if (!e.dir) {
      preview(e.path)
      return
    }
    const parent = {
      query,
      deep,
      selected: e.path,
      top: anchor.current?.scrollTop || 0,
      count: items.items.length,
    }
    const next = chain.slice()
    // A recursive search can skip intermediate folders. Keep real parent levels for Alt+Up.
    if (path && deep && e.path.startsWith(path + '/')) {
      let base = path
      for (const name of e.path
        .slice(path.length + 1)
        .split('/')
        .slice(0, -1)) {
        base += '/' + name
        next.push({ path: base, name, dir: true })
      }
    }
    next.push({ ...e, parent, via: chain.length })
    move(next, atTower ? all.indexOf(e) + 1 : floor)
  }
  function back(depth = chain.length - 1) {
    if (depth < 0 || depth >= chain.length) return
    const child = chain[depth]
    const state = here?.via === depth ? here.parent : child.via === depth ? child.parent : undefined
    move(
      chain.slice(0, depth),
      depth ? floor : 0,
      state || { query: '', deep: '', top: 0, selected: child.path, count: 0 },
    )
  }
  function clearSearch() {
    pending.current = undefined
    search('')
    scope('')
    focusSearch()
  }
  function flip(e: Entry) {
    if (departments.has(e.path)) {
      departments.delete(e.path)
      notify('已取消置顶')
    } else {
      departments.set(e.path, e)
      notify('已在项目大厦置顶 · 本页有效')
    }
    feature([...departments.keys()])
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (git || file || e.isComposing || e.keyCode === 229 || e.defaultPrevented || e.metaKey || e.shiftKey)
        return
      if (e.altKey && !e.ctrlKey && /^[1-3]$/.test(e.key)) {
        e.preventDefault()
        if (!e.repeat && hub !== Number(e.key) - 1) go(Number(e.key) - 1)
        return
      }
      if (hub === 2) return
      if (e.altKey && !e.ctrlKey && ['ArrowUp', 'ArrowLeft', 'Home'].includes(e.key)) {
        e.preventDefault()
        if (!e.repeat) back(e.key === 'Home' ? 0 : e.key === 'ArrowLeft' ? here?.via : undefined)
        return
      }
      if (e.altKey && !e.ctrlKey && e.code === 'KeyG' && path) {
        e.preventDefault()
        versions(true)
        return
      }
      if (e.altKey && !e.ctrlKey && e.code === 'KeyA' && path) {
        e.preventDefault()
        if (!e.repeat) study(path)
        return
      }
      if (e.altKey && !e.ctrlKey && e.code === 'KeyC' && path && review) {
        e.preventDefault()
        if (!e.repeat) review(path)
        return
      }
      if (e.altKey && !e.ctrlKey && e.code === 'KeyD' && path) {
        e.preventDefault()
        if (!e.repeat) {
          if (address) focusSearch()
          else showAddress(true)
        }
        return
      }
      if (e.altKey) return
      if (address) {
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault()
          focusSearch()
        }
        return
      }
      if (!e.ctrlKey && e.key === 'Backspace' && !query && path) {
        e.preventDefault()
        if (!e.repeat) back()
      } else if (e.ctrlKey && e.key === 'Enter' && query.trim() && path) {
        e.preventDefault()
        scope(query.trim())
      } else if (!e.ctrlKey && e.key === 'Escape' && (deep || query)) {
        e.preventDefault()
        clearSearch()
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  const Glyph = icon[hub]
  return (
    <Modal onBackdrop={wall} onHighlight={mark} title={h.name} onClose={close} variant="facility">
      <div className="facilityHead">
        <nav className="portals" aria-label="街区地点">
          {hubs.map((d, i) => {
            const Symbol = icon[i]
            return (
              <button
                key={d.key}
                title={d.name + ' · Alt+' + (i + 1)}
                aria-keyshortcuts={'Alt+' + (i + 1)}
                className={hub === i ? 'here' : ''}
                aria-current={hub === i ? 'page' : undefined}
                style={hub === i ? { color: d.color } : undefined}
                onClick={() => {
                  if (hub !== i) go(i)
                  else focusSearch()
                }}
              >
                <Symbol size={16} />
                {d.name}
              </button>
            )
          })}
        </nav>
        <button className="ico close" aria-label="关闭" title="关闭 · Esc" onClick={close}>
          <X size={17} />
        </button>
      </div>
      {hub === 2 ? (
        <NodeBoard report={report} view={view} pick={setView} />
      ) : (
        <>
          <div className="crumbs">
            {here ? (
              <>
                <button
                  className="folderUp"
                  onClick={() => back()}
                  title="上一级 · Alt ↑ 或空搜索框退格"
                  aria-label="上一级"
                  aria-keyshortcuts="Alt+ArrowUp Backspace"
                >
                  <ArrowUp size={17} />
                  <span>上一级</span>
                </button>
                {address ? (
                  <input
                    ref={fullPath}
                    className="dirPath"
                    readOnly
                    aria-label="完整路径"
                    title={path}
                    value={path}
                    onBlur={() => showAddress(false)}
                  />
                ) : (
                  <div ref={trail} className="dirTrail" aria-label="目录路径">
                    <button
                      className="level"
                      onClick={() => back(0)}
                      title={(hub === 0 ? '项目楼层' : '本机目录') + ' · Alt Home'}
                      aria-keyshortcuts="Alt+Home"
                    >
                      {floor ? 'F' + String(floor).padStart(2, '0') : <HardDrive size={15} />}
                    </button>
                    {chain.slice(0, -1).map((e, i) => (
                      <span key={e.path}>
                        <ChevronRight size={12} />
                        <button title={e.path} onClick={() => back(i + 1)}>
                          {e.name}
                        </button>
                      </span>
                    ))}
                    <span>
                      <ChevronRight size={12} />
                      <button
                        className="currentDir"
                        title={path + ' · 查看完整路径 Alt+D'}
                        aria-keyshortcuts="Alt+D"
                        onClick={() => showAddress(true)}
                      >
                        <strong>{here.name}</strong>
                      </button>
                    </span>
                  </div>
                )}
                <button
                  title="在文件管理器中显示"
                  onClick={() =>
                    api('locate', { path, confirm: true, dir: true }).catch((e) => notify(e.message))
                  }
                >
                  <FolderOpen size={16} />
                </button>
                <button
                  title={featured.includes(here.path) ? '取消置顶' : '在项目大厦置顶'}
                  aria-pressed={featured.includes(here.path)}
                  onClick={() => flip(here)}
                >
                  <Star size={16} fill={featured.includes(here.path) ? '#ffc269' : 'none'} />
                </button>
              </>
            ) : (
              <span className="libraryRoot fill">
                <Glyph size={16} />
                {atTower ? '项目楼层' : '本机目录'}
              </span>
            )}
            <button
              title="刷新目录"
              onClick={() => {
                lists.drop('directory:')
                refresh(revision + 1)
              }}
            >
              <RefreshCw size={15} />
            </button>
          </div>
          <div className="tools">
            <SearchBox
              value={query}
              change={(s) => {
                pending.current = undefined
                search(s)
                if (deep) scope('')
              }}
              hint={atTower ? '搜索项目 · Enter 上楼' : path ? '筛选当前目录' : '搜索本机目录'}
            />
            {path && (
              <button
                className="btn deep"
                disabled={!query.trim()}
                onClick={() => {
                  scope(query.trim())
                  focusSearch()
                }}
                title="搜索子目录 · Ctrl Enter"
                aria-keyshortcuts="Control+Enter"
              >
                深搜 <span aria-hidden="true">Ctrl ↵</span>
              </button>
            )}
          </div>
          <div className="scroll list libraryList" ref={anchor}>
            {showing.map((e) => (
              <div className="line" key={e.path}>
                <button
                  className="row fill"
                  data-path={e.path}
                  data-restore={pending.current?.selected === e.path ? '' : undefined}
                  title={e.path}
                  onClick={() => enter(e)}
                >
                  {atTower ? (
                    <span className="floorNumber">F{String(all.indexOf(e) + 1).padStart(2, '0')}</span>
                  ) : e.dir ? (
                    path ? (
                      <Folder size={19} color={h.color} />
                    ) : (
                      <HardDrive size={19} color={h.color} />
                    )
                  ) : (
                    <FileText size={18} />
                  )}
                  <span className="crop fill">
                    <strong>{e.name}</strong>
                    <small>
                      {atTower
                        ? e.sub || '置顶目录'
                        : e.sub || (!e.dir ? size(e.size) : e.updated ? time(e.updated, true) : '')}
                    </small>
                  </span>
                  {e.dir ? <ChevronRight size={15} /> : <File size={13} />}
                </button>
                {e.dir && (
                  <button className="ico pinFloor" title="在项目大厦置顶" onClick={() => flip(e)}>
                    <Star size={15} fill={featured.includes(e.path) ? '#ffc269' : 'none'} />
                  </button>
                )}
              </div>
            ))}
            {err ? (
              <p className="warn">{err}</p>
            ) : (
              !showing.length && (
                <Empty loading={loading}>
                  {loading
                    ? '正在读取…'
                    : atTower
                      ? '没有匹配项目，可在文件馆置顶目录'
                      : '这里没有匹配的可见文件'}
                </Empty>
              )
            )}
            {items.next != null && (
              <button className="foot" onClick={more} disabled={opening}>
                {opening ? '加载中' : '加载更多'} · {items.items.length} / {items.total}
              </button>
            )}
          </div>
          <div className="libraryFoot">
            <span className="fill">
              <Layers3 size={15} />
              {deep ? '深搜 · ' : ''}
              {showing.length} 项{items.partial ? ' · 部分目录' : ''}
            </span>
            {path && (
              <button
                className="ico"
                title="版本轨迹 · Alt+G"
                aria-label="版本轨迹"
                onClick={() => versions(true)}
              >
                <GitBranch size={19} />
              </button>
            )}
            {path && (
              <button
                className="ico"
                aria-label="书院拆解"
                onClick={() => study(path)}
                title="问津书院 · 拆读当前项目 Alt+A"
                aria-keyshortcuts="Alt+A"
              >
                <GraduationCap size={19} />
              </button>
            )}
            {path && ask ? (
              <>
                {review && (
                  <button
                    className="btn codexCall"
                    onClick={() => review(path)}
                    aria-keyshortcuts="Alt+C"
                    title={'给 ' + engineerName + ' 起草只读审查请求 · Alt+C'}
                  >
                    <CodeXml size={16} /> {engineerName} 审查 <kbd>Alt C</kbd>
                  </button>
                )}
                {!isEngineer && (
                  <button className="btn" onClick={() => ask(path, true)}>
                    <MessageCircle size={15} />
                    与智能体讨论
                  </button>
                )}
              </>
            ) : (
              <small>只读 · Enter 进入</small>
            )}
          </div>
        </>
      )}
      {git && path && (
        <GitRoom
          path={path}
          review={review}
          close={() => versions(false)}
          study={study}
          bounties={bounties}
          plan={plan}
        />
      )}
      {file && (
        <FilePreview
          path={file}
          local
          close={() => preview('')}
          ask={ask ? (path) => ask(path, false) : undefined}
        />
      )}
    </Modal>
  )
}
