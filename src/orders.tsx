import { SkillDraft } from './memoryMap'
import { useStreamText } from './streamText'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  Inbox,
  Link2,
  LoaderCircle,
  Radio,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Users,
  X,
} from 'lucide-react'
import { api, matches, type Agent, type Session, type Live } from './api'
import { Modal, Empty, Avatar } from './ui'
import { FilePreview, Rich } from './content'
import { bases } from './chat'

export type Order = {
  generation?: string
  id: string
  ref: string
  at: number
  agent: string
  to?: string
  kind: string
  run?: string
  state: string
  text?: string
  endedAt?: number
  toolCount?: number
  currentTool?: string
  long?: boolean
  title?: string
}
export type Turn = { time: number; text: string }
export type Detail = {
  text?: string
  answer?: string
  session?: Session
  state: string
  error?: string
  notice?: string
  turn?: Turn
}
const kinds: Record<string, string> = {
  chat: '对话',
  deck: '甲板',
  field: '现场',
  relay: '转达',
  crew: '小队',
}
export const labels: Record<string, string> = {
  sending: '提交中',
  accepted: '已受理',
  active: '执行中',
  delta: '回复中',
  final: '已结束',
  replied: '已回复',
  error: '失败',
  aborted: '已中止',
  unknown: '待核对',
}
export const underway = (state: string) => ['accepted', 'active', 'sending', 'delta'].includes(state)
export function stateOf(r: Order, live?: Live) {
  if (live && live.run === r.run && !['error', 'aborted', 'final', 'replied', 'unknown'].includes(r.state)) {
    if (live.state === 'sending' && r.state !== 'sending') return r.state
    return live.state === 'final' && live.text ? 'replied' : live.state
  }
  return r.state
}
const stamp = (time: number) =>
  new Date(time).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
export const who = (r: Order, agents: Agent[]) => {
  const name = (key: string) => agents.find((a) => a.id === key)?.name || key || '历史会话'
  return name(r.agent) + (r.to ? ' → ' + name(r.to) : '')
}
export function Orders({
  rows,
  acknowledge,
  agents,
  live,
  filter,
  scope,
  agent,
  pick,
  privateMode,
  close,
  resume,
  choice,
  choose,
  query,
  search,
  refresh,
}: {
  acknowledge: (ref: string) => void
  filter: string
  scope: (f: string) => void
  agent: string
  pick: (id: string) => void
  rows: Order[]
  agents: Agent[]
  live: Record<string, Live>
  privateMode: boolean
  close: () => void
  resume: (s: Session, t?: Turn) => void
  choice: string
  choose: (s: string) => void
  query: string
  search: (s: string) => void
  refresh: () => void
}) {
  const [loaded, show] = useState<{ ref: string; value: Detail }>()
  const [error, warn] = useState('')
  const [note, say] = useState('')
  const [version, tick] = useState(0)
  const [revealed, reveal] = useState('')
  const [recovered, collect] = useState<Record<string, string>>({})
  const [filling, busy] = useState(false)
  const searchBox = useRef<HTMLInputElement>(null)
  const queued = useRef('')
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )
  const viewport = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState<{ path: string; id: string; hints: string[] }>()
  const [found, setFound] = useState<{ query: string; ids: string[] }>()
  const hasLong = rows.some((r) => r.long)
  useEffect(() => {
    if (!query.trim() || privateMode || !hasLong) return
    let stale = false
    const timeout = setTimeout(() => {
      api<string[]>('ordermatches', { query })
        .then((ids) => {
          if (!stale) setFound({ query, ids })
        })
        .catch(() => {})
    }, 140)
    return () => {
      stale = true
      clearTimeout(timeout)
    }
  }, [query, privateMode, hasLong, version])
  const visible = rows.filter((r) => {
    const state = stateOf(r, live[r.id])
    return (
      (!agent || agent === r.agent || agent === r.to) &&
      (filter === 'all' ||
        (filter === 'live'
          ? underway(state)
          : filter === 'issue'
            ? ['unknown', 'error', 'aborted'].includes(state)
            : filter === r.kind)) &&
      ((!privateMode && found?.query === query && found.ids.includes(r.ref)) ||
        matches(
          query,
          r.agent,
          r.to,
          who(r, agents),
          r.ref,
          r.id,
          kinds[r.kind],
          ...(privateMode ? [] : [r.text, recovered[r.ref], r.title]),
        ))
    )
  })
  const row = visible.find((t) => t.ref === choice) || visible[0]
  const evt = row && live[row.id]?.run === row.run ? live[row.id] : undefined
  const state = row && stateOf(row, evt)
  const detail = loaded && loaded.ref === row?.ref ? loaded.value : undefined
  const shown = detail?.state === 'replied' || (state === 'final' && detail?.answer) ? 'replied' : state
  const hidden = privateMode && revealed !== row?.ref
  useEffect(() => {
    if (row?.endedAt && !hidden && detail) acknowledge(row.ref)
  }, [row?.endedAt, row?.ref, hidden, detail, acknowledge])
  const body = detail?.text || recovered[row?.ref] || row?.text
  const streamed = useStreamText(evt)
  const answer = detail?.answer || streamed
  const load = () => {
    tick((n) => n + 1)
    refresh()
  }
  const pending = rows.filter((t) => !t.text && !(t.ref in recovered))
  useEffect(() => {
    show(undefined)
    warn('')
    say('')
    if (!row || hidden || queued.current !== row.ref) queued.current = ''
    if (!row || hidden) return
    let stale = false
    const ref = row.ref
    const timer = setTimeout(
      () =>
        api<Detail>('order', { ref }).then(
          (r) => {
            if (stale) return
            show({ ref, value: r })
            if (queued.current === ref && r.session && r.session.id === row.id) {
              queued.current = ''
              choose(ref)
              resume(r.session, r.turn)
            }
            if (r.text) collect((old) => ({ ...old, [ref]: r.text! }))
          },
          (e) => {
            if (!stale) warn(e.message)
          },
        ),
      90,
    )
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [row?.ref, state, hidden, version])
  useEffect(() => {
    if (viewport.current) viewport.current.scrollTop = 0
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [row?.ref])
  async function recover() {
    busy(true)
    for (const r of pending.slice(0, 12)) {
      if (!alive.current) break
      const d = await api<Detail>('order', { ref: r.ref }).catch(() => undefined)
      collect((old) => ({ ...old, [r.ref]: d?.text || '' }))
    }
    busy(false)
    refresh()
  }
  function openTurn() {
    if (!row) return
    if (hidden) {
      reveal(row.ref)
      return
    }
    if (!detail && !error) {
      queued.current = row.ref
      return
    }
    if (detail?.session && row.id === detail.session.id) {
      choose(row.ref)
      resume(detail.session, detail.turn)
    }
  }
  function navigate(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || e.altKey || e.ctrlKey || e.metaKey) return
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    searchBox.current?.focus({ preventScroll: true })
    const n = visible.indexOf(row) + (e.key === 'ArrowDown' ? 1 : -1)
    if (visible[n]) choose(visible[n].ref)
  }
  const NameIcon =
    row?.kind === 'crew' ? Users : row?.kind === 'relay' ? Link2 : row?.kind === 'field' ? Radio : Send
  return (
    <Modal title="已发指令" variant="orders" onClose={close}>
      <div className="outTop">
        <label className="orderSearch">
          <Search size={17} />
          <input
            ref={searchBox}
            data-search=""
            aria-label="搜索已发指令"
            autoFocus
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder={privateMode ? '按角色或指令编号搜索' : '搜索指令原文、角色或编号'}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'Escape' && query) {
                e.preventDefault()
                search('')
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                openTurn()
              }
              navigate(e)
            }}
          />
          {query && (
            <button
              aria-label="清空搜索"
              onClick={() => {
                search('')
                searchBox.current?.focus()
              }}
            >
              <X size={15} />
            </button>
          )}
        </label>
        <select value={agent} aria-label="筛选收件人" onChange={(e) => pick(e.target.value)}>
          <option value="">全部角色</option>
          {agents
            .filter((a) => a.id === agent || rows.some((r) => r.agent === a.id || r.to === a.id))
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
        </select>
        <button className="ico" title="刷新指令状态" onClick={load}>
          <RefreshCw size={17} />
        </button>
      </div>
      <div className="orderTabs">
        {[
          ['all', '全部'],
          ['live', '进行中'],
          ['chat', '对话'],
          ['deck', '甲板'],
          ['field', '现场'],
          ['crew', '小队'],
          ['relay', '转达'],
          ['issue', '需关注'],
        ].map(([key, title]) => (
          <button key={key} aria-pressed={filter === key} onClick={() => scope(key)}>
            {title}
          </button>
        ))}
        <small>{visible.length} 条</small>
      </div>
      {!!pending.length && !privateMode && (
        <div className="restoreInfo">
          有 {pending.length} 条记录仅保留了索引{' '}
          <button disabled={filling} onClick={recover}>
            {filling ? '正在读取…' : '从会话补全原文（最多 12 条）'}
          </button>
        </div>
      )}
      {row ? (
        <div className="orderSplit">
          <div
            className="orderList scroll"
            ref={list}
            onKeyDown={navigate}
            role="listbox"
            aria-label="已发指令列表"
          >
            {visible.map((r) => {
              const idx = agents.findIndex((a) => a.id === r.agent)
              const st = stateOf(r, live[r.id])
              return (
                <button role="option" aria-selected={row === r} key={r.ref} onClick={() => choose(r.ref)}>
                  {idx < 0 ? <Inbox size={20} /> : <Avatar index={idx} agent={agents[idx]} />}
                  <span className="fill">
                    <b>
                      <span className="crop">{who(r, agents)}</span>
                      <time>{stamp(r.at)}</time>
                    </b>
                    <strong className="crop">
                      {privateMode
                        ? '指令 ' + r.ref.slice(0, 6)
                        : recovered[r.ref] || r.text || r.title || '读取原会话'}
                    </strong>
                    <small>
                      {kinds[r.kind]} <i>·</i> <span data-state={st}>{labels[st]}</span>
                    </small>
                  </span>
                  <ChevronRight size={14} />
                </button>
              )
            })}
          </div>
          <section className="orderDetail">
            <div className="orderBrief scroll" ref={viewport}>
              <small>
                <NameIcon size={15} /> {kinds[row.kind]}　/　{row.ref.slice(0, 8).toUpperCase()}{' '}
                <span data-state={shown}>{labels[shown]}</span>
              </small>
              <h3>{who(row, agents)}</h3>
              <time>
                {new Date(row.at).toLocaleString('zh-CN')}　·　会话 {row.id.slice(0, 8)}
              </time>
              {hidden ? (
                <div className="sealed">
                  <button className="btn" onClick={() => reveal(row.ref)}>
                    仅查看这一条
                  </button>
                </div>
              ) : (
                <>
                  <h4>
                    发出的指令{' '}
                    {body && detail?.text && (
                      <button
                        title="复制原文"
                        onClick={() =>
                          navigator.clipboard.writeText(body).then(
                            () => say('已复制'),
                            () => say('复制失败'),
                          )
                        }
                      >
                        {note === '已复制' ? <Check size={14} /> : <Copy size={14} />}
                        {note || '复制原文'}
                      </button>
                    )}
                  </h4>
                  <p>
                    {body
                      ? body + (row.long && !detail?.text ? '…' : '')
                      : error || detail
                        ? '本地没有保留正文'
                        : '正在定位原文…'}
                  </p>
                  {row.to && (
                    <div className="orderHint">转达由来源角色执行。请在原会话核对投递结果和对方回信。</div>
                  )}
                  {error || detail?.notice ? (
                    <div className="orderHint">{error || detail?.notice}</div>
                  ) : null}
                  {!privateMode && shown === 'replied' && answer && !detail?.error && (
                    <SkillDraft key={row.ref} order={row} answer={answer} />
                  )}
                  <h4>
                    <Sparkles size={14} /> {underway(state) ? '实时进度' : '回复'}
                  </h4>
                  {answer && !detail?.error && !evt?.error ? (
                    <div className="msg reportContent">
                      <Rich
                        text={answer}
                        preview={
                          detail?.session
                            ? (path, hints = []) => setPreview({ path, id: row.id, hints })
                            : undefined
                        }
                      />
                    </div>
                  ) : (
                    <p>
                      {detail?.error ||
                        evt?.error ||
                        (underway(state) ? '正在等待回复…' : '暂无可核对的回复')}
                    </p>
                  )}
                </>
              )}
            </div>
            <button
              className="jumpOrder"
              disabled={hidden || !detail?.session || detail.session.id !== row.id}
              onClick={openTurn}
            >
              {!detail && !error && !hidden ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <ArrowUpRight size={17} />
              )}
              {detail?.turn ? '定位到这条指令' : '打开原会话'}
              <kbd>Enter</kbd>
            </button>
          </section>
        </div>
      ) : (
        <Empty>{rows.length ? '没有匹配的指令' : '发送后，指令原文、收件人和回复会出现在这里。'}</Empty>
      )}
      {preview && (
        <FilePreview
          id={preview.id}
          base={bases.get(preview.id)}
          path={preview.path}
          hints={preview.hints}
          close={() => setPreview(undefined)}
        />
      )}
    </Modal>
  )
}
