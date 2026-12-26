// Tab-local, bounded by both entry count and estimated UTF-16 payload size.
// A detached request may finish for its caller, but cannot overwrite its successor.
type Entry<T> = { value: T; stamp: string; time: number; size: number }
type Pending = { stamp: string; promise: Promise<unknown> }
export class ReadCache {
  private entries = new Map<string, Entry<unknown>>()
  private pending = new Map<string, Pending>()
  private size = 0
  private max: number
  private budget: number
  private lifetime: number
  private extraBytes?: (v: unknown) => number
  private enabled = true
  readonly stats = { hits: 0, reads: 0 }
  constructor(max: number, budget: number, lifetime: number, extraBytes?: (v: unknown) => number) {
    this.max = max
    this.budget = budget
    this.lifetime = lifetime
    this.extraBytes = extraBytes
  }
  enable(active: boolean) {
    if (!active) this.drop()
    this.enabled = active
  }
  private remove(key: string) {
    const old = this.entries.get(key)
    if (old) {
      this.size -= old.size
      this.entries.delete(key)
    }
  }
  expire(prefix: string) {
    for (const key of this.entries.keys()) if (key.startsWith(prefix)) this.stale(key)
    for (const key of this.pending.keys()) if (key.startsWith(prefix)) this.pending.delete(key)
  }
  stale(key: string) {
    this.pending.delete(key)
    const hit = this.entries.get(key)
    if (hit) hit.stamp = 'invalidated'
  }
  drop(prefix = '') {
    if (!prefix) this.stats.hits = this.stats.reads = 0
    for (const k of this.entries.keys()) if (k.startsWith(prefix)) this.remove(k)
    for (const k of this.pending.keys()) if (k.startsWith(prefix)) this.pending.delete(k)
  }
  sweep() {
    for (const [k, v] of this.entries) if (Date.now() - v.time >= this.lifetime) this.remove(k)
  }
  // A read-only view of related pages. Searching must not extend cache lifetimes.
  values<T>(prefix: string): T[] {
    if (!this.enabled) return []
    this.sweep()
    return [...this.entries]
      .filter(([key]) => key.startsWith(prefix))
      .map(([, entry]) => entry)
      .sort((a, b) => b.time - a.time)
      .map((entry) => entry.value as T)
  }
  peek<T>(key: string) {
    const e = this.entries.get(key)
    if (!e) return
    if (Date.now() - e.time >= this.lifetime) {
      this.remove(key)
      return
    }
    return e as Entry<T>
  }
  get<T>(key: string, fresh: number, stamp = '') {
    const e = this.peek<T>(key)
    if (!e || e.stamp !== stamp || Date.now() - e.time >= fresh) return
    this.entries.delete(key)
    this.entries.set(key, e)
    return e.value
  }
  reuse<T>(key: string, fresh: number, stamp = '') {
    const value = this.get<T>(key, fresh, stamp)
    if (this.enabled) {
      this.stats.reads++
      if (value !== undefined) this.stats.hits++
    }
    return value
  }
  put<T>(key: string, value: T, stamp = '') {
    if (!this.enabled) return
    this.pending.delete(key)
    this.remove(key)
    const size =
      (key.length + stamp.length + JSON.stringify(value).length) * 2 + (this.extraBytes?.(value) || 0)
    if (size > this.budget) return
    this.sweep()
    this.entries.set(key, { value, stamp, time: Date.now(), size })
    this.size += size
    while (this.entries.size > this.max || this.size > this.budget)
      this.remove(this.entries.keys().next().value!)
  }
  read<T>(
    key: string,
    load: () => Promise<T>,
    fresh = 0,
    stamp = '',
    keep?: (value: T) => boolean,
  ): Promise<T> {
    if (!this.enabled) return load()
    const cached = this.reuse<T>(key, fresh, stamp)
    if (cached !== undefined) return Promise.resolve(cached)
    const job = this.pending.get(key)
    if (job && job.stamp === stamp) return job.promise as Promise<T>
    const promise = load()
      .then((value) => {
        if (this.pending.get(key)?.promise === promise) {
          if (value !== undefined && (!keep || keep(value))) this.put(key, value, stamp)
          else this.remove(key)
        }
        return value
      })
      .finally(() => {
        if (this.pending.get(key)?.promise === promise) this.pending.delete(key)
      })
    this.pending.set(key, { stamp, promise })
    return promise
  }
}
// A File serializes to {}, but still holds the selected bytes until history catches up.
export const historyReads = new ReadCache(20, 12 * 1024 * 1024, 300000, (v) => {
  let bytes = 0
  const data = v as { sent?: import('./api').Msg[]; messages?: import('./api').Msg[] }
  for (const rows of [data?.sent, data?.messages])
    for (const row of rows || []) for (const f of row.files || []) bytes += f.picked?.size || 0
  return bytes
})
export const lists = new ReadCache(64, 6 * 1024 * 1024, 180000)
export function clearReads() {
  historyReads.drop()
  lists.drop()
}
export function cacheEnabled(enabled: boolean) {
  historyReads.enable(enabled)
  lists.enable(enabled)
}
export function agentPrefix(agent?: string) {
  return agent ? 'agentpage:' + JSON.stringify(agent) + ':' : 'agentpage:'
}
export function expireLists(agent?: string, id?: string) {
  lists.expire(agentPrefix(agent))
  if (id) lists.expire('arsenal:' + id + ':')
  else if (!agent) lists.expire('arsenal:')
}
export function invalidateSession(id: string, agent?: string) {
  historyReads.drop(id + ':')
  lists.drop('sessioncontext:' + id + ':')
  expireLists(agent, id)
}
