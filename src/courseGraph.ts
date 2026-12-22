// Pure graph operations. Only the local, sampled report is authoritative for edges.
export type Source = {
  path: string
  type: string
  lines?: number
  imports: { path: string; line: number; names?: string[] }[]
  symbols: { name: string; line: number; kind?: string }[]
  usedBy: string[]
}
export type Report = {
  name: string
  path: string
  partial: boolean
  dirs: number
  languages: Record<string, number>
  files: Source[]
  steps: { stage: string; path: string; why: string; prompt: string }[]
}
export type Mode = 'tree' | 'links' | 'symbols'
export type Focus = { mode: Mode; file: string; dir: string; bucket?: string }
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
  return { report, byPath, entry, rank, route }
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
export type Arm = { path: string; line: number; at: string; label: string; hint?: string }
export function arms(f: Source, mode: Mode, index: Index): [Arm[], Arm[]] {
  if (mode === 'symbols') {
    const points = f.symbols.map((s) => ({
      path: f.path,
      at: f.path,
      line: s.line,
      label: s.name,
      hint: s.kind,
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
