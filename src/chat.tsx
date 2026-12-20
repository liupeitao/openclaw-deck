import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import { ArrowUp, Copy, Download, LoaderCircle, Pin, PinOff, RefreshCw, Square } from 'lucide-react'
import { api, fmt, requestId, time, type Agent, type Session, type Live, type Msg } from './api'
import { Modal, Empty } from './ui'

function download(text: string, name: string) {
  const href = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = href
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(href), 3000)
}
export type Thread = { agent: Agent; session?: Session; submit?: boolean }
export const drafts = new Map<string, string>()
export function Chat({
  thread,
  close,
  newSession,
  live,
  notify,
  refresh,
  write,
  pinned,
  pin,
  watch,
  confirmAction,
}: {
  thread: Thread
  close: () => void
  newSession: (s: Session) => void
  live?: Live
  notify: (message: string) => void
  refresh: () => void
  write: boolean
  pinned: boolean
  pin: (s: Session) => void
  watch: (live: Live) => void
  confirmAction: (title: string, detail: string, fn: () => Promise<void>) => void
}) {
  const { agent, session: s } = thread
  const draftKey = s?.id || agent.id
  const [text, setText] = useState(drafts.get(draftKey) || '')
  const [messages, change] = useState<Msg[]>([])
  const [loading, setLoading] = useState(!!s),
    [posting, setPosting] = useState(false),
    [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const scroller = useRef<HTMLDivElement>(null),
    sticky = useRef(true),
    input = useRef<HTMLTextAreaElement>(null)
  const version = useRef(0),
    lastReq = useRef({ key: '', text: '', id: '' }),
    creating = useRef('')
  const busy = live ? live.state === 'delta' || live.state === 'sending' : s?.status === 'running'
  const restricted = !write || !!s?.readOnly
  useEffect(() => {
    if (!s) return
    let ignore = false
    const fetchHistory = () => {
      const v = ++version.current
      api<{ messages: Msg[] }>('history', { id: s.id })
        .then((r) => {
          if (!ignore && version.current === v) {
            change(r.messages)
            setError('')
          }
        })
        .catch((e) => {
          if (!ignore) setError(e.message)
        })
        .finally(() => {
          if (!ignore) setLoading(false)
        })
    }
    fetchHistory()
    const poll = setInterval(fetchHistory, busy ? 4500 : 30000)
    return () => {
      ignore = true
      clearInterval(poll)
    }
  }, [s?.id, s?.updated, reload, busy, live?.state === 'final'])
  useEffect(() => {
    if (sticky.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [messages, live?.text, loading])
  const initiated = useRef(false)
  useEffect(() => {
    if (thread.submit && !initiated.current) {
      initiated.current = true
      send()
    }
  }, [])
  function edit(value: string) {
    setText(value)
    drafts.set(draftKey, value)
  }
  async function send() {
    const message = text.trim()
    if (!message || busy || posting || restricted) return
    setPosting(true)
    setError('')
    let session = s
    try {
      if (!session) {
        creating.current ||= requestId()
        const res = await api('create', { agent: agent.id, requestId: creating.current })
        session = {
          id: res.id,
          title: message.slice(0, 60),
          agent: agent.id,
          model: agent.model,
          status: '',
          updated: Date.now(),
        }
        drafts.set(session.id, message)
        drafts.delete(draftKey)
        newSession(session)
      }
      const id = session.id
      if (lastReq.current.key !== id || lastReq.current.text !== message)
        lastReq.current = { key: id, text: message, id: requestId() }
      const result = await api('send', { id, text: message, requestId: lastReq.current.id })
      lastReq.current.key = ''
      sticky.current = true
      drafts.delete(id)
      edit('')
      change((prev) => [...prev, { text: message, role: 'user', time: Date.now() }])
      watch({ id, state: 'sending', run: result.run, text: '' })
      refresh()
      setReload((x) => x + 1)
    } catch (e) {
      setError((e as Error).message)
      notify('发送未确认，请核对历史后重试')
    } finally {
      setPosting(false)
      input.current?.focus()
    }
  }
  function stop() {
    if (!s) return
    confirmAction('停止本次运行', '仅停止此会话中当前的运行。已经完成的工具操作无法撤回。', async () => {
      await api('abort', { id: s.id, run: live?.run, confirm: true, requestId: requestId() })
      watch({ id: s.id, state: 'aborted', text: '', run: live?.run || '' })
      refresh()
    })
  }
  const exportLog = () =>
    download(
      messages
        .map(
          (m) =>
            '### ' + (m.role === 'user' ? '我' : agent.name) + ' · ' + time(m.time, true) + '\n\n' + m.text,
        )
        .join('\n\n'),
      'Deck-' + (s?.id || 'new').slice(0, 8) + '.md',
    )
  const copy = async (m: Msg) => {
    try {
      await navigator.clipboard.writeText(m.text)
      notify('已复制消息')
    } catch {
      notify('浏览器未允许剪贴板写入')
    }
  }
  return (
    <Modal
      title={agent.name + '  /  ' + (s?.title || '新建会话')}
      variant="chat"
      onClose={() => {
        if (!posting) close()
      }}
    >
      <div className="subbar">
        <span className="crop fill">
          {s?.model || agent.model || '默认模型'}
          {s?.tokens != null ? '   ·   ' + fmt(s.tokens) + ' / ' + fmt(s.budget) + ' tokens' : ''}
        </span>
        {s && (
          <>
            <button
              className={'ico ' + (pinned ? 'cyan' : '')}
              title={pinned ? '取消固定' : '固定到空间'}
              onClick={() => pin(s)}
            >
              {pinned ? <PinOff size={16} /> : <Pin size={16} />}
            </button>
            <button className="ico" title="导出最近消息" disabled={!messages.length} onClick={exportLog}>
              <Download size={16} />
            </button>
            <button className="ico" title="刷新历史" onClick={() => setReload((r) => r + 1)}>
              <RefreshCw size={15} />
            </button>
          </>
        )}
      </div>
      <div
        className="scroll log"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          sticky.current = el.scrollHeight - el.scrollTop - el.clientHeight < 84
        }}
      >
        {loading ? (
          <Empty loading>读取最近 100 条记录</Empty>
        ) : (
          !messages.length &&
          !busy &&
          !error && (
            <div className="intro">
              <img src="/claw.svg" />
              <b>{agent.name}</b>
              <p>{s ? '暂无文字消息' : '发送第一条指令时创建独立会话'}</p>
            </div>
          )
        )}
        {messages.map((m, i) => (
          <div className={'msg ' + m.role} key={i}>
            <div className="who">
              <b>{m.role === 'user' ? '你' : agent.name}</b>
              <time>{time(m.time, true)}</time>
              <button title="复制" onClick={() => copy(m)}>
                <Copy size={13} />
              </button>
            </div>
            {m.role === 'user' ? (
              <p className="plain">{m.text}</p>
            ) : (
              <Markdown
                remarkPlugins={[gfm]}
                components={{
                  img: ({ alt }) => <span>[图片 {alt}]</span>,
                  a: ({ href, children }) =>
                    /^https?:\/\//i.test(href || '') ? (
                      <a href={href} target="_blank" rel="noreferrer noopener">
                        {children}
                      </a>
                    ) : (
                      <span>{children}</span>
                    ),
                }}
              >
                {m.text}
              </Markdown>
            )}
          </div>
        ))}
        {busy && (
          <div className="msg">
            <div className="who cyan">
              <LoaderCircle className="spin" size={16} />
              {agent.name} 正在处理
            </div>
            <div className="plain">{live?.text}</div>
          </div>
        )}
      </div>
      {(error || live?.error) && <p className="warn">{error || live?.error}</p>}
      <div className="composer">
        <textarea
          ref={input}
          autoFocus
          disabled={restricted || posting}
          placeholder={restricted ? '会话只读或网关离线' : '输入指令，Enter 发送，Shift + Enter 换行'}
          rows={3}
          maxLength={32000}
          value={text}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
        />
        {busy ? (
          <button className="send" title="停止运行" disabled={restricted} onClick={stop}>
            <Square size={17} />
          </button>
        ) : (
          <button
            className="send"
            title="发送"
            disabled={restricted || !text.trim() || posting}
            onClick={send}
          >
            {posting ? <LoaderCircle className="spin" /> : <ArrowUp size={21} />}
          </button>
        )}
      </div>
    </Modal>
  )
}
