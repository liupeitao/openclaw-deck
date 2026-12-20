import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, PinOff, RefreshCw } from 'lucide-react'
import { api, status, time, type Msg, type Session, type Live } from './api'
import { Empty, Modal } from './ui'

function Tile({
  s,
  live,
  open,
  remove,
  conceal,
}: {
  s: Session
  live?: Live
  open: () => void
  remove: () => void
  conceal: boolean
}) {
  const [messages, set] = useState<Msg[]>(),
    [err, error] = useState(''),
    [revision, refresh] = useState(0)
  const body = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  useEffect(() => {
    let stale = false
    const reload = () =>
      api('history', { id: s.id, brief: true })
        .then((r) => {
          if (!stale) {
            set(r.messages)
            error('')
          }
        })
        .catch((e) => {
          if (!stale) error(e.message)
        })
    reload()
    const timer = setInterval(() => {
      if (!document.hidden) reload()
    }, 18000)
    return () => {
      stale = true
      clearInterval(timer)
    }
  }, [s.updated, s.id, revision, live?.state])
  useEffect(() => {
    if (follow.current && body.current) body.current.scrollTop = body.current.scrollHeight
  }, [messages, live?.text])
  return (
    <article>
      <div className="subbar">
        <b className="crop fill">
          {s.agent} · {conceal ? s.id.slice(0, 6) : s.title}
        </b>
        <button title="刷新" className="ico" onClick={() => refresh((i) => i + 1)}>
          <RefreshCw size={15} />
        </button>
        <button title="移出看板" className="ico" onClick={remove}>
          <PinOff size={15} />
        </button>
      </div>
      <div
        className="scroll"
        ref={body}
        onScroll={(e) => {
          const el = e.currentTarget
          follow.current = el.scrollTop + el.clientHeight > el.scrollHeight - 60
        }}
      >
        {err ? (
          <p className="warn">{err}</p>
        ) : !messages?.length ? (
          <Empty loading={!messages}>{messages ? '暂无文字消息' : '读取中'}</Empty>
        ) : (
          messages.map((m, i) => (
            <div className="excerpt" key={i}>
              <small className={m.role === 'assistant' ? 'cyan' : ''}>
                {m.role === 'user' ? '我' : s.agent} · {time(m.time, true)}
              </small>
              <p className="plain">{m.text}</p>
            </div>
          ))
        )}
        {live?.state === 'delta' && <div className="excerpt cyan plain">{live.text}</div>}
      </div>
      <button className="foot" onClick={open}>
        {status(s.status)} · 继续对话
        <ArrowUpRight size={15} />
      </button>
    </article>
  )
}
export function Multi({
  pins,
  live,
  close,
  resume,
  remove,
  conceal,
}: {
  pins: Session[]
  live: Record<string, Live>
  close: () => void
  resume: (s: Session) => void
  remove: (s: Session) => void
  conceal: boolean
}) {
  return (
    <Modal title={'并排查看  /  ' + pins.length + ' 个固定会话'} onClose={close} variant="multi">
      <div className={'tiles n' + pins.length}>
        {pins.map((s) => (
          <Tile
            key={s.id}
            s={s}
            live={live[s.id]}
            open={() => resume(s)}
            remove={() => {
              remove(s)
              if (pins.length === 1) close()
            }}
            conceal={conceal}
          />
        ))}
      </div>
    </Modal>
  )
}
