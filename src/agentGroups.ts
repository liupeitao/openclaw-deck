import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import { lists, agentPrefix } from './cache'
import { pageKey, type SessionPage } from './sessionSearch'

type GroupPage = { groups: string[]; next: number | null; incomplete?: boolean }
type Catalog = { agent: string; names: string[]; loading: boolean; failed: boolean }

// Share the unfiltered first page with the list. Archive and normal catalogs
// have independent caches, including when a group name occurs in both.
export function useAgentGroups(agent: string | undefined, revision = 0, archived = false) {
  const [catalog, set] = useState<Catalog>()
  const last = useRef(revision)
  useEffect(() => {
    const ttl = last.current === revision ? 10000 : 0
    last.current = revision
    if (!agent) {
      set(undefined)
      return
    }
    const owner = agent
    let disposed = false
    const names = new Set<string>()
    const filter = archived ? 'archived' : ''
    async function fullPage(offset: number): Promise<GroupPage> {
      const params = { agent: owner, filter, search: '', offset }
      const page = await lists.read(pageKey(params), () => api<SessionPage>('agentpage', params), ttl)
      const groups = page.sessions.flatMap((row) =>
        row.agent === owner && !!row.archived === archived && row.group ? [row.group] : [],
      )
      return { groups, next: page.next, incomplete: page.incomplete }
    }
    async function tail(offset: number) {
      const key = agentPrefix(owner) + 'groups:' + filter + ':' + offset
      try {
        return await lists.read(
          key,
          () => api<GroupPage>('agentgroups', { agent: owner, offset, archived }),
          ttl,
        )
      } catch (error) {
        if (!disposed && error instanceof Error && error.message.includes('不支持的操作'))
          return fullPage(offset)
        throw error
      }
    }
    async function read() {
      set({ agent: owner, names: [], loading: true, failed: false })
      let offset = 0
      for (;;) {
        const page = await (offset === 0 ? fullPage(offset) : tail(offset))
        if (disposed) return
        for (const name of page.groups) names.add(name)
        const failed =
          !!page.incomplete ||
          (page.next != null &&
            (!Number.isSafeInteger(page.next) || page.next <= offset || page.next >= 100000))
        set({ agent: owner, names: [...names], loading: !failed && page.next != null, failed })
        if (failed || page.next == null) return
        offset = page.next
      }
    }
    void read().catch(() => {
      if (!disposed) set({ agent: owner, names: [...names], loading: false, failed: true })
    })
    return () => {
      disposed = true
    }
  }, [agent, revision, archived])
  return catalog && catalog.agent === agent ? catalog : { names: [], loading: !!agent, failed: false }
}
