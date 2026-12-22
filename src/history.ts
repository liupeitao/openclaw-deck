import { useEffect, useRef, useState } from 'react'
import { api, type Live, type Session, type Msg } from './api'
import { historyReads } from './cache'

type History = { messages: Msg[] }
type View = { key: string; messages?: Msg[]; error?: string; syncing?: boolean; settled?: string }
const empty: Msg[] = []
const hot = 5000
export function useHistory(s?: Session, live?: Live, brief = false, locate?: { time: number; text: string }) {
  const busy = live ? live.state === 'sending' || live.state === 'delta' : s?.status === 'running'
  const id = s?.id
  const key = id + ':' + JSON.stringify([s?.agent, s?.generation, !!s?.readOnly, brief])
  const terminal = live?.state === 'final' ? live.run : undefined
  const finalText = terminal ? live?.text?.trim().slice(0, 60000) : undefined
  // A final event can arrive before the gateway has committed its message.
  function settled(rows: Msg[]) {
    const last = rows.at(-1)
    return last?.role === 'assistant' && (!finalText || last.text.trim() === finalText) ? terminal : undefined
  }
  // Changes to the session or run always take precedence over the hot interval.
  const stamp = JSON.stringify([s?.updated, s?.status, live?.run, live?.state])
  const [view, set] = useState<View>({ key: '' })
  const [revision, reload] = useState(0)
  const cached = id ? historyReads.peek<History>(key) : undefined
  const current = view.key === key ? view : undefined
  const messages = current?.messages || cached?.value.messages
  const [error, warn] = useState('')
  const fresh = !!cached && cached.stamp === stamp && Date.now() - cached.time < hot
  const generation = useRef(0)
  function refresh() {
    warn('')
    generation.current++
    historyReads.stale(key)
    reload((n) => n + 1)
  }
  function append(message: Msg) {
    set({ key, messages: [...(messages || []), message] })
  }
  useEffect(() => {
    if (!id) return
    const gen = ++generation.current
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
        ...(prev.key === key ? prev : { key, messages: historyReads.peek<History>(key)?.value.messages }),
        syncing: true,
      }))
      historyReads
        .read(key, () => api<History>('history', { id, brief, generation: s?.generation }), 0, stamp)
        .then((r) => {
          if (!valid()) return
          const completed = settled(r.messages)
          if (terminal && !completed && !retried) {
            retried = true
            next = 900
          }
          set({ key, messages: r.messages, settled: completed })
        })
        .catch((e) => {
          if (!valid()) return
          const denied = /入口已过期|找不到会话|会话已切换|无权|拒绝|forbidden|unauthorized/i.test(e.message)
          if (denied) historyReads.drop(key)
          set((prev) => ({ key, messages: denied ? undefined : prev.messages, error: e.message }))
        })
        .finally(() => {
          active = false
          if (valid()) schedule(next)
        })
    }
    const missingTurn =
      locate && !messages?.some((m) => m.role === 'user' && m.time === locate.time && m.text === locate.text)
    if (fresh && !busy && !missingTurn) {
      historyReads.reuse<History>(key, hot, stamp)
      set({ key, messages: cached.value.messages, settled: settled(cached.value.messages) })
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
  }, [key, stamp, revision, locate?.time, locate?.text, finalText])
  const historyError = current?.error
  return {
    messages: messages || empty,
    loading: !!id && !messages && !historyError,
    syncing: !!messages && (!current || !!current.syncing),
    error:
      error || (historyError && messages ? '更新失败，显示上次记录 · ' + historyError : historyError) || '',
    settled: current?.settled,
    refresh,
    append,
    warn,
    busy,
  }
}
