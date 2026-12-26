import { useEffect, useState } from 'react'
import { api } from './api'
import { lists, agentPrefix } from './cache'
import { pageKey, type SessionPage } from './sessionSearch'

type GroupPage = { groups: string[]; next: number | null }

// Share the normal first-page request with the session list. A filtered page
// must never become the source of the entire group catalog.
export function useAgentGroups(agent: string | undefined, revision = 0) {
  const [catalog, set] = useState<{ agent: string; names: string[] }>()
  useEffect(() => {
    if (!agent) {
      set(undefined)
      return
    }
    const owner = agent
    let disposed = false
    async function read() {
      const params = { agent: owner, filter: '', search: '', offset: 0 }
      const first = await lists.read(pageKey(params), () => api<SessionPage>('agentpage', params), 10000)
      if (disposed) return
      const names = new Set<string>()
      for (const row of first.sessions) {
        if (row.agent === owner && row.group && !row.archived) names.add(row.group)
      }
      set({ agent: owner, names: [...names] })
      let offset = first.next
      while (offset != null && offset > 0) {
        const request = { agent: owner, offset }
        const key = agentPrefix(owner) + 'groups:' + offset
        const page: GroupPage = await lists.read(key, () => api<GroupPage>('agentgroups', request), 10000)
        if (disposed) return
        for (const name of page.groups) names.add(name)
        set({ agent: owner, names: [...names] })
        if (page.next == null || page.next <= offset) break
        offset = page.next
      }
    }
    void read().catch(() => {
      // Keep any agent-scoped pages already collected if a later page is unavailable.
      if (!disposed) set((prior) => (prior?.agent === owner ? prior : undefined))
    })
    return () => {
      disposed = true
    }
  }, [agent, revision])
  return catalog?.agent === agent ? catalog?.names || [] : []
}
