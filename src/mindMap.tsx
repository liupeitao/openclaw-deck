import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowRight,
  Braces,
  GitFork,
  Cpu,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  FileCode2,
  FolderOpen,
  Minus,
  Plus,
} from 'lucide-react'
import {
  arms,
  cluster,
  leaf,
  parent,
  kindName,
  type Focus,
  type Source,
  type Index,
  type Arm,
  type Pin,
} from './courseGraph'
import { Landscape, Seal } from './ink'

const palette = ['#66e6cc', '#ffc978', '#87c9ff', '#fe9e8a', '#c4a4ff', '#aeda7d']
type Props = {
  index: Index
  blocked: boolean
  focus: Focus
  move: (next: Focus) => void
  open: (path: string, line?: number) => void
  back?: () => void
  explore: () => void
  explain: () => void
  pins: Pin[]
  visit: (n: number) => void
  activePin?: number
}
type View = { x: number; y: number; k: number }
const home: View = { x: 0, y: 0, k: 1 }
function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(n, max))
}
function branch(
  x: number,
  y: number,
  u: number,
  v: number,
  shade: string,
  key: string,
  weight: number,
  vertical: boolean,
) {
  const dx = u - x,
    dy = v - y
  const sway = Math.sign(dx) * Math.min(24, Math.abs(dx) * 0.14)
  const a = vertical ? x + dx * 0.96 : x + dx * (0.38 + 0.08 * Math.cos(dy * 0.025))
  const b = vertical ? y + dy * 0.25 : y + dy * 0.12 + sway
  const c = vertical ? u - dx * 0.08 : u - dx * 0.43
  const d = vertical ? v - dy * 0.48 : v - sway * 0.82
  const spread = weight * (vertical ? 1 : 0),
    rise = weight * (vertical ? 0 : 1)
  const spine = 'M' + x + ' ' + y + ' C' + [a, b, c, d, u, v].join(' ')
  // Offset the control points of the return stroke to taper like a brush.
  return (
    <g key={key} className="inkBranch" style={{ color: shade }}>
      <path d={spine} stroke="currentColor" strokeOpacity=".13" strokeWidth={weight + 3} fill="none" />
      <path
        d={
          spine +
          ' C' +
          [c - spread * 0.12, d - rise * 0.12, a + spread, b + rise, x + spread * 0.6, y + rise * 0.6].join(
            ' ',
          ) +
          'Z'
        }
        fill="currentColor"
        opacity=".77"
      />
      <path d={spine} fill="none" stroke="currentColor" strokeWidth="1.15" opacity=".9" />
      <path
        d={
          'M' +
          x +
          ' ' +
          y +
          ' C' +
          [a + spread * 1.65, b + rise * 1.65, c - spread * 0.54, d - rise * 0.54, u, v].join(' ')
        }
        fill="none"
        stroke="currentColor"
        opacity=".35"
        strokeWidth=".8"
      />
      <path
        className="flux"
        d={spine}
        pathLength={100}
        fill="none"
        stroke="#fff6d7"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <circle cx={u} cy={v} r={weight > 4 ? 3.5 : 2.4} fill="currentColor" />
    </g>
  )
}
const pos = (x: number, y: number, width: number, shade: string) =>
  ({ left: x, top: y, width, '--branch': shade }) as CSSProperties
export function MindMap({
  index,
  blocked,
  focus,
  move,
  open,
  back,
  explain,
  explore,
  pins,
  visit,
  activePin,
}: Props) {
  const { mode, dir, bucket } = focus
  const tree = mode === 'tree',
    symbols = mode === 'symbols',
    calls = mode === 'calls'
  const file = index.byPath.get(focus.file)!
  const graph = index.report.graph
  const fn = calls ? index.center(file, focus.node) : undefined
  const analysis =
    graph?.state === 'ready'
      ? 'CodeGraph · ' +
        graph.parsed +
        '/' +
        graph.total +
        ' 份源码 · ' +
        graph.calls.length +
        ' 处静态调用' +
        (graph.limited ? ' · 部分采样' : '')
      : graph?.state === 'pending'
        ? 'CodeGraph 正在解析…'
        : (graph?.reason || '未启用 CodeGraph') + ' · 基础分析'
  const plane = useRef<HTMLDivElement>(null)
  const [{ width, height }, resize] = useState({ width: 1150, height: 550 })
  const [view, setView] = useState(home)
  const [page, go] = useState(0)
  const [hover, light] = useState('')
  const [detail, hint] = useState('')
  const drag = useRef<{ x: number; y: number; view: View } | undefined>(undefined)

  useLayoutEffect(() => {
    const el = plane.current!
    const measure = () => resize({ width: el.clientWidth || 1150, height: el.clientHeight || 550 })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const narrow = width < 780
  const zoom = Math.min(1, width / (narrow ? 366 : 1100), height / (narrow ? 428 : 469)) || 1
  const w = width / zoom,
    h = height / zoom,
    cx = w / 2,
    cy = narrow ? 76 : h * 0.47
  const groups = useMemo(() => (tree ? cluster(index, dir) : []), [tree, index, dir])
  const subset = groups.find((g) => !g.dir && g.label === bucket)
  const direct = tree && (!!subset || groups.length === 1)
  const files = tree ? (subset || groups[0])?.items || [] : []
  const pagesize = narrow ? 8 : 2 * clamp(Math.floor(h / 56), 7, 12)
  const groupsPerPage = narrow ? 4 : 6
  const halves = useMemo(() => arms(file, mode, index, focus.node), [file, mode, index, focus.node])
  const per = pagesize / 2
  const total = tree
    ? Math.ceil(direct ? files.length / pagesize : groups.length / groupsPerPage)
    : Math.ceil(Math.max(...halves.map((a) => a.length)) / per)
  const current = Math.min(page, Math.max(0, total - 1))
  const begin = current * (direct ? pagesize : groupsPerPage)
  const chosen = groups.slice(begin, begin + groupsPerPage)
  const entry = dir || bucket ? file.path : index.entry
  const heading = tree ? bucket || leaf(dir) || index.report.name : fn?.name || leaf(file.path)
  const sub = fn
    ? leaf(file.path) + ' · L' + fn.line
    : tree
      ? (subset?.items.length ?? groups.reduce((n, g) => n + g.items.length, 0)) + ' 份文件'
      : (entry === file.path ? '入口' : kindName[file.type]) +
        (file.lines != null ? ' · ' + file.lines + ' 行' : '')
  const links: ReactNode[] = [],
    labels: ReactNode[] = []
  const vertical = narrow
  const related = tree ? undefined : halves
  function pick(path: string) {
    const chosen = index.byPath.get(path)!
    if (tree && !chosen.imports.length && !chosen.usedBy.length && !chosen.symbols.length) {
      open(path)
      return
    }
    move({ mode: 'links', file: path, dir: '' })
  }
  function emphasize(name: string, title: string) {
    return {
      onMouseEnter: () => {
        light(name)
        hint(title)
      },
      onMouseLeave: () => {
        light('')
        hint('')
      },
      onFocus: () => {
        light(name)
        hint(title)
      },
      onBlur: () => {
        light('')
        hint('')
      },
    }
  }
  function faded(key: string) {
    return hover ? (key !== hover ? ' dimmed' : ' traced') : ''
  }
  // A flat layer is also used for a folder containing just one kind of file.
  function tip(
    item: Source,
    shade: string,
    key: string,
    id: string,
    x: number,
    y: number,
    length: number,
    side: number,
    arm?: Arm,
  ) {
    const text = arm?.label || leaf(item.path)
    const description =
      arm?.description ||
      (arm
        ? arm.at +
          '  L' +
          arm.line +
          (symbols ? ' · ' + arm.label : '  →  ' + (side < 0 ? file.path : item.path))
        : item.path)
    const detail = arm?.hint || (arm && !symbols ? parent(item.path) : '')
    const marker = pins.findIndex((p) => p.path === item.path && (!symbols || p.line === arm?.line))
    return (
      <div
        key={id}
        style={pos(x, y, length, shade)}
        data-current={(tree && focus.file === item.path) || undefined}
        className={'mapTip ' + (side < 0 ? 'west' : 'east') + (arm ? ' linked' : '') + faded(key)}
        {...emphasize(key, description)}
        data-lower={y > h * 0.55 || undefined}
      >
        <button
          className="twig"
          data-file={item.path}
          aria-label={description}
          onClick={() =>
            calls && arm
              ? move({ mode: 'calls', node: arm.node, file: item.path, dir: '' })
              : symbols && arm
                ? open(arm.at, arm.line)
                : pick(item.path)
          }
        >
          {calls ? <GitFork size={15} /> : symbols ? <Braces size={16} /> : <FileCode2 size={15} />}
          <span>
            <strong>{text}</strong>
            {detail && <small>{detail}</small>}
          </span>
        </button>
        {symbols && arm?.node && (
          <button
            className="callJump"
            aria-label={'追踪调用 ' + text}
            title={'追踪调用 ' + text}
            onClick={() => move({ mode: 'calls', node: arm.node, file: item.path, dir: '' })}
          >
            <GitFork size={15} />
          </button>
        )}
        {marker >= 0 && (
          <button
            className="marked"
            onClick={() => visit(marker)}
            title={pins[marker].label + ' · ' + pins[marker].note}
          >
            {marker + 1}
          </button>
        )}
        {arm && (
          <button
            className="edgeLine"
            onClick={() => open(arm.at, arm.line)}
            title={'查看 ' + arm.at + ' 第 ' + arm.line + ' 行'}
          >
            L{arm.line}
          </button>
        )}
        <span className="sourceHint" aria-hidden="true">
          <strong>{description}</strong>
          {arm?.hint && <em>{arm.hint}</em>}
          <small>
            {item.imports.length} 个导入 · {item.usedBy.length} 个引用方
            {item.lines != null ? ' · ' + item.lines + ' 行' : ''}
          </small>
          {!symbols && !calls && item.symbols.length > 0 && (
            <em>
              {item.symbols
                .slice(0, 3)
                .map((s) => s.name)
                .join(' · ')}
            </em>
          )}
        </span>
      </div>
    )
  }
  if (tree && !direct) {
    chosen.forEach((g, i) => {
      const side = i % 2 ? 1 : -1,
        row = Math.floor(i / 2)
      const count = Math.ceil((chosen.length - (i % 2)) / 2)
      const gap = (narrow ? h - 162 : h) / Math.max(count, narrow ? 2 : 2.6)
      const gy = (narrow ? (h + 162) / 2 : h / 2) + (row - (count - 1) / 2) * gap
      const x = cx + side * w * (narrow ? 0.245 : 0.211)
      const y = narrow ? gy - gap * 0.29 : gy + (side < 0 ? -1 : 1) * Math.cos(row * 3) * gap * 0.082
      const color = palette[i],
        key = 'g' + i
      const width = narrow ? w * 0.4 : w * 0.121
      const max = narrow ? 2 : 3
      const items = g.items.slice(0, max)
      const stroke = [
        branch(cx, cy, narrow ? x : x - (side * width) / 2, narrow ? y - 15 : y, color, 'ink', 8, vertical),
      ]
      labels.push(
        <button
          key={key}
          className={'mapFork' + faded(key)}
          style={pos(x, y, width, color)}
          {...emphasize(key, (g.dir || g.label) + ' · ' + g.items.length + ' 份文件，点击展开')}
          onClick={() => {
            const file = g.items.some((f) => f.path === focus.file) ? focus.file : g.items[0].path
            move(
              g.dir ? { ...focus, file, dir: g.dir, bucket: undefined } : { ...focus, file, bucket: g.label },
            )
          }}
          title={'展开 ' + (g.dir || g.label)}
        >
          {g.dir ? <FolderOpen size={17} /> : <Braces size={16} />}
          <b>{g.label}</b>
          <small>{g.items.length}</small>
        </button>,
      )
      items.forEach((item, j) => {
        const tx = narrow ? x : cx + side * w * 0.402
        const ty = narrow
          ? y + gap * (0.27 + j * 0.245)
          : y + (j - (items.length - 1) / 2) * Math.min(48, gap * 0.267)
        const tw = narrow ? w * 0.41 : w * 0.176
        stroke.push(
          branch(
            narrow ? x - side * width * 0.43 : x + side * width * 0.45,
            y,
            narrow ? tx - side * tw * 0.48 : tx - side * tw * 0.5,
            ty,
            color,
            's' + j,
            2.1,
            vertical,
          ),
        )
        labels.push(tip(item, color, key, key + '-' + j, tx, ty, tw, side))
      })
      links.push(
        <g key={key} className={faded(key)}>
          {stroke}
        </g>,
      )
    })
  } else {
    const flat = files.slice(begin, begin + pagesize)
    for (const side of [-1, 1]) {
      const arm = related?.[side < 0 ? 0 : 1] || []
      const list = tree
        ? flat.filter((_, i) => i % 2 === (side > 0 ? 1 : 0)).map((f) => ({ path: f.path }))
        : arm.length <= per
          ? arm
          : arm.slice(current * per, (current + 1) * per)
      list.forEach((p, i) => {
        const ref = 'line' in p ? (p as Arm) : undefined
        const point = index.byPath.get(p.path)!
        const gap = (narrow ? h - 174 : h) / Math.max(list.length, 3)
        const angle = i - (list.length - 1) * 0.5
        const x =
          cx +
          side * w * (narrow ? 0.248 : 0.347 - 0.065 * Math.pow(angle / Math.max(list.length / 2, 1.5), 2))
        const y = (narrow ? (h + 164) / 2 : h * 0.5) + angle * gap
        const key = 't' + side + '-' + i
        const tw = w * (narrow ? 0.425 : 0.273)
        const shade = tree || symbols ? palette[(2 * i + Number(side > 0)) % 6] : palette[side < 0 ? 0 : 1]
        links.push(
          <g key={key} className={faded(key) + (side < 0 && !tree && !symbols ? ' incoming' : '')}>
            {branch(cx, cy, narrow ? x : x - side * tw * 0.5, narrow ? y - 16 : y, shade, key, 4.6, vertical)}
          </g>,
        )
        labels.push(tip(point, shade, key, key, x, y, tw, side, ref))
      })
    }
  }
  function change(k: number, px = 0, py = 0) {
    setView((v) => {
      const next = clamp(v.k * k, 0.64, 2.6)
      return { k: next, x: px + ((v.x - px) * next) / v.k, y: py + ((v.y - py) * next) / v.k }
    })
  }
  function reset() {
    setView(home)
  }
  useLayoutEffect(() => {
    const node = plane.current!
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || e.metaKey) return
      e.preventDefault()
      const r = node.getBoundingClientRect()
      change(
        Math.exp(-clamp(e.deltaY, -150, 150) * 0.0017),
        e.clientX - r.left - r.width / 2,
        e.clientY - r.top - r.height / 2,
      )
    }
    node.addEventListener('wheel', wheel, { passive: false })
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        (e.target as HTMLElement)?.closest('input,textarea,select') ||
        node.closest('dialog') !== Array.from(document.querySelectorAll('dialog[open]')).at(-1) ||
        node.closest('.inner')?.querySelector('.studyShade')
      )
        return
      if (e.key === '+' || e.key === '=') change(1.2)
      else if (e.key === '-') change(1 / 1.2)
      else if (e.key === '0') reset()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => {
      node.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', key)
    }
  }, [])
  return (
    <div inert={blocked} className={'graphPaper' + (narrow ? ' portraitMap' : '')}>
      <Landscape />
      <div className="graphLegend">
        {back && (
          <button onClick={back} title="上一步 · 退格">
            <ChevronLeft size={16} />
            返回
          </button>
        )}
        {tree ? (
          <span>
            {bucket || dir || '项目结构'}　{direct ? files.length + ' 个文件' : groups.length + ' 个分支'}
          </span>
        ) : calls ? (
          <>
            <span className="from">
              <ArrowRight size={15} />
              调用方 {halves[0].length}
            </span>
            {fn && (
              <select
                className="callSelect"
                aria-label="切换调用链起点"
                value={fn.id}
                title={file.path + ' · 切换函数'}
                onChange={(e) => move({ ...focus, node: Number(e.target.value) })}
              >
                {index.functions(file).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · L{item.line}
                  </option>
                ))}
              </select>
            )}
            <span className="to">
              被调方 {halves[1].length}
              <ArrowRight size={15} />
            </span>
          </>
        ) : symbols ? (
          <span>符号定位　{file.symbols.length} 处</span>
        ) : (
          <>
            <span className="from">
              <ArrowRight size={15} />
              引用它的文件 {file.usedBy.length}
            </span>
            <span className="to">
              它导入的文件 {file.imports.length}
              <ArrowRight size={15} />
            </span>
          </>
        )}
      </div>
      <div
        className="graphPlane"
        ref={plane}
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as Element).closest('button')) return
          drag.current = { x: e.clientX, y: e.clientY, view }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const a = drag.current
          if (a && e.currentTarget.hasPointerCapture(e.pointerId)) {
            setView({
              ...a.view,
              x: clamp(a.view.x + e.clientX - a.x, -width * view.k * 0.75, width * view.k * 0.75),
              y: clamp(a.view.y + e.clientY - a.y, -height * view.k * 0.75, height * view.k * 0.75),
            })
          }
        }}
        onLostPointerCapture={() => {
          drag.current = undefined
        }}
      >
        <div
          className="graphWorld"
          style={{
            width: w,
            height: h,
            transform:
              'translate(-50%,-50%) translate(' +
              view.x +
              'px,' +
              view.y +
              'px) scale(' +
              zoom * view.k +
              ')',
          }}
        >
          <svg className="inkLines" width={w} height={h} aria-hidden="true">
            {links}
          </svg>
          <button
            className="rootSeal"
            title={
              tree
                ? '进入文件 · ' + (entry || file.path)
                : file.path + (fn ? ' · L' + fn.line : '') + ' · 查看源码'
            }
            style={{ left: cx, top: cy }}
            onClick={() =>
              tree
                ? pick(entry || file.path)
                : open(file.path, activePin != null ? pins[activePin].line : fn?.line)
            }
          >
            <Seal />
            <strong>{heading}</strong>
            <small>{sub}</small>
            {activePin != null && <span className="pinnedLine">砚舟 · L{pins[activePin].line}</span>}
          </button>
          {labels}
          {!labels.length && (
            <div className="noArms">
              <span>
                {calls
                  ? graph?.state !== 'ready'
                    ? analysis
                    : file.top
                      ? '未解析到直接函数调用'
                      : '此文件仅有基础分析'
                  : symbols
                    ? '未提取到静态符号'
                    : '未解析到直接的本地引用'}
              </span>
              {calls && graph?.state === 'ready' && graph.calls.length > 0 ? (
                <button onClick={explore}>查看关键函数</button>
              ) : (
                <button onClick={() => move({ mode: 'tree', dir: '', file: file.path })}>查看仓库全景</button>
              )}
              <button onClick={explain}>请砚舟指路</button>
            </div>
          )}
        </div>
      </div>
      <div className="graphFoot">
        <button
          className="graphStatus"
          onClick={explore}
          aria-label="解析范围与关键函数"
          title={analysis + ' · 查看关键函数'}
          data-state={graph?.state}
        >
          <Cpu size={15} />
          <b>
            {graph?.state === 'ready'
              ? 'CodeGraph' + (graph.limited || graph.parsed < graph.total ? ' · 部分' : '')
              : graph?.state === 'pending'
                ? '解析中'
                : '基础分析'}
          </b>
        </button>
        {activePin != null && (
          <div className="graphPages tour">
            <button aria-label="上一处标注" disabled={!activePin} onClick={() => visit(activePin - 1)}>
              <ChevronLeft size={16} />
            </button>
            砚舟 {activePin + 1} / {pins.length}
            <button
              aria-label="下一处标注"
              disabled={activePin + 1 >= pins.length}
              onClick={() => visit(activePin + 1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}
        <span title={detail || file.path}>
          {detail ||
            (tree
              ? '选目录展开 · 选文件追踪引用'
              : calls
                ? '点击函数继续追踪 · 行号查看调用处 · 中心查看定义'
                : symbols
                  ? '点击符号定位源码 · 分叉图标追踪调用'
                  : '左侧引用当前文件，当前文件导入右侧 · 点击行号核对')}
        </span>
        {total > 1 && (
          <div className="graphPages">
            <button
              aria-label="上一组分支"
              disabled={!current}
              onClick={() => {
                go(current - 1)
                reset()
              }}
            >
              <ChevronLeft size={15} />
            </button>
            {current + 1} / {total}
            <button
              aria-label="下一组分支"
              disabled={current >= total - 1}
              onClick={() => {
                go(current + 1)
                reset()
              }}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}
        <div className="graphZoom">
          <button aria-label="缩小" onClick={() => change(1 / 1.2)}>
            <Minus size={16} />
          </button>
          <button title="居中 · 0" onClick={reset}>
            <Crosshair size={15} />
            {Math.round(view.k * 100)}%
          </button>
          <button aria-label="放大" onClick={() => change(1.2)}>
            <Plus size={16} />
          </button>
        </div>
      </div>
    </div>
  )
}
