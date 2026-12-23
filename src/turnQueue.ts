import { useEffect, useRef, useState } from 'react'
import { api, type Live, type Session } from './api'

type Payload = { id: string; generation?: string; text: string; requestId: string; attachments?: unknown[] }
type Ticket = { payload: Payload; after?: string; blocked?: string; sending?: boolean }
// Window-local like the Control UI. Never write messages or base64 attachments to storage.
export function useTurnQueue(
  live: Record<string, Live>,
  sessions: Session[],
  writable: boolean,
  watch: (e: Live) => void,
  refresh: () => void,
  notify: (text: string) => void,
) {
  const [tickets, set] = useState<Ticket[]>([])
  const locks = useRef(new Set<string>())
  function add(payload: Payload) {
    if (!payload.generation) throw Error('请刷新会话后再排队')
    if (
      tickets.length >= 12 ||
      (tickets.filter((t) => t.payload.attachments?.length).length >= 3 && payload.attachments?.length)
    )
      throw Error('队列已满，请等待发送或移除待发消息')
    const event = live[payload.id]
    set((old) => [...old, { payload, after: event?.run }])
  }
  function remove(ticket: Ticket) {
    set((old) => old.filter((t) => t !== ticket || t.sending))
  }
  async function deliver(ticket: Ticket, steer = false) {
    const { payload } = ticket
    const id = payload.id
    if (locks.current.has(id) || !writable) return
    locks.current.add(id)
    const same = (t: Ticket) => t.payload === payload
    set((old) => old.map((t) => (same(t) ? { ...t, sending: true, blocked: undefined } : t)))
    try {
      const result = await api('send', {
        ...payload,
        ...(steer ? { queueMode: 'steer', busy: true, activeRun: live[id]?.run } : {}),
      })
      if (!result.followUp) watch({ id, state: 'sending', run: result.run, text: '' })
      set((old) =>
        old
          .filter((t) => !same(t))
          .map((t) => (t.payload.id === id && !result.followUp ? { ...t, after: result.run } : t)),
      )
      refresh()
    } catch (error) {
      set((old) =>
        old.map((t) => (same(t) ? { ...t, sending: false, blocked: (error as Error).message } : t)),
      )
      notify('队列已暂停，请核对历史后重试')
    } finally {
      locks.current.delete(id)
    }
  }
  useEffect(() => {
    if (!writable) return
    const seen = new Set<string>()
    for (const t of tickets) {
      const { id, generation } = t.payload
      if (seen.has(id)) continue
      seen.add(id)
      if (t.sending || t.blocked || locks.current.has(id)) continue
      const session = sessions.find((s) => s.id === id)
      const evt = live[id]
      const block =
        session && (session.generation !== generation || session.readOnly)
          ? '会话已切换或只读'
          : evt && ['aborted', 'error'].includes(evt.state)
            ? '上轮中止，请确认后发送'
            : ''
      if (block) set((old) => old.map((item) => (item === t ? { ...item, blocked: block } : item)))
      else if (evt?.state === 'final' && (!t.after || t.after === evt.run)) void deliver(t)
    }
  }, [tickets, live, sessions, writable])
  useEffect(() => {
    if (!tickets.length) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [tickets.length])
  return { tickets, add, remove, deliver }
}
export type TurnQueue = ReturnType<typeof useTurnQueue>
