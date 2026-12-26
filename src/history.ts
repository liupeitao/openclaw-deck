import { useEffect, useMemo, useRef, useState } from 'react'
import { api, type Live, type Session, type Msg } from './api'
import { historyReads } from './cache'

type Edge = { cursor: string } | { offset: number }
type History = { messages: Msg[]; older?: Edge; sent?: Msg[] }
const historyKey = (s: Session | undefined, brief: boolean) =>
  s?.id + ':' + JSON.stringify([s?.agent, s?.generation, !!s?.readOnly, brief])

// Brand-new child and field conversations have no earlier history to read.
export function primeHistory(s: Session, text?: string) {
  const sent = text ? [{ role: 'user', text, time: Date.now() }] : undefined
  historyReads.put<History>(historyKey(s, false), { messages: [], sent }, text ? 'accepted' : 'created')
}

// Accepted turns can precede chat.history. Consume only new user echoes, in order.
// Comparing to the prior tail keeps repeated identical prompts distinct.
function reconcile(previous: History | undefined, next: History): History {
  if (!previous?.sent?.length && !previous?.messages.some((m) => m.pickedUntil)) return next
  const known = new Map(previous.messages.filter((m) => m.role === 'user').map((m) => [rowId(m), m]))
  const pending = previous.sent?.slice() || []
  const now = Date.now()
  for (const row of next.messages) {
    if (row.role !== 'user') continue
    let echo = known.get(rowId(row))
    if (echo) {
      // Only carry a temporary copy forward for exactly the same saved message.
      if (!echo.pickedUntil || echo.source !== row.source || echo.time !== row.time || echo.text !== row.text)
        continue
    } else {
      const index = pending.findIndex((m) => m.text === row.text.trim())
      if (index < 0) continue
      echo = pending[index]
      pending.splice(0, index + 1)
    }
    // Text may arrive one poll before the media index. Persisted files always win.
    const until = echo.pickedUntil ?? echo.time + 120000
    if (!row.files?.length && until > now && echo.files?.some((f) => f.picked)) {
      row.files = echo.files
      row.pickedUntil = until
    }
  }
  // An unrecognized/rewritten message must not linger indefinitely.
  const sent = pending.filter((m) => now - m.time < 120000)
  if (sent.length && !next.messages.length) return { ...previous, sent }
  return sent.length ? { ...next, sent } : next
}
function rowId(m: Msg) {
  return m.seq != null ? 's' + m.seq : m.time + ':' + m.text
}
// The tail can slide while reading older pages. Match a common boundary, never global text.
function joinPages(left: Msg[], right: Msg[], fallback = left.length) {
  const first = right[0]
  if (!first) return left
  const back = left
    .slice()
    .reverse()
    .findIndex(
      (m) =>
        m.role === first.role &&
        (m.tool?.id
          ? m.tool.id === first.tool?.id
          : (m.seq != null ? m.seq === first.seq : m.time != null && m.time === first.time) &&
            m.text === first.text),
    )
  const i = back < 0 ? -1 : left.length - 1 - back
  if (i >= 0 && first.tool && left[i].tool) {
    right = [
      { ...first, tool: { ...first.tool, args: first.tool.args || left[i].tool!.args } },
      ...right.slice(1),
    ]
  }
  return [...left.slice(0, i < 0 ? fallback : i), ...right]
}
type View = {
  key: string
  older?: Edge
  sent?: Msg[]
  tailSize?: number
  messages?: Msg[]
  error?: string
  syncing?: boolean
  settled?: string
}
const empty: Msg[] = []
const hot = 5000
export function useHistory(
  s?: Session,
  live?: Live,
  brief = false,
  locate?: { time: number; text: string },
  submitting = false,
) {
  const busy = live ? live.state === 'sending' || live.state === 'delta' : s?.status === 'running'
  const id = s?.id
  const key = historyKey(s, brief)
  const terminal = live?.state === 'final' ? live.run : undefined
  const finalText = terminal ? live?.text?.trim().slice(0, 60000) : undefined
  // A final event can arrive before the gateway has committed its message.
  function settled(rows: Msg[]) {
    const last = rows.at(-1)
    return last?.role === 'assistant' && (!finalText || last.text.trim() === finalText) ? terminal : undefined
  }
  // Changes to the session or run always take precedence over the hot interval.
  const stamp = live?.run
    ? JSON.stringify([live.run, busy ? 'running' : live.state])
    : JSON.stringify([s?.updated, s?.status])
  const [view, set] = useState<View>({ key: '' })
  const [revision, reload] = useState(0)
  const cached = id ? historyReads.peek<History>(key) : undefined
  const current = view.key === key ? view : undefined
  const recorded = current?.messages || cached?.value.messages
  const sent = current?.messages ? current.sent : cached?.value.sent
  const messages = useMemo(() => (sent?.length ? [...(recorded || []), ...sent] : recorded), [recorded, sent])
  const older = current?.messages ? current.older : cached?.value.older
  const [paging, page] = useState(false)
  const [pageError, failPage] = useState('')
  const pending = useRef(false)
  async function loadOlder(beforePrepend?: () => void) {
    if (!older || pending.current || !id) return
    pending.current = true
    page(true)
    failPage('')
    const active = generation.current
    try {
      const data = await api<History>('history', { id, generation: s?.generation, ...older })
      if (active !== generation.current) return
      beforePrepend?.()
      set((prev) =>
        prev.key === key
          ? {
              ...prev,
              tailSize: prev.tailSize ?? prev.messages?.length ?? 0,
              older: data.older,
              messages: joinPages(data.messages, prev.messages || []),
            }
          : prev,
      )
    } catch (e) {
      if (active !== generation.current) return
      const msg = (e as Error).message
      if (/会话已切换|无权|拒绝|forbidden|unauthorized/i.test(msg)) {
        historyReads.drop(key)
        set({ key, error: msg })
      } else failPage('无法读取更早记录 · ' + msg)
    } finally {
      pending.current = false
      page(false)
    }
  }
  const [error, warn] = useState('')
  const fresh = !!cached && cached.stamp === stamp && Date.now() - cached.time < hot
  const generation = useRef(0)
  const forced = useRef(false)
  function refresh() {
    failPage('')
    warn('')
    generation.current++
    forced.current = true
    historyReads.stale(key)
    reload((n) => n + 1)
  }
  useEffect(() => {
    // A branch change keeps the same session id. Discard older pages too:
    // joining a new tail onto the old timeline can resurrect removed turns.
    const reset = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id) return
      set({ key })
      refresh()
    }
    window.addEventListener('deck-transcript', reset)
    return () => window.removeEventListener('deck-transcript', reset)
  }, [key])
  function append(target: Session, message: Msg) {
    // The first send started before React knew the new session's id.
    const dest = historyKey(target, brief)
    const base = dest === key ? recorded || [] : []
    const pending = [...(dest === key ? sent || [] : []), message]
    const tail = current?.tailSize == null ? base : base.slice(-current.tailSize)
    historyReads.put<History>(dest, { messages: tail, older, sent: pending }, 'accepted')
    set({ ...current, key: dest, messages: base, older, sent: pending, syncing: false, error: undefined })
  }
  useEffect(() => {
    if (!id || submitting) return
    const update = (r: History, completed?: string) =>
      set((prev) =>
        prev.key === key && prev.tailSize != null
          ? {
              ...prev,
              error: undefined,
              syncing: false,
              settled: completed,
              sent: r.sent,
              messages: joinPages(
                prev.messages || [],
                r.messages,
                Math.max(0, (prev.messages?.length || 0) - prev.tailSize),
              ),
              tailSize: r.messages.length || prev.tailSize,
            }
          : { key, ...r, settled: completed },
      )
    const gen = ++generation.current
    let previous: History | undefined = recorded && { messages: recorded, sent, older }
    let timer = 0,
      active = false,
      retried = false
    const valid = () => gen === generation.current
    const schedule = (ms: number) => {
      clearTimeout(timer)
      timer = window.setTimeout(read, ms)
    }
    function read() {
      if (!valid() || active || document.hidden) return
      active = true
      let next = brief ? 18000 : busy ? 4500 : 30000
      clearTimeout(timer)
      set((prev) => ({
        ...(prev.key === key ? prev : { key, ...historyReads.peek<History>(key)?.value }),
        syncing: true,
      }))
      historyReads
        .read(
          key,
          async () =>
            reconcile(previous, await api<History>('history', { id, brief, generation: s?.generation })),
          0,
          stamp,
        )
        .then((r) => {
          if (!valid()) return
          previous = r
          const completed = r.sent?.length ? undefined : settled(r.messages)
          if (terminal && !completed && !retried) {
            retried = true
            next = 900
          }
          update(r, completed)
        })
        .catch((e) => {
          if (!valid()) return
          const denied = /入口已过期|找不到会话|会话已切换|无权|拒绝|forbidden|unauthorized/i.test(e.message)
          if (denied) historyReads.drop(key)
          set((prev) => ({
            ...(!denied && prev.key === key ? prev : {}),
            key,
            syncing: false,
            error: e.message,
          }))
        })
        .finally(() => {
          active = false
          if (valid()) schedule(next)
        })
    }
    const missingTurn =
      locate && !messages?.some((m) => m.role === 'user' && m.time === locate.time && m.text === locate.text)
    const manual = forced.current
    forced.current = false
    if (!manual && !missingTurn && busy && sent?.length && (!cached || cached.stamp === 'accepted')) {
      // Live events already provide the reply. Keep the normal watchdog for a lost stream.
      schedule(Math.max(0, 4500 - Math.max(0, Date.now() - sent[sent.length - 1].time)))
    } else if (
      !manual &&
      !live &&
      !busy &&
      !missingTurn &&
      cached?.stamp === 'created' &&
      Date.now() - cached.time < hot
    ) {
      update(cached.value)
      schedule(hot - (Date.now() - cached.time))
    } else if (fresh && !busy && !missingTurn && !cached.value.sent?.length) {
      historyReads.reuse<History>(key, hot, stamp)
      update(cached.value, settled(cached.value.messages))
      schedule(hot - (Date.now() - cached.time))
    } else read()
    function visibility() {
      if (document.hidden) clearTimeout(timer)
      else read()
    }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      generation.current++
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [key, stamp, revision, locate?.time, locate?.text, finalText, submitting])
  const historyError = current?.error
  return {
    older,
    paging,
    loadOlder,
    messages: messages || empty,
    loading: !!id && !submitting && !messages && !historyError,
    syncing: !!messages && (!current || !!current.syncing),
    pageError,
    error:
      error ||
      pageError ||
      (historyError && messages ? '更新失败，显示上次记录 · ' + historyError : historyError) ||
      '',
    settled: current?.settled,
    refresh,
    append,
    warn,
    busy,
  }
}
