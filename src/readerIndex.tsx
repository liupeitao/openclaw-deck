import { useEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, ChevronRight, RotateCcw, Search } from 'lucide-react'
import { Modal, Empty, SearchBox } from './ui'
import { time, type Msg } from './api'

// Store only per-generation locators. No snippets, queries, file contents or tool payloads.
const positions = new Map<string, string>()
export const markOf = (m: Msg) => [m.role, m.seq ?? '', m.time ?? '', m.text.length].join('.')
export function useReading(id: string, privateMode: boolean) {
  const storage = 'deck.marks.' + id
  const [state, set] = useState<{ storage: string; marks: string[] }>({ storage: '', marks: [] })
  useEffect(() => {
    if (privateMode) {
      positions.clear()
      set({ storage, marks: [] })
      return
    }
    let marks: string[] = []
    try {
      const parsed = JSON.parse(localStorage.getItem(storage) || '[]')
      if (Array.isArray(parsed)) marks = parsed.filter((m) => typeof m === 'string').slice(-100)
    } catch {}
    set({ storage, marks })
  }, [storage, privateMode])
  const marks = storage === state.storage ? state.marks : []
  function toggle(m: Msg) {
    const key = markOf(m)
    const next = marks.includes(key) ? marks.filter((x) => x !== key) : [...marks.slice(-99), key]
    set({ storage, marks: next })
    if (!privateMode)
      try {
        localStorage.setItem(storage, JSON.stringify(next))
      } catch {}
  }
  function remember(node: HTMLDivElement, tail: boolean) {
    if (privateMode) return
    if (tail) {
      positions.delete(id)
      return
    }
    const top = node.getBoundingClientRect().top
    const first = Array.from(node.querySelectorAll<HTMLElement>('[data-mark]')).find(
      (el) => el.getBoundingClientRect().bottom >= top,
    )
    if (first?.dataset.mark) {
      if (positions.size > 100) positions.delete(positions.keys().next().value!)
      positions.set(id, first.dataset.mark)
    }
  }
  return { marks, toggle, remember, last: privateMode ? undefined : positions.get(id) }
}

export function MessageIndex({
  messages,
  marks,
  last,
  older,
  paging,
  error,
  load,
  close,
  go,
}: {
  messages: Msg[]
  marks: string[]
  last?: string
  older: boolean
  paging: boolean
  error?: string
  load: () => Promise<void>
  close: () => void
  go: (m: Msg) => void
}) {
  const [query, search] = useState('')
  const [mode, pick] = useState('all')
  const [steps, scan] = useState(0)
  const [limit, more] = useState(80)
  const running = useRef(false)
  useEffect(() => {
    if (!steps || paging || !older || error || running.current) return
    running.current = true
    void load().finally(() => {
      running.current = false
      scan((n) => Math.max(0, n - 1))
    })
  }, [steps, paging, older, error, load])
  const term = query.toLowerCase().trim()
  const results = useMemo(() => {
    let answered = false
    const rows = []
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i]
      if (m.role === 'user') answered = false
      if (m.role !== 'assistant' && m.role !== 'user') continue
      const final = m.role === 'assistant' && !answered
      if (m.role === 'assistant') answered = true
      if (
        (mode === 'star' && !marks.includes(markOf(m))) ||
        (mode === 'final' && !final) ||
        (mode === 'user' && m.role !== 'user')
      )
        continue
      const at = term ? m.text.toLowerCase().indexOf(term) : 0
      if (at >= 0) rows.push({ m, at, i })
    }
    return rows
  }, [messages, mode, term, marks])
  const recent = last && messages.find((m) => markOf(m) === last)
  return (
    <Modal title="对话检索" variant="messageIndex" onClose={close}>
      <SearchBox
        value={query}
        change={(v) => {
          search(v)
          more(80)
        }}
        hint="查找消息正文 · ↑ ↓ 选择 · Enter 定位"
      />
      <div className="stationOps">
        {Object.entries({
          all: '全部',
          user: '我的提问',
          final: '每轮末条回复',
          star: '书签 ' + marks.length,
        }).map(([k, label]) => (
          <button key={k} aria-pressed={mode === k} onClick={() => pick(k)}>
            {label}
          </button>
        ))}
        <span className="fill" />
        {recent && (
          <button onClick={() => go(recent)}>
            <RotateCcw size={14} />
            上次读到
          </button>
        )}
      </div>
      <div className="list scroll">
        {results.slice(0, limit).map(({ m, at, i }) => (
          <button key={i} className="row" onClick={() => go(m)}>
            {marks.includes(markOf(m)) ? <Bookmark size={15} fill="currentColor" /> : <Search size={15} />}
            <span className="fill crop">
              <small>
                {m.role === 'user' ? '我' : '回复'}　{time(m.time, true)}
              </small>
              <span>
                {at > 26 ? '…' : ''}
                {m.text.slice(Math.max(0, at - 26), at)}
                {term && <mark>{m.text.slice(at, at + term.length)}</mark>}
                {m.text.slice(at + term.length, at + term.length + 95)}
              </span>
            </span>
            <ChevronRight size={14} />
          </button>
        ))}
        {!results.length && (
          <Empty loading={paging}>
            {paging ? '正在搜索更早消息' : older ? '已载入记录中没有匹配，可继续向前搜索' : '没有匹配的消息'}
          </Empty>
        )}
        {results.length > limit && (
          <button className="btn" onClick={() => more((n) => n + 80)}>
            更多匹配
          </button>
        )}
      </div>
      {error && <p className="warn">{error}</p>}
      <div className="stationOps">
        <small className="fill">
          {results.length} 条匹配 · 已载入 {messages.length} 条{older ? '' : ' · 已到最早'}
        </small>
        {older && (
          <button
            className="btn"
            onClick={(e) => {
              e.currentTarget.closest('dialog')?.querySelector('input')?.focus()
              if (error) {
                scan(0)
                void load()
              } else scan(steps ? 0 : 5)
            }}
          >
            {error ? '重试' : steps ? '停止继续读取' : '再查前 5 页'}
          </button>
        )}
      </div>
    </Modal>
  )
}
