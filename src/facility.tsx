import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  Building2,
  ChevronRight,
  Clock,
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
  Search,
  Footprints,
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
type Context = { chain: Entry[]; floor: number }
const memory = new Map<number, Context>()
export function Facility({
  hub,
  report,
  close,
  go,
  ask,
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
  const [query, search] = useState(''),
    [deep, scope] = useState(''),
    [err, warn] = useState(''),
    [loading, busy] = useState(true)
  const [file, preview] = useState(''),
    [featured, feature] = useState([...departments.keys()])
  const order = useRef(0)
  const [opening, queue] = useState(false)
  const all = atTower
    ? [...departments.values(), ...items.items.filter((i) => !departments.has(i.path))]
    : items.items
  const showing = all.filter((i) => matches(query, i.name, i.sub, atTower ? i.path : undefined))
  const anchor = useRef<HTMLDivElement>(null)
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
    memory.set(hub, ctx)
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
  }, [hub, ctx, showing.length, loading, key, target?.path, featured])
  useEffect(() => {
    if (hub === 2) return
    const gen = ++order.current
    set({ items: [] })
    busy(true)
    warn('')
    queue(false)
    if (anchor.current) anchor.current.scrollTop = 0
    api<Listing>(atTower ? 'projects' : 'browse', { path, search: deep })
      .then((data) => {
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
  function enter(e: Entry) {
    if (!e.dir) {
      preview(e.path)
      return
    }
    set({ items: [] })
    search('')
    scope('')
    update({ chain: [...chain, e], floor: atTower ? all.indexOf(e) + 1 : floor })
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>('dialog.facility .search input')?.focus(),
    )
  }
  function back() {
    if (deep || query) {
      search('')
      scope('')
      return
    }
    if (!path) return close()
    set({ items: [] })
    update({ chain: chain.slice(0, -1), floor: chain.length === 1 ? 0 : floor })
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>('dialog.facility .search input')?.focus(),
    )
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
      if (file || e.isComposing) return
      if (e.altKey && e.key === 'ArrowUp') {
        e.preventDefault()
        back()
      }
      if (e.ctrlKey && e.key === 'Enter' && query.trim() && path) {
        e.preventDefault()
        scope(query.trim())
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const Glyph = icon[hub]
  return (
    <Modal onBackdrop={wall} onHighlight={mark} title={h.name} onClose={close} variant="facility">
      <nav className="portals">
        {hubs.map((d, i) => (
          <button
            key={d.key}
            className={hub === i ? 'here' : ''}
            style={{ color: d.color }}
            onClick={() => go(i)}
          >
            {d.name}
          </button>
        ))}
      </nav>
      {hub === 2 ? (
        <NodeBoard report={report} view={view} pick={setView} />
      ) : (
        <>
          <div className="crumbs">
            {path ? (
              <button onClick={back} title="上一级 · Alt ↑">
                <ArrowUp size={17} />
              </button>
            ) : (
              <Glyph size={18} />
            )}
            <strong className="crop fill" title={path}>
              {here?.name || (atTower ? '项目楼层' : '本机目录')}
            </strong>
            {floor > 0 && <b className="level">F{String(floor).padStart(2, '0')}</b>}
            {here && (
              <>
                <button
                  title="在文件管理器中显示"
                  onClick={() =>
                    api('locate', { path, confirm: true, dir: true }).catch((e) => notify(e.message))
                  }
                >
                  <FolderOpen size={17} />
                </button>
                <button title="在项目大厦置顶" onClick={() => flip(here)}>
                  <Star size={16} fill={featured.includes(here.path) ? 'currentColor' : 'none'} />
                </button>
              </>
            )}
            <button title="刷新目录" onClick={() => refresh(revision + 1)}>
              <RefreshCw size={16} />
            </button>
          </div>
          {here && <code className="dirPath">{path}</code>}
          <div className="tools">
            <SearchBox
              value={query}
              change={(s) => {
                search(s)
                if (deep) scope('')
              }}
              hint={
                atTower
                  ? '搜索项目 · Enter 上楼'
                  : path
                    ? '筛选本层 · Ctrl + Enter 搜索子目录'
                    : '搜索本机目录'
              }
            />
            {path && (
              <button
                className="btn deep"
                disabled={!query.trim()}
                onClick={() => scope(query.trim())}
                title="搜索子目录 · Ctrl Enter"
              >
                <Search size={16} />
                深搜
              </button>
            )}
          </div>
          <div className="scroll list libraryList" ref={anchor}>
            {showing.map((e) => (
              <div className="line" key={e.path}>
                <button className="row fill" data-path={e.path} title={e.path} onClick={() => enter(e)}>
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
            {path && ask ? (
              <button className="btn" onClick={() => ask(path, true)}>
                <MessageCircle size={15} />
                与智能体讨论
              </button>
            ) : (
              <small>只读 · Enter 进入</small>
            )}
          </div>
        </>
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
