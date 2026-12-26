import { clearReads, expireLists, invalidateSession, lists } from './cache'
export type ModelInfo = { levels?: string[]; thinking?: string; modelId?: string; locked?: boolean }
export type Model = ModelInfo & {
  id: string
  name: string
  provider: string
  available: boolean
  window?: number
}
export type Asset = {
  line?: string
  picked?: File
  source?: string
  name: string
  path: string
  size?: number
  mime?: string
  seq?: number
}
export type Usage = {
  input?: number
  output?: number
  read?: number
  write?: number
  total?: number
  missing?: boolean
}
export type ToolCall = {
  skill?: string
  mcp?: string
  source?: string
  files?: Asset[]
  id: string
  name: string
  phase: string
  args: string
  output: string
  append?: boolean
}
export type Agent = ModelInfo & {
  id: string
  name: string
  model: string
  theme?: string
  emoji?: string
  runtime?: string
  codexBlocked?: string[]
}
export type Session = ModelInfo & {
  permission?: string | null
  permissionPending?: boolean
  archived?: boolean
  group?: string
  parent?: string
  parentGeneration?: string
  generation?: string
  category?: string
  main?: boolean
  background?: boolean
  runtime?: number
  started?: number
  id: string
  agent: string
  title: string
  updated: number
  status: string
  model: string
  billing?: Usage
  tokens?: number
  budget?: number
  readOnly?: boolean
  unread?: boolean
}
export type Job = {
  id: string
  agent: string
  name: string
  enabled: boolean
  status: string
  running?: number
  last?: number
  next?: number
  rev?: string
  schedule: string
  error: string
  duration: number
}
export type Summary = {
  orders?: import('./orders').Order[]
  online: boolean
  write: boolean
  schedule: boolean
  error: string
  errors?: string[]
  defaultId: string
  version: string
  ms: number
  sessions: Session[]
  total: number
  next: number | null
  agents: Agent[]
  jobs: Job[]
  jobTotal: number
}
export type Run = { time: number; duration: number; text: string; status: string }
export type Entry = { time: number; action: string; result: string; target: string; requestId: string }
export type Msg = {
  usage?: Usage | null
  run?: string
  recorded?: number
  interrupted?: boolean
  pickedUntil?: number
  source?: string
  rewind?: string
  files?: Asset[]
  seq?: number
  tool?: ToolCall
  time: number
  role: string
  text: string
}
export type Live = {
  note?: string
  tool?: ToolCall
  tools?: ToolCall[]
  id: string
  run: string
  text: string
  state: string
  error?: string
  received?: number
}
export const initial: Summary = {
  online: false,
  write: false,
  schedule: false,
  error: '正在连接',
  defaultId: '',
  ms: 0,
  version: '',
  sessions: [],
  total: 0,
  next: null,
  agents: [],
  jobs: [],
  jobTotal: 0,
}
export const requestId = () => crypto.randomUUID()
let ticket = ''
try {
  ticket = sessionStorage.getItem('deck.access') || ''
} catch {}
const headers = () => ({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + ticket })
export const responseTiming = new WeakMap<object, { total: number; server: number }>()
async function post(action: string, params: object, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(
    action === 'academy'
      ? 55000
      : action === 'compact' || (action === 'send' && 'attachments' in params)
        ? 125000
        : 24000,
  )
  const res = await fetch('/api/' + action, {
    method: 'POST',
    headers: headers(),
    credentials: 'omit',
    redirect: 'error',
    body: JSON.stringify(params),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (res.status === 401) {
    clearReads()
    throw new Error('入口已过期，请重新运行启动器')
  }
  if (res.status === 413) throw Error('附件超过发送上限，请减小文件或分开发送')
  return res
}
export async function api<T = any>(action: string, params: object = {}, signal?: AbortSignal): Promise<T> {
  const start = performance.now()
  const res = await post(action, params, signal)
  const result = await res.json()
  if (result && typeof result === 'object')
    responseTiming.set(result, {
      total: Math.round(performance.now() - start),
      server: Number(res.headers.get('X-Deck-Ms')) || 0,
    })
  if (!res.ok) throw new Error(result.error || '请求被拒绝，请刷新页面')
  if (
    ['send', 'relay', 'abort', 'compact', 'permission', 'group', 'rename', 'archive', 'delete'].includes(
      action,
    ) &&
    'id' in params &&
    typeof params.id === 'string'
  )
    invalidateSession(params.id, result?.agent)
  if ((action === 'rewind' || action === 'restore') && 'id' in params && typeof params.id === 'string')
    pathChanged(params.id, result.agent)
  if (action === 'create') expireLists(result?.agent, result?.id)
  return result
}
export async function readContext<T>(
  ref: { id: string; generation?: string },
  parts: string[],
  signal: AbortSignal,
  receive: (part: string, data: T | undefined) => void,
) {
  const res = await post('sessioncontext', { ...ref, parts, stream: true }, signal)
  if (!res.ok || !res.body) throw Error('会话详情不可用')
  if (!res.headers.get('Content-Type')?.includes('application/x-ndjson')) {
    // A Deck service started before the upgrade returns the complete card.
    const all = await res.json()
    for (const part of parts) receive(part, all.unavailable ? undefined : all)
    return
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  const remaining = new Set(parts)
  while (true) {
    const chunk = await reader.read()
    if (chunk.done) throw Error('会话详情读取中断')
    const lines = (buffer + chunk.value).split('\n')
    buffer = lines.pop() || ''
    for (const line of lines) {
      const packet = JSON.parse(line)
      if (packet.done && !remaining.size) return
      if (!remaining.delete(packet.part)) throw Error('会话已切换或不可用')
      receive(packet.part, packet.data)
    }
  }
}

function pathChanged(id: string, agent?: string) {
  invalidateSession(id, agent)
  window.dispatchEvent(new CustomEvent('deck-transcript', { detail: id }))
}
const code = location.hash.slice(1)
if (code) history.replaceState(null, '', '/')
export const ready = code
  ? api('auth', { code }).then((auth) => {
      ticket = auth.ticket
      try {
        sessionStorage.setItem('deck.access', ticket)
      } catch {}
    })
  : Promise.resolve()

// A same-origin bearer header keeps the Deck session scoped to this tab and port.
export async function events(signal: AbortSignal, refresh: () => void, chat: (evt: Live) => void) {
  await ready
  let first = true
  while (!signal.aborted) {
    try {
      const response = await fetch('/api/events', {
        headers: headers(),
        credentials: 'omit',
        redirect: 'error',
        signal,
      })
      if (response.status === 401) {
        clearReads()
        refresh()
        return
      }
      if (!response.ok || !response.body) throw Error('事件流不可用')
      if (!first) {
        window.dispatchEvent(new Event('deck-questions'))
        refresh()
      }
      first = false
      let buf = ''
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      while (!signal.aborted) {
        const { done, value } = await reader.read()
        if (done) break
        buf += value
        const parts = buf.split('\n\n')
        buf = parts.pop() || ''
        for (const piece of parts) {
          if (piece.startsWith('event: change')) {
            const change = JSON.parse(piece.split('\ndata: ')[1])
            if (change.questions || change.reconnected) {
              window.dispatchEvent(new CustomEvent('deck-questions', { detail: change.id }))
              if (change.questions) continue
            }
            if (change.progress && change.id) {
              lists.drop('sessioncontext:' + change.id + ':plan:')
              window.dispatchEvent(new Event('deck-progress-' + change.id))
              continue
            }
            if (change.approvals) {
              window.dispatchEvent(new Event('deck-approvals'))
              continue
            }
            if (change.reconnected) clearReads()
            else if (change.pathChanged && change.id) pathChanged(change.id, change.agent)
            else if (!change.jobs && !change.skills) expireLists(change.agent, change.id)
            if (change.skills) {
              lists.drop('commands:')
              lists.drop('skills:')
              lists.drop('skillfile:')
              lists.drop('arsenal:')
            }
            refresh()
          }
          if (piece.startsWith('event: chat')) chat(JSON.parse(piece.split('\ndata: ')[1]))
        }
      }
    } catch {
      if (signal.aborted) return
    }
    await new Promise((resolve) => setTimeout(resolve, 2400))
  }
}
const dayClock = new Intl.DateTimeFormat('zh-CN', {
  hour12: false,
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
const clock = new Intl.DateTimeFormat('zh-CN', {
  hour12: false,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
export function time(t?: number, day = false) {
  return t && Math.abs(t) <= 8640000000000000 ? (day ? dayClock : clock).format(t) : '—'
}
export const fmt = (n?: number) =>
  n == null
    ? '—'
    : n >= 1000000
      ? (n / 1000000).toFixed(2) + 'M'
      : n >= 1000
        ? (n / 1000).toFixed(1) + 'K'
        : n + ''
export const status = (s?: string) =>
  ({
    running: '运行中',
    error: '失败',
    done: '已完成',
    ok: '已完成',
    failed: '失败',
    aborted: '已中止',
    skipped: '已跳过',
    idle: '空闲',
    cancelled: '已取消',
    timeout: '超时',
    pending: '等待中',
  })[s || ''] ||
  s ||
  '待命'
export const failed = (s: string) => ['error', 'failed', 'timeout'].includes(s)
export const matches = (query: string, ...fields: (string | undefined)[]) =>
  fields.join(' ').toLowerCase().includes(query.trim().toLowerCase())
export function sound(freq = 520) {
  try {
    const audio = new AudioContext(),
      osc = audio.createOscillator(),
      gain = audio.createGain()
    gain.gain.setValueAtTime(0.043, audio.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.135)
    osc.frequency.value = freq
    osc.frequency.exponentialRampToValueAtTime(freq * 1.56, audio.currentTime + 0.08)
    osc.connect(gain)
    gain.connect(audio.destination)
    osc.start()
    osc.stop(audio.currentTime + 0.14)
    osc.onended = () => audio.close()
  } catch {}
}
