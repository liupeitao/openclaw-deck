import { useEffect, useRef, useState } from 'react'
import { requestId, api, type Live, type Session } from './api'

type Payload = {
  agent?: string
  id: string
  generation?: string
  text: string
  requestId: string
  attachments?: unknown[]
}
export type Ticket = { payload: Payload; after?: string; blocked?: string; sending?: boolean }
const key = 'deck.queue.v1'
function restore(privateMode: boolean): Ticket[] {
  if (privateMode) return []
  try {
    const rows = JSON.parse(sessionStorage.getItem(key) || '[]')
    if (!Array.isArray(rows)) return []
    return rows
      .slice(0, 12)
      .flatMap(({ id, generation, text, requestId, agent }) =>
        [id, generation].every((x) => typeof x === 'string' && /^[a-f0-9]{32}$/.test(x)) &&
        typeof text === 'string' &&
        text.trim() &&
        text.length <= 32000 &&
        typeof requestId === 'string' &&
        /^[a-f0-9-]{36}$/.test(requestId)
          ? [
              {
                payload: {
                  id,
                  generation,
                  text,
                  requestId,
                  agent: typeof agent === 'string' ? agent : undefined,
                },
                blocked: '刷新后已暂停，请先核对会话',
              },
            ]
          : [],
      )
  } catch {
    return []
  }
}
export function useTurnQueue(
  live: Record<string, Live>,
  sessions: Session[],
  writable: boolean,
  watch: (e: Live) => void,
  refresh: () => void,
  notify: (text: string) => void,
  privateMode: boolean,
) {
  const [tickets, set] = useState<Ticket[]>(() => restore(privateMode))
  const [remember, save] = useState(() => {
    try {
      return !privateMode && sessionStorage.getItem(key) !== null
    } catch {
      return false
    }
  })
  useEffect(() => {
    try {
      if (privateMode || !remember) {
        sessionStorage.removeItem(key)
        if (privateMode) save(false)
      } else {
        const rows = tickets
          .filter((t) => !t.payload.attachments?.length)
          .map(({ payload: { id, generation, text, requestId, agent } }) => ({
            id,
            generation,
            text,
            requestId,
            agent,
          }))
        sessionStorage.setItem(key, JSON.stringify(rows))
      }
    } catch {
      if (remember) {
        save(false)
        notify('浏览器无法保存队列，已退回内存模式')
      }
    }
  }, [tickets, remember, privateMode])
  function move(ticket: Ticket, delta: number) {
    set((old) => {
      const list = old.filter((t) => t.payload.id === ticket.payload.id)
      const other = list[list.indexOf(ticket) + delta]
      if (!old.includes(ticket) || !other || other.sending || ticket.sending) return old
      return old.map((t) => (t === other ? ticket : t === ticket ? other : t))
    })
  }
  function edit(ticket: Ticket, text: string) {
    if (!text.trim() || text.length > 32000 || ticket.sending) return
    set((old) =>
      old.map((t) => (t === ticket ? { ...t, payload: { ...t.payload, text, requestId: requestId() } } : t)),
    )
  }
  function pause(ticket: Ticket) {
    set((old) =>
      old.map((t) => (t === ticket && !t.sending ? { ...t, blocked: t.blocked || '手动暂停' } : t)),
    )
  }
  const locks = useRef(new Set<string>())
  function add(payload: Payload) {
    if (!payload.generation) throw Error('请刷新会话后再排队')
    if (
      tickets.length >= 12 ||
      (tickets.filter((t) => t.payload.attachments?.length).length >= 3 && payload.attachments?.length)
    )
      throw Error('队列已满，请等待发送或移除待发消息')
    const event = live[payload.id]
    set((old) => [...old, { payload, after: event?.run, blocked: event?.run ? undefined : '等待核对上一轮' }])
  }
  function remove(ticket: Ticket) {
    set((old) => old.filter((t) => t !== ticket || t.sending))
  }
  async function deliver(ticket: Ticket, steer = false) {
    const { payload } = ticket
    const id = payload.id
    if (locks.current.has(id) || !writable || ticket.sending || !tickets.includes(ticket)) return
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
  return { tickets, add, remove, deliver, move, edit, pause, remember, save, privateMode }
}
export type TurnQueue = ReturnType<typeof useTurnQueue>
