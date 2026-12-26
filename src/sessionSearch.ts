import type { Session } from './api'
import { agentPrefix, type ReadCache } from './cache.ts'

export type SessionPage = { sessions: Session[]; total: number; next: number | null; incomplete?: boolean }
type Scope = { agent: string; filter: string }
export type PageRequest = Scope & { search: string; offset: number }

// Only pages from the exact agent and filter are interchangeable for local title matches.
export function pageScope({ agent, filter }: Scope) {
  return agentPrefix(agent) + JSON.stringify(filter) + ':'
}

export function pageKey(request: PageRequest) {
  return pageScope(request) + JSON.stringify([request.search, request.offset])
}

export function localTitles(cache: ReadCache, scope: Scope, query: string, visible: Session[] = []) {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const byId = new Map<string, Session>()
  function collect(rows: Session[]) {
    for (const row of rows) {
      if (row.agent !== scope.agent) continue
      const previous = byId.get(row.id)
      if (!previous || row.updated > previous.updated) byId.set(row.id, row)
    }
  }
  // An open page can outlive its cache entry. Prefer the visible version on a tie.
  collect(visible)
  for (const page of cache.values<SessionPage>(pageScope(scope))) collect(page.sessions)
  return [...byId.values()]
    .filter((s) =>
      [
        s.title,
        s.category,
        s.main ? '主会话 main' : '',
        s.parent ? '子会话' : '',
        s.model,
        s.group,
        s.id.slice(0, 6),
      ].some((value) => value?.toLowerCase().includes(needle)),
    )
    .sort((a, b) => b.updated - a.updated)
    .slice(0, 100)
}

// A sidebar parent is a presentation link. Only nest within the same scoped result,
// and fall back to a root for missing, reset or cyclic parents.
export function sessionForest(rows: Session[]) {
  const byId = new Map(rows.map((s) => [s.id, s]))
  const children = new Map<string, Session[]>()
  const roots: Session[] = []
  for (const s of rows) {
    const p = s.parent && byId.get(s.parent)
    if (
      !p ||
      s.id === p.id ||
      s.agent !== p.agent ||
      (s.parentGeneration && s.parentGeneration !== p.generation)
    ) {
      roots.push(s)
      continue
    }
    const group = children.get(p.id) || []
    group.push(s)
    children.set(p.id, group)
  }
  const visited = new Set<string>()
  const groups = new Map<string, { s: Session; depth: number }[]>()
  function visit(s: Session, group: string, depth: number) {
    if (visited.has(s.id)) return
    visited.add(s.id)
    const list = groups.get(group) || []
    list.push({ s, depth })
    groups.set(group, list)
    if (depth < 100) for (const child of children.get(s.id) || []) visit(child, group, depth + 1)
  }
  for (const s of [...roots, ...rows]) visit(s, s.group || '', 0)
  return [...groups]
}
