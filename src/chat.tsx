import { useEffect, useRef, useState } from 'react'
import { Rich, ToolOutput, FilePreview } from './content'
import { Chooser, depth, type Pick, type Choice } from './chooser'
import { ChevronDown, Cpu, BrainCircuit, UserRound, ArrowDown } from 'lucide-react'
import type { Model } from './api'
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
  agents,
  switchAgent,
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
  agents: Agent[]
  switchAgent: (agent: Agent) => void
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
  const [settled, settle] = useState('')
  const [reload, setReload] = useState(0)
  const scroller = useRef<HTMLDivElement>(null),
    sticky = useRef(true),
    input = useRef<HTMLTextAreaElement>(null)
  const version = useRef(0),
    lastReq = useRef({ key: '', text: '', id: '' }),
    creating = useRef('')
  const busy = live ? live.state === 'delta' || live.state === 'sending' : s?.status === 'running'
  const [picker, showPicker] = useState<Pick>(),
    [file, preview] = useState('')
  const [models, setModels] = useState<Model[]>([]),
    [model, chooseModel] = useState(''),
    [thinking, think] = useState('')
  const [catalogError, setCatalogError] = useState(''),
    [listing, setListing] = useState(false),
    [follow, setFollow] = useState(true)
  const base = s || agent
  const chosen = models.find((m) => m.id === model)
  const levels = chosen?.levels || base.levels || []
  const actual = chosen?.name || s?.model || agent.model || '默认模型'
  const thought = thinking || chosen?.thinking || base.thinking
  const items: Record<Pick, Choice[]> = {
    agent: agents.map((a) => ({ id: a.id, label: a.name, detail: a.id + ' · ' + (a.model || '默认模型') })),
    model: [
      { id: '', label: '保持当前模型', detail: base.modelId || base.model || '网关默认' },
      ...models.map((m) => ({
        id: m.id,
        label: m.name,
        detail: m.id + (m.window ? ' · ' + fmt(m.window) + ' 上下文' : '') + (m.available ? '' : ' · 不可用'),
        disabled: !m.available,
      })),
    ],
    thinking: [
      { id: '', label: '跟随默认', detail: depth(chosen?.thinking || base.thinking || '网关默认') },
      ...levels.map((id) => ({ id, label: depth(id), detail: id })),
    ],
  }
  useEffect(() => {
    if (picker !== 'model') return
    let stale = false
    setCatalogError('')
    setListing(true)
    api('models', { agent: agent.id, id: s?.id })
      .then((r) => {
        if (!stale) setModels(r.models)
      })
      .catch((e) => {
        if (!stale) setCatalogError(e.message)
      })
      .finally(() => {
        if (!stale) setListing(false)
      })
    return () => {
      stale = true
    }
  }, [picker, agent.id, s?.id])
  function choose(id: string) {
    showPicker(undefined)
    if (picker === 'agent') {
      const a = agents.find((a) => a.id === id)
      if (a && a.id !== agent.id) switchAgent(a)
    } else if (picker === 'model') {
      chooseModel(id)
      think('')
    } else think(id)
    requestAnimationFrame(() => input.current?.focus())
  }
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
            if (live?.state === 'final' && r.messages.at(-1)?.role === 'assistant') settle(live.run)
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
  }, [messages, live?.text, live?.tools, loading])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (picker || file || posting || e.isComposing || document.querySelector('dialog.confirm[open]')) return
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const kind = ({ KeyA: 'agent', KeyM: 'model', KeyT: 'thinking' } as Record<string, Pick>)[e.code]
        if (kind) {
          e.preventDefault()
          if (
            kind === 'agent' ||
            (!busy &&
              !restricted &&
              (kind !== 'model' || !s?.locked) &&
              (kind !== 'thinking' || levels.length > 0))
          )
            showPicker(kind)
        }
        if (e.code === 'KeyI') {
          e.preventDefault()
          input.current?.focus()
        }
        if (e.code === 'KeyL') {
          e.preventDefault()
          scroller.current?.focus()
        }
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [picker, file, posting, busy, restricted, s?.locked, levels.length])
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
        const res = await api('create', { agent: agent.id, model, thinking, requestId: creating.current })
        session = {
          id: res.id,
          title: message.slice(0, 60),
          agent: agent.id,
          model: actual,
          modelId: model || agent.modelId,
          levels,
          thinking: thought,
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
      const result = await api('send', {
        id,
        text: message,
        model: s ? model : '',
        thinking: s ? thinking : '',
        requestId: lastReq.current.id,
      })
      chooseModel('')
      lastReq.current.key = ''
      sticky.current = true
      setFollow(true)
      drafts.delete(id)
      setText('')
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
        .filter((m) => !m.tool)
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
        tabIndex={0}
        aria-label="对话记录"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          sticky.current = el.scrollHeight - el.scrollTop - el.clientHeight < 84
          setFollow(sticky.current)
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
        {messages.map((m, i) =>
          m.tool ? (
            <ToolOutput
              key={i}
              call={
                m.tool.output && m.tool.phase !== 'recorded'
                  ? m.tool
                  : live?.tools?.find((t) => t.id === m.tool?.id) || m.tool
              }
            />
          ) : (
            <div className={'msg ' + m.role} key={i}>
              <div className="who">
                <b>{m.role === 'user' ? '你' : agent.name}</b>
                <time>{time(m.time, true)}</time>
                <button title="复制" onClick={() => copy(m)}>
                  <Copy size={13} />
                </button>
              </div>
              <Rich text={m.text} preview={s ? preview : undefined} />
            </div>
          ),
        )}
        {live?.tools
          ?.filter((t) => !messages.some((m) => m.tool?.id === t.id))
          .map((t) => (
            <ToolOutput key={t.id} call={t} />
          ))}
        {!busy &&
          live?.state === 'final' &&
          live.text &&
          settled !== live.run &&
          messages.at(-1)?.text !== live.text && (
            <div className="msg assistant">
              <div className="who">
                <b>{agent.name}</b>
              </div>
              <Rich text={live.text} preview={preview} />
            </div>
          )}
        {busy && (
          <div className="msg">
            <div className="who cyan">
              <LoaderCircle className="spin" size={16} />
              {agent.name} 正在处理
            </div>
            <div className="typing" aria-live="polite">
              <Rich text={live?.text || ''} preview={preview} />
            </div>
          </div>
        )}
      </div>
      {(error || live?.error) && <p className="warn">{error || live?.error}</p>}
      {!follow && (
        <button
          className="toEnd"
          title="回到最新消息"
          onClick={() => {
            if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
          }}
        >
          <ArrowDown size={16} />
          最新消息
        </button>
      )}
      <div className="chatControls">
        <button onClick={() => showPicker('agent')} title="切换智能体 · Alt A" disabled={posting}>
          <UserRound />
          <span className="crop">{agent.name}</span>
          <ChevronDown />
        </button>
        <button
          onClick={() => showPicker('model')}
          title={s?.locked ? '网关已锁定模型' : '选择会话模型 · Alt M'}
          disabled={restricted || busy || posting || s?.locked}
        >
          <Cpu />
          <span className="crop">{actual}</span>
          <ChevronDown />
        </button>
        <button
          onClick={() => showPicker('thinking')}
          title="思考等级 · Alt T"
          disabled={restricted || busy || posting || !levels.length}
        >
          <BrainCircuit />
          <span className="crop">{levels.length ? '思考 · ' + depth(thought || '默认') : '无思考选项'}</span>
          <ChevronDown />
        </button>
      </div>
      {model && s && <div className="switchHint">发送时将此会话切换至 {model}，会话后续沿用该模型。</div>}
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
      {picker && (
        <Chooser
          kind={picker}
          items={items[picker]}
          current={picker === 'agent' ? agent.id : picker === 'model' ? model : thinking}
          choose={choose}
          close={() => {
            showPicker(undefined)
            input.current?.focus()
          }}
          loading={picker === 'model' && listing}
          error={picker === 'model' ? catalogError : undefined}
        />
      )}
      {file && s && <FilePreview path={file} id={s.id} close={() => preview('')} />}
    </Modal>
  )
}
