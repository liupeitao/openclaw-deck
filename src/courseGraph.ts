// Pure graph operations. Only the local, sampled report is authoritative for edges.
export type SymbolRef = { id?: number; name: string; line: number; kind?: string }
type Call = { from: number; to: number; line: number }
export type Graph =
  | { state: 'pending'; id: string }
  | { state: 'fallback'; reason: string }
  | { state: 'ready'; parsed: number; total: number; limited: boolean; calls: Call[] }
export type Source = {
  path: string
  type: string
  lines?: number
  imports: { path: string; line: number; names?: string[] }[]
  symbols: SymbolRef[]
  top?: number
  usedBy: string[]
}
export type Report = {
  graph?: Graph
  name: string
  path: string
  partial: boolean
  dirs: number
  languages: Record<string, number>
  files: Source[]
  steps: { stage: string; path: string; why: string; prompt: string }[]
}
export type Mode = 'tree' | 'links' | 'symbols' | 'calls'
export type Focus = { mode: Mode; file: string; dir: string; bucket?: string; node?: number }
export type Pin = { path: string; line: number; label: string; note: string }
export type Reader = (reply: string) => number
export const leaf = (path: string) => path.split('/').pop()!
export const parent = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
export const kindName: Record<string, string> = {
  entry: '入口候选',
  module: '模块',
  test: '测试',
  manifest: '清单',
  readme: '文档',
}

export function graphIndex(report: Report) {
  const byPath = new Map(report.files.map((item) => [item.path, item]))
  const rank = new Map(report.steps.map((s, i) => [s.path, i]))
  const entry = report.steps.find((s) => s.stage === '找入口')?.path
  const previous = new Map<string, { path: string; line: number }>()
  if (entry) {
    // One breadth-first pass on directed edges. A cycle can never overwrite its first visit.
    const queue = [entry]
    for (const path of queue) {
      for (const edge of byPath.get(path)?.imports || []) {
        if (edge.path === entry || !byPath.has(edge.path) || previous.has(edge.path)) continue
        previous.set(edge.path, { path, line: edge.line })
        queue.push(edge.path)
      }
    }
  }
  function route(to: string) {
    const hops: { from: string; to: string; line: number }[] = []
    for (let p = previous.get(to); p; p = previous.get(to)) {
      hops.push({ from: p.path, to, line: p.line })
      to = p.path
    }
    return hops.reverse()
  }
  type Vertex = { path: string; name: string; line: number; id: number }
  const vertices = new Map<number, Vertex>()
  const outgoing = new Map<number, Call[]>(),
    incoming = new Map<number, Call[]>()
  for (const f of report.files) {
    if (f.top) vertices.set(f.top, { path: f.path, name: '文件顶层', line: 1, id: f.top })
    for (const s of f.symbols)
      if (s.id) vertices.set(s.id, { path: f.path, name: s.name, line: s.line, id: s.id })
  }
  function record(map: Map<number, Call[]>, id: number, call: Call) {
    if (!map.has(id)) map.set(id, [])
    map.get(id)!.push(call)
  }
  if (report.graph?.state === 'ready')
    for (const call of report.graph.calls) {
      if (!vertices.has(call.from) || !vertices.has(call.to)) continue
      record(outgoing, call.from, call)
      record(incoming, call.to, call)
    }
  function connected(id?: number) {
    return !!id && (incoming.has(id) || outgoing.has(id))
  }
  function functions(file: Source) {
    const ids = file.symbols.filter((s) => connected(s.id)).map((s) => s.id!)
    if (connected(file.top)) ids.push(file.top!)
    return ids.map((id) => vertices.get(id)!)
  }
  function center(file: Source, node?: number) {
    const hit = node && connected(node) ? vertices.get(node) : undefined
    if (hit && hit.path === file.path) return hit
    const list = functions(file)
    return list.find((s) => incoming.has(s.id) && outgoing.has(s.id)) || list[0]
  }
  function calls(file: Source, node?: number): [Arm[], Arm[]] {
    const item = center(file, node)
    if (!item) return [[], []]
    function side(list: Call[], left: boolean) {
      return list.map((call) => {
        const a = vertices.get(call.from)!,
          b = vertices.get(call.to)!,
          end = left ? a : b
        return {
          node: end.id,
          path: end.path,
          label: end.name,
          hint: leaf(end.path) + ' · L' + end.line,
          at: a.path,
          line: call.line,
          description:
            a.name +
            ' → ' +
            b.name +
            ' · 调用处 ' +
            a.path +
            ' L' +
            call.line +
            ' · 定义 ' +
            end.path +
            ' L' +
            end.line,
        }
      })
    }
    return [side(incoming.get(item.id) || [], true), side(outgoing.get(item.id) || [], false)]
  }
  function hubs() {
    return [...incoming.entries()]
      .map(([id, list]) => ({
        ...vertices.get(id)!,
        from: list.length,
        to: outgoing.get(id)?.length || 0,
      }))
      .sort((a, b) => b.from + b.to - (a.from + a.to) || a.path.localeCompare(b.path) || a.line - b.line)
      .slice(0, 8)
  }
  return { report, byPath, entry, rank, route, connected, functions, center, calls, hubs }
}
export type Index = ReturnType<typeof graphIndex>
export type Branch = { label: string; dir?: string; items: Source[] }
export function cluster(index: Index, dir: string): Branch[] {
  const prefix = dir ? dir + '/' : ''
  const groups = new Map<string, Branch>()
  for (const item of index.report.files) {
    if (!item.path.startsWith(prefix)) continue
    const sub = item.path.slice(prefix.length)
    const head = sub.includes('/') ? sub.split('/')[0] : ''
    const key = head ? '/' + head : item.type
    const group = groups.get(key) || {
      label: head || kindName[item.type] || '文件',
      dir: head ? prefix + head : undefined,
      items: [] as Source[],
    }
    group.items.push(item)
    groups.set(key, group)
  }
  const order = (f: Source) => index.rank.get(f.path) ?? 1000 - f.usedBy.length
  for (const g of groups.values()) g.items.sort((a, b) => order(a) - order(b))
  return [...groups.values()].sort(
    (a, b) => order(a.items[0]) - order(b.items[0]) || b.items.length - a.items.length,
  )
}
export type Arm = {
  path: string
  line: number
  at: string
  label: string
  hint?: string
  node?: number
  description?: string
}
export function arms(f: Source, mode: Mode, index: Index, node?: number): [Arm[], Arm[]] {
  if (mode === 'calls') return index.calls(f, node)
  if (mode === 'symbols') {
    const points = f.symbols.map((s) => ({
      path: f.path,
      at: f.path,
      line: s.line,
      label: s.name,
      hint: s.kind,
      node: index.connected(s.id) ? s.id : undefined,
    }))
    const k = Math.ceil(points.length / 2)
    return [points.slice(0, k), points.slice(k)]
  }
  const incoming = f.usedBy.flatMap((path) => {
    const edge = index.byPath.get(path)?.imports.find((e) => e.path === f.path)
    return edge ? [{ path, line: edge.line, at: path, label: leaf(path), hint: edge.names?.join(', ') }] : []
  })
  const outgoing = f.imports.map((e) => ({
    path: e.path,
    at: f.path,
    line: e.line,
    label: leaf(e.path),
    hint: e.names?.join(', '),
  }))
  return [incoming, outgoing]
}

// An assistant's Markdown is a set of proposed annotations, never an address to open.
export function citations(text: string, index: Index): Pin[] {
  const pins: Pin[] = []
  let fence = ''
  for (const row of text.slice(0, 64000).split('\n')) {
    const mark = row.trimStart().match(/^(`{3,}|~{3,})/)?.[1]
    if (mark) {
      if (!fence) fence = mark
      else if (mark.startsWith(fence)) fence = ''
      continue
    }
    if (fence) continue
    for (const match of row.matchAll(
      /(?<!!)\[([^\[\]]{1,110})\]\(([^()#\n]{1,1000})#L(\d{1,7})(?:-L?\d+)?\)/g,
    )) {
      let path
      try {
        path = decodeURIComponent(match[2]).replace(/^\.\//, '')
      } catch {
        continue
      }
      const line = Number(match[3]),
        file = index.byPath.get(path)
      if (
        !file?.lines ||
        line < 1 ||
        line > file.lines ||
        pins.some((p) => p.path === path && p.line === line)
      )
        continue
      const note = row
        .slice(match.index! + match[0].length)
        .replace(/^[\s·:：—-]+/, '')
        .slice(0, 130)
      pins.push({ path, line, label: match[1].replace(/[`*]/g, ''), note })
      if (pins.length >= 8) return pins
    }
  }
  return pins
}
