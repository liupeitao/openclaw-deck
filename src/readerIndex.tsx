import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Bookmark, CornerDownLeft, RotateCcw, Search, X } from 'lucide-react'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { toString as plainText } from 'mdast-util-to-string'
import './readerIndex.css'
import { Empty } from './ui'
import { Rich } from './content'
import { time, type Msg } from './api'
import { markOf, matchRanges, paintHit, useSyntaxRevision, type SearchHit } from './findInChat'
export { markOf } from './findInChat'

// Store only per-generation locators. No snippets, queries, file contents or tool payloads.
const positions = new Map<string, string>()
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

// Match the label of a link once and allow phrases to span emphasis and
// inline code. Keep only the normalized text for the lifetime of this search.
function bodyText(msg: Msg, cache: WeakMap<Msg, string>) {
  const found = cache.get(msg)
  if (found !== undefined) return found
  let value = msg.text
  if (/[\x60*_\[&]|^#{1,6} /m.test(value)) {
    const doc = fromMarkdown(value)
    value = doc.children.map((node) => plainText(node)).join('\n')
  }
  value = value.toLowerCase()
  cache.set(msg, value)
  return value
}

// Render only matching messages in the conversation column. The original log
// stays mounted with its bookmarks, tool disclosures and reading position.
export function MessageIndex({
  messages,
  marks,
  last,
  older,
  paging,
  suspended,
  error,
  load,
  close,
  go,
  agent,
  size,
}: {
  messages: Msg[]
  marks: string[]
  last?: string
  older: boolean
  paging: boolean
  suspended: boolean
  error?: string
  load: () => Promise<void>
  close: () => void
  go: (target: SearchHit) => void
  agent: string
  size: number
}) {
  const [bodies] = useState(() => new WeakMap<Msg, string>())
  const [query, search] = useState('')
  const [term, filter] = useState('')
  const [mode, pick] = useState('all')
  const [cursor, point] = useState<{ key: string; occurrence: number }>()
  const [paused, pause] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const resultPane = useRef<HTMLDivElement>(null)
  const composing = useRef(false)
  const next = useRef(load)
  const previousSize = useRef(-1)
  useLayoutEffect(() => {
    next.current = load
  })
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true })
  }, [])
  const filtered = !!term || mode !== 'all'
  const syntax = useSyntaxRevision(resultPane, filtered)
  function changed(v: string) {
    filter(v.trim().toLowerCase())
    point(undefined)
    previousSize.current = -1
    pause(false)
  }
  useEffect(() => {
    if (suspended || !filtered || !older || paused || error || paging) return
    if (previousSize.current === messages.length) {
      pause(true)
      return
    }
    const timer = setTimeout(
      () => {
        previousSize.current = messages.length
        void next.current()
      },
      previousSize.current < 0 ? 320 : 150,
    )
    return () => clearTimeout(timer)
  }, [term, mode, suspended, filtered, older, paused, error, paging, messages.length])
  const results = useMemo(() => {
    const rows: { key: string; msg: Msg; index: number; count: number; start: number }[] = []
    let total = 0
    if (filtered) {
      let answered = false
      const seen = new Map<string, number>()
      for (let index = messages.length - 1; index >= 0; index--) {
        const msg = messages[index]
        if (msg.role !== 'user' && msg.role !== 'assistant') continue
        const final = msg.role === 'assistant' && !answered
        answered = msg.role === 'assistant'
        const mark = markOf(msg)
        const duplicate = seen.get(mark) || 0
        seen.set(mark, duplicate + 1)
        const key = mark + '/' + duplicate
        if (
          (mode === 'star' && !marks.includes(mark)) ||
          (mode === 'final' && !final) ||
          (mode === 'user' && msg.role !== 'user')
        )
          continue
        const value = term ? bodyText(msg, bodies) : ''
        let count = term ? 0 : 1
        if (term)
          for (let at = value.indexOf(term); at >= 0; at = value.indexOf(term, at + term.length)) count++
        if (count) rows.push({ key, msg, index, count, start: 0 })
      }
      rows.reverse()
      for (const row of rows) {
        row.start = total
        total += row.count
      }
    }
    return { rows, total }
  }, [messages, marks, mode, term, filtered, bodies])
  const { rows, total } = results
  const index = Math.max(0, cursor ? rows.findIndex((r) => r.key === cursor.key) : 0)
  const active = rows[index]
  const occurrence = Math.min(cursor?.occurrence ?? 0, (active?.count || 1) - 1)
  const current = active ? active.start + occurrence : 0
  useLayoutEffect(() => {
    if (active && cursor?.key !== active.key) point({ key: active.key, occurrence: 0 })
  }, [active, cursor])
  const page = Math.floor(index / 40) * 40
  const ranges = useRef(new Map<number, Range[]>())
  useLayoutEffect(() => {
    const pane = resultPane.current
    if (!pane) return
    const map = ranges.current
    const all = typeof Highlight === 'undefined' ? undefined : new Highlight()
    for (const node of pane.querySelectorAll<HTMLElement>('[data-result]')) {
      const hits = matchRanges(node, term)
      map.set(Number(node.dataset.result), hits)
      for (const range of hits) all?.add(range)
    }
    if (all && CSS.highlights) CSS.highlights.set('deck-matches', all)
    return () => {
      map.clear()
      CSS.highlights?.delete('deck-matches')
    }
  }, [results, page, term, syntax])
  useLayoutEffect(() => {
    const pane = resultPane.current
    const el = pane?.querySelector<HTMLElement>('[data-result="' + index + '"]')
    if (!pane || !el) return
    const hits = ranges.current.get(index)
    return paintHit(pane, el, hits?.[occurrence] || hits?.[0])
  }, [index, occurrence, results, syntax])
  function move(delta: number) {
    if (!total) return
    const at = (current + delta + total) % total
    const row = rows.find((r) => r.start + r.count > at)!
    point({ key: row.key, occurrence: at - row.start })
    input.current?.focus({ preventScroll: true })
  }
  function choose(row: typeof active, n = 0) {
    if (row) go({ msg: row.msg, index: row.index, term, occurrence: n })
  }
  const recent = last && messages.find((m) => markOf(m) === last)
  return (
    <section
      className={'messageIndex' + (filtered ? ' filtering' : '')}
      aria-label="对话检索"
      onKeyDown={(e) => {
        if (
          e.nativeEvent.isComposing ||
          e.keyCode === 229 ||
          composing.current ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey
        )
          return
        if (e.key === 'Escape') {
          e.preventDefault()
          close()
          return
        }
        if (e.key === 'Enter' && e.target === input.current) {
          e.preventDefault()
          if (!e.repeat) choose(active, occurrence)
          return
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          move(e.key === 'ArrowDown' ? 1 : -1)
        }
      }}
    >
      <div className="indexBar">
        <Search size={16} />
        <input
          ref={input}
          type="text"
          value={query}
          aria-label="查找消息正文"
          placeholder="查找对话 · ↑ ↓ 预览，Enter 定位"
          onCompositionStart={() => {
            composing.current = true
          }}
          onCompositionEnd={(e) => {
            composing.current = false
            changed(e.currentTarget.value)
          }}
          onChange={(e) => {
            search(e.target.value)
            if (!composing.current) changed(e.target.value)
          }}
        />
        {filtered && (
          <small aria-live="polite">
            {total ? current + 1 : 0} / {total}
          </small>
        )}
        <button title="上一处 · ↑" disabled={!total} onClick={() => move(-1)}>
          <ArrowUp />
        </button>
        <button title="下一处 · ↓" disabled={!total} onClick={() => move(1)}>
          <ArrowDown />
        </button>
        <button title="定位到原文 · Enter" disabled={!total} onClick={() => choose(active, occurrence)}>
          <CornerDownLeft />
        </button>
        <button title="取消并回到原位 · Esc" onClick={close}>
          <X />
        </button>
      </div>
      <div className="indexFilters">
        {Object.entries({
          all: '全部',
          user: '我的提问',
          final: '每轮末条回复',
          star: '书签 ' + marks.length,
        }).map(([k, label]) => (
          <button
            key={k}
            aria-pressed={mode === k}
            onClick={() => {
              pick(k)
              changed(query)
              input.current?.focus()
            }}
          >
            {label}
          </button>
        ))}
        {recent && (
          <button
            onClick={() => go({ msg: recent, index: messages.indexOf(recent), term: '', occurrence: 0 })}
          >
            <RotateCcw size={13} />
            上次读到
          </button>
        )}
        {older && filtered && (
          <button
            className="indexLoad"
            onClick={() => {
              previousSize.current = -1
              if (error) {
                void load()
              } else pause(!paused)
              input.current?.focus()
            }}
          >
            {error ? '重试' : paused ? '继续查找' : '暂停查找'}
          </button>
        )}
      </div>
      {error && <p className="warn">{error}</p>}
      {filtered && (
        <div className="indexResults scroll" ref={resultPane} style={{ fontSize: size }}>
          {page > 0 && (
            <button className="btn" onClick={() => point({ key: rows[page - 1].key, occurrence: 0 })}>
              前一页匹配
            </button>
          )}
          {rows.slice(page, page + 40).map((row, i) => {
            const m = row.msg
            const meta = (
              <div className="who">
                {marks.includes(markOf(m)) && <Bookmark size={14} />}
                <b>{m.role === 'user' ? '你' : agent}</b>
                {time(m.time, true)}
                <button title="定位到原文" onClick={() => choose(row, row === active ? occurrence : 0)}>
                  定位 <CornerDownLeft size={13} />
                </button>
              </div>
            )
            return (
              <article
                className={'msg ' + m.role}
                data-result={page + i}
                key={row.key}
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest('a,button') && !window.getSelection()?.toString())
                    choose(row, row === active ? occurrence : 0)
                }}
              >
                {m.role === 'user' && meta}
                <Rich text={m.text} />
                {m.role !== 'user' && meta}
              </article>
            )
          })}
          {page + 40 < rows.length && (
            <button className="btn" onClick={() => point({ key: rows[page + 40].key, occurrence: 0 })}>
              后一页匹配
            </button>
          )}
          {!total && (
            <Empty loading={paging}>
              {paging || (older && !paused && !error) ? '正在查找更早记录…' : '没有匹配的消息'}
            </Empty>
          )}
        </div>
      )}
    </section>
  )
}
