import { useStreamText } from './streamText'
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, MessageCircle, Radio, X, History } from 'lucide-react'
import { api, requestId, type Agent, type Session, type Live } from './api'
import { primeHistory } from './history'
import { attachments } from './links'
import { labels, stateOf, underway, type Detail, type Order } from './orders'

type Route = {
  visitor?: string
  agent: Agent
  session?: Session
  ref?: string
  run?: string
  question?: string
  error?: string
}
function clean(s: string) {
  return s
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^(?:#{1,6} |[-*] )/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim()
}
export function useField(
  live: Record<string, Live>,
  orders: Order[],
  watch: (l: Live) => void,
  refresh: () => void,
) {
  const [route, aim] = useState<Route>()
  const memory = useRef(new Map<string, Route>())
  const [posting, setPosting] = useState(false)
  const lock = useRef(false)
  const [detail, show] = useState<{ ref: string; value: Detail }>()
  const session = route?.session
  const receipt = orders.find((o) => o.ref === route?.ref)
  const current = session && live[session.id]
  const evt = current && current.run === route?.run ? current : undefined
  const info = detail && detail.ref === route?.ref ? detail.value : undefined
  const currentState = route?.error
    ? 'unknown'
    : posting
      ? 'sending'
      : info?.state === 'replied'
        ? 'replied'
        : receipt
          ? stateOf(receipt, evt)
          : evt?.state || info?.state || (route?.ref ? 'accepted' : '')
  const state = currentState === 'final' && (info?.answer || evt?.text) ? 'replied' : currentState
  const streamed = useStreamText(evt)
  const answer = route?.error || info?.error || evt?.error || info?.answer || streamed
  const busy = posting || underway(state)
  useEffect(() => {
    const ref = route?.ref
    if (!ref || posting || route.error || info?.answer || info?.error) return
    if (evt?.state === 'final' && evt.text) {
      show({ ref, value: { answer: evt.text, state: 'replied' } })
      return
    }
    let stale = false,
      timer = 0,
      tries = 0
    const load = async () => {
      const d = await api<Detail>('order', { ref }).catch(() => undefined)
      if (stale) return
      if (d) {
        show({ ref, value: d })
        if (d.state === 'replied') refresh()
      }
      if (!d?.answer && !d?.error && ++tries < 9)
        timer = window.setTimeout(load, [350, 900, 1800, 3000, 5000][Math.min(tries, 4)])
    }
    timer = window.setTimeout(load, evt?.state === 'final' || receipt?.state === 'final' ? 70 : 1400)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [route?.ref, posting, evt?.state, receipt?.state, evt?.state === 'final' ? evt.text : undefined])
  function remember(next: Route) {
    memory.current.set(next.agent.id, next)
    aim(next)
  }
  function target(
    agent: Agent,
    fresh = false,
    visitor = agent.id === route?.agent.id ? route?.visitor : undefined,
  ) {
    if (!lock.current) aim({ ...((!fresh && memory.current.get(agent.id)) || { agent }), visitor })
  }
  function clear(forget = false) {
    if (route && forget) memory.current.delete(route.agent.id)
    aim(undefined)
  }
  function seen(agent: Agent, session: Session, text: string, run: string, ref: string, visitor?: string) {
    remember({ agent, session, question: text, run, ref, visitor })
  }
  async function send(agent: Agent, text: string, success: (s: Session) => void) {
    if (!text.trim() || lock.current || busy || session?.readOnly) return
    lock.current = true
    setPosting(true)
    let s = session
    const ref = requestId()
    const pending = { agent, question: text, ref, visitor: route?.visitor }
    aim({ ...pending, session: s })
    try {
      if (!s) {
        const res = await api('create', { agent: agent.id, requestId: requestId() })
        s = {
          id: res.id,
          generation: res.generation,
          agent: agent.id,
          updated: Date.now(),
          model: agent.model,
          title: text.slice(0, 60),
          status: '',
        }
      }
      const result = await api('send', {
        id: s.id,
        generation: s.generation,
        text,
        kind: 'field',
        requestId: ref,
      })
      if (!session) primeHistory(s, text)
      const next = { ...pending, session: s, run: result.run }
      memory.current.set(agent.id, next)
      aim((old) => (old?.ref === ref ? next : old))
      watch({ id: s.id, state: 'sending', run: result.run, text: '' })
      success(s)
      refresh()
    } catch (e) {
      const next = { ...pending, session: s, error: (e as Error).message + ' · 请先核对会话，草稿已保留' }
      memory.current.set(agent.id, next)
      aim((old) => (old?.ref === ref ? next : old))
      refresh()
    } finally {
      lock.current = false
      setPosting(false)
    }
  }
  return {
    route,
    posting,
    session,
    target,
    clear,
    send,
    seen,
    previous: (id: string) => memory.current.get(id),
    busy,
    state,
    answer: clean(answer),
    hasFile: !!answer && state === 'replied' && attachments(answer).length > 0,
    tool: evt?.tools?.filter((t) => t.phase === 'running').at(-1)?.name,
  }
}
export function FieldBubble({
  agent,
  field,
  log,
  privateMode,
  expand,
  talk,
  relay,
  fresh,
  readOnly,
}: {
  log: () => void
  agent: Agent
  field: ReturnType<typeof useField>
  privateMode: boolean
  expand?: () => void
  talk: () => void
  relay?: () => void
  fresh?: () => void
  readOnly: boolean
}) {
  const active = field.route
  const { answer, state, tool } = field
  const message = privateMode
    ? '展开查看对话'
    : answer
      ? answer.length > 115
        ? answer.slice(0, 112) + '…'
        : answer
      : field.busy
        ? tool
          ? '正在使用 ' + tool + '…'
          : '正在等候回复…'
        : active?.ref
          ? '暂时没有文字回复，展开查看记录'
          : '在下方输入短讯，按 Enter 发送'
  return (
    <>
      <div className="floatName">
        <i />
        <b className="crop">{agent.name}</b>
        {active ? (
          <small data-state={state}>{labels[state] || '现场对话'}</small>
        ) : (
          <small>{readOnly ? '只读' : '附近'}</small>
        )}
        {active?.ref && (
          <button title="在已发指令中查看 · L" aria-label="在已发指令中查看" onClick={log}>
            <History size={15} />
          </button>
        )}
        {active && (
          <button aria-label="收起头顶对话" onClick={() => field.clear()}>
            <X size={15} />
          </button>
        )}
      </div>
      {active && (
        <button className="floatCopy" onClick={expand} disabled={field.posting} title="展开会话 · T">
          {!!active.question && !privateMode && <span className="crop">你　{active.question}</span>}
          <strong aria-live="polite">{message}</strong>
        </button>
      )}
      <div className="floatActions">
        {!readOnly && (
          <button className="fieldSay" onClick={talk} disabled={field.posting}>
            <kbd>X</kbd>
            <MessageCircle size={14} />
            {active ? '回复' : '搭话'}
          </button>
        )}
        {expand && (
          <button onClick={expand} disabled={field.posting}>
            <kbd>T</kbd>
            {active ? '展开' : '上次'}
            <ArrowUpRight size={14} />
          </button>
        )}
        {!readOnly && fresh && (
          <button onClick={fresh}>
            <kbd>F</kbd>新会话
          </button>
        )}
        {relay && (
          <button title={'委托转达给 ' + agent.name} onClick={relay} disabled={field.posting}>
            <kbd>Y</kbd>
            <Radio size={14} />
            转达
          </button>
        )}
      </div>
    </>
  )
}
