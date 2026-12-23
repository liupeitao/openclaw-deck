import type { Report } from './courseGraph.ts'

export function questions(data: Report) {
  const linked = data.files.filter((f) => f.imports.length)
  const byName = new Map(linked.map((f) => [f.path, f]))
  const first = data.steps.map((s) => byName.get(s.path)).filter((x) => !!x)
  const pool = Array.from(new Set([...first, ...linked]))
  return pool
    .flatMap((f, i) => {
      const edge = f.imports.find(
        (h) => h.line > 0 && f.imports.filter((k) => k.line === h.line).length === 1,
      )
      if (!edge) return []
      const choices = data.files
        .filter(
          (other) => other !== f && other.path !== edge.path && !f.imports.some((h) => h.path === other.path),
        )
        .slice(0, 2)
        .map((o) => o.path)
      if (!choices.length) return []
      choices.splice((edge.line + i) % (choices.length + 1), 0, edge.path)
      return [
        {
          from: f.path,
          line: edge.line,
          to: edge.path,
          choices,
          id: JSON.stringify([f.path, edge.line, edge.path]),
        },
      ]
    })
    .slice(0, 20)
}

export function evidence(data: Report, report: unknown) {
  const list = (report as { result?: unknown })?.result
  if (!Array.isArray(list)) throw Error('请选择含 result 数组的 V8 覆盖率 JSON')
  const known = new Set(data.files.map((f) => f.path))
  const hits = new Set<string>()
  for (const item of list) {
    if (typeof item?.url !== 'string' || !item.url.startsWith('file:///') || !Array.isArray(item.functions))
      continue
    let path
    try {
      path = decodeURIComponent(new URL(item.url).pathname)
    } catch {
      continue
    }
    if (!path.startsWith(data.path + '/')) continue
    const name = path.slice(data.path.length + 1)
    if (
      known.has(name) &&
      item.functions.some((fn: { ranges?: { count?: unknown }[] }) => {
        const count = fn?.ranges?.[0]?.count
        return typeof count === 'number' && Number.isFinite(count) && count > 0
      })
    )
      hits.add(name)
  }
  return hits
}

export function affected(data: Report, changed: string[]) {
  const byName = new Map(data.files.map((f) => [f.path, f]))
  const queue = Array.from(new Set(changed))
    .filter((path) => byName.has(path))
    .map((path) => ({ path, depth: 0, via: '' }))
  const seen = new Set(queue.map((k) => k.path))
  for (const item of queue) {
    if (item.depth >= 2) continue
    for (const name of byName.get(item.path)?.usedBy || []) {
      if (!byName.has(name) || seen.has(name)) continue
      queue.push({ path: name, depth: item.depth + 1, via: item.path })
      seen.add(name)
    }
  }
  return queue
}
