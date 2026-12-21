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
  private enabled = true
  constructor(max: number, budget: number, lifetime: number) {
    this.max = max
    this.budget = budget
    this.lifetime = lifetime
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
  read<T>(
    key: string,
    load: () => Promise<T>,
    fresh = 0,
    stamp = '',
    keep?: (value: T) => boolean,
  ): Promise<T> {
    if (!this.enabled) return load()
    const cached = this.get<T>(key, fresh, stamp)
    if (cached !== undefined) return Promise.resolve(cached)
    const job = this.pending.get(key)
    if (job && job.stamp === stamp) return job.promise as Promise<T>
    const promise = load()
      .then((value) => {
        if (this.pending.get(key)?.promise === promise) {
          this.remove(key)
          if (value !== undefined && (!keep || keep(value))) {
            const size = (key.length + stamp.length + JSON.stringify(value).length) * 2
            if (size <= this.budget) {
              this.sweep()
              this.entries.set(key, { value, stamp, time: Date.now(), size })
              this.size += size
              while (this.entries.size > this.max || this.size > this.budget)
                this.remove(this.entries.keys().next().value!)
            }
          }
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
export const historyReads = new ReadCache(20, 12 * 1024 * 1024, 300000)
export const lists = new ReadCache(64, 6 * 1024 * 1024, 180000)
export function clearReads() {
  historyReads.drop()
  lists.drop()
}
export function cacheEnabled(enabled: boolean) {
  historyReads.enable(enabled)
  lists.enable(enabled)
}
export function invalidateSession(id: string) {
  historyReads.drop(id + ':')
  lists.expire('agentpage:')
  lists.expire('arsenal:')
}
