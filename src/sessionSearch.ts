import type { Session } from './api'
import { agentPrefix, type ReadCache } from './cache.ts'

export type SessionPage = { sessions: Session[]; total: number; next: number | null }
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
    .filter((s) => s.title.toLowerCase().includes(needle))
    .sort((a, b) => b.updated - a.updated)
    .slice(0, 100)
}
