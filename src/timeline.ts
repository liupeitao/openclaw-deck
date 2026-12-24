import type { Job, Session, Live } from './api'

export function stamp(t?: number) {
  return t && t > 0 && t <= 8640000000000000 ? t : 0
}

export function latest(s: Session, live?: Live) {
  const received = stamp(live?.received)
  return Math.max(stamp(s.updated), received >= (s.started || 0) ? received : 0)
}

export function runTime(job: Job) {
  // A pre-6.3 server may report a running job without its start time.
  // Never label the previous run's timestamp as the start of the active one.
  return job.status === 'running' ? stamp(job.running) : stamp(job.last)
}

export type Slot = { id: string; job: Job; at: number; state: string; plan: boolean }
export function schedule(jobs: Job[], now: number) {
  const history: Slot[] = []
  const planned: Slot[] = []
  for (const job of jobs) {
    const at = runTime(job)
    const next = job.enabled ? stamp(job.next) : 0
    const active = job.status === 'running'
    if (at || active || !next) {
      history.push({
        id: 'j:' + job.id,
        job,
        at,
        state: at || active ? job.status : job.enabled ? 'unscheduled' : 'paused',
        plan: false,
      })
    }
    if (next && (!active || next > now)) {
      planned.push({
        id: 'next:' + job.id,
        job,
        at: next,
        state: next > now ? 'planned' : 'stale',
        plan: true,
      })
    }
  }
  history.sort((a, b) => b.at - a.at)
  planned.sort((a, b) => Number(a.state === 'stale') - Number(b.state === 'stale') || a.at - b.at)
  return history.concat(planned)
}

const pad = (n: number) => String(n).padStart(2, '0')
export function dayLabel(t: number, now: number) {
  if (!t) return '时间未提供'
  const d = new Date(t),
    today = new Date(now)
  const day = (dt: Date) => Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate())
  const delta = (day(d) - day(today)) / 86400000
  const label =
    delta === 0 ? '今天' : delta === -1 ? '昨天' : delta === 1 ? '明天' : '周' + '日一二三四五六'[d.getDay()]
  return (
    label +
    '  ' +
    (today.getFullYear() === d.getFullYear() ? '' : d.getFullYear() + '/') +
    pad(d.getMonth() + 1) +
    '/' +
    pad(d.getDate())
  )
}

// Only translate unambiguous schedules. The gateway supplies the actual next run.
export function planLabel(raw: string) {
  const interval = /^每 (\d+)\.0 分钟$/.exec(raw)
  if (interval && Number(interval[1]) > 0) {
    const n = Number(interval[1])
    if (n === 60) return '每小时'
    return n % 60 === 0 ? '每 ' + n / 60 + ' 小时' : '每 ' + n + ' 分钟'
  }
  const clock = /^([0-5]?\d) ([01]?\d|2[0-3]) \* \* (\*|[0-7]|1-5)( · .+)?$/.exec(raw)
  if (!clock) return raw
  const [, minute, hour, days, zone = ''] = clock
  const when =
    days === '*' ? '每天' : days === '1-5' ? '周一至周五' : '每周' + '日一二三四五六日'[Number(days)]
  return when + ' ' + pad(Number(hour)) + ':' + pad(Number(minute)) + zone
}

export function relative(at: number, now: number) {
  if (!at) return ''
  const ms = Math.abs(at - now)
  const suffix = at > now ? '后' : '前'
  if (ms < 60000) return at > now ? '即将开始' : '刚刚'
  if (ms < 3600000) return (at > now ? Math.ceil(ms / 60000) : Math.floor(ms / 60000)) + ' 分钟' + suffix
  if (ms < 86400000) return Math.floor(ms / 3600000) + ' 小时' + suffix
  return Math.floor(ms / 86400000) + ' 天' + suffix
}
