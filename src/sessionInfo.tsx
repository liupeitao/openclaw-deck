import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, Plug, Sparkles } from 'lucide-react'
import { api, type Session, type Usage, type Msg, type ToolCall } from './api'
import { lists } from './cache'
import { Modal } from './ui'
import './sessionInfo.css'

type Edge = { cursor: string } | { offset: number }
type Names = { names: [string, string][]; partial: boolean }
type Sample = {
  usage?: Usage | null
  seq?: number
  tool?: Pick<ToolCall, 'name' | 'id' | 'phase' | 'skill' | 'mcp'>
}
type Page = { messages: Sample[]; older?: Edge }
function format(n?: number) {
  return n == null ? '—' : n.toLocaleString('en-US')
}
function aggregate(rows: Sample[], names: Names | undefined, session: Session) {
  const calls = new Map<string, NonNullable<Sample['tool']>>()
  const metered: Usage[] = []
  const seen = new Set<number>()
  let missing = 0
  for (const row of rows) {
    if (row.tool?.name) {
      const key = row.tool.id || '#' + calls.size
      if (!calls.has(key) || row.tool.skill || row.tool.mcp) calls.set(key, row.tool)
    }
    if (row.usage === undefined) continue
    if (row.seq != null) {
      if (seen.has(row.seq)) continue
      seen.add(row.seq)
    }
    if (row.usage) metered.push(row.usage)
    else missing++
  }
  const lookup = new Map(names?.names)
  const skills = new Set<string>(),
    mcp = new Set<string>()
  for (const tool of calls.values()) {
    if (tool.skill) skills.add(tool.skill)
    const provider = lookup.get(tool.name)
    const native = /^mcp__([^/]+?)__(.+)$/.exec(tool.name)
    if (tool.mcp) mcp.add(tool.mcp)
    else if (provider) mcp.add(provider + ' / ' + tool.name)
    else if (native) mcp.add(native[1] + ' / ' + native[2])
  }
  const source = metered.length ? metered : session.billing ? [session.billing] : []
  const sum = (field: 'input' | 'output' | 'read' | 'write' | 'total') =>
    source.some((u) => u[field] != null) ? source.reduce((n, u) => n + (u[field] ?? 0), 0) : undefined
  const input = sum('input'),
    read = sum('read'),
    write = sum('write')
  const prompt = (input ?? 0) + (read ?? 0) + (write ?? 0)
  const rate =
    prompt && read != null && !source.some((u) => u.missing || u.read == null || u.input == null)
      ? ((100 * read) / prompt).toFixed(1) + '%'
      : '—'
  return {
    input,
    output: sum('output'),
    read,
    write,
    total: sum('total'),
    rate,
    skills: [...skills],
    mcp: [...mcp],
    missing,
    reported: metered.length,
  }
}
export function SessionInfo({
  session: s,
  messages,
  older,
  live,
  close,
}: {
  session: Session
  messages: Msg[]
  older?: Edge
  live?: ToolCall[]
  close: () => void
}) {
  const [inventory, set] = useState<Names>(),
    [failed, fail] = useState(false)
  const [loading, wait] = useState(false),
    [error, warn] = useState('')
  const [extra, extend] = useState<Page>({ messages: [], older })
  const [base] = useState(() => messages.map(({ usage, tool, seq }) => ({ usage, tool, seq })))
  const active = useRef(true)
  const { id, generation, agent } = s
  useEffect(() => {
    active.current = true
    const params = { agent, id, generation }
    lists
      .read('arsenal:' + id + ':names:' + generation, () => api<Names>('mcpnames', params), 30000)
      .then((r) => {
        if (active.current) set(r)
      })
      .catch(() => {
        if (active.current) fail(true)
      })
    return () => {
      active.current = false
    }
  }, [id, generation, agent])
  const stats = useMemo(
    () => aggregate([...base, ...extra.messages, ...(live || []).map((tool) => ({ tool }))], inventory, s),
    [base, extra, live, inventory, s],
  )
  async function more() {
    if (loading || !generation) return
    wait(true)
    warn('')
    let edge = extra.older
    try {
      const used = new Set<string>()
      for (let i = 0; edge && i < 5 && active.current; i++) {
        const key = JSON.stringify(edge)
        if (used.has(key)) throw Error('翻页位置已变化，请重新打开')
        used.add(key)
        const page: Page = await api('history', { id, generation, ...edge, metrics: true })
        if (!active.current) return
        extend((prev) => ({ older: page.older, messages: prev.messages.concat(page.messages) }))
        edge = page.older
      }
    } catch (e) {
      if (active.current) warn((e as Error).message)
    } finally {
      if (active.current) wait(false)
    }
  }
  const percent = s.tokens != null && s.budget ? (100 * s.tokens) / s.budget : undefined
  return (
    <Modal title="会话信息" variant="sessionInfo" onClose={close}>
      <div className="scroll usageBody">
        <div className="usageTitle">
          <strong className="crop">{s.title}</strong>
          <small className="crop">{s.model}</small>
        </div>
        <section>
          <h3>
            <Activity />
            上下文 <strong>{percent == null ? '—' : percent.toFixed(1) + '%'}</strong>
          </h3>
          <div className="contextTrack">
            <i style={{ width: Math.min(100, percent || 0) + '%' }} />
          </div>
          <p>
            {format(s.tokens)} / {format(s.budget)} tokens
          </p>
        </section>
        <div className="usageNumbers">
          <div>
            Token 用量<b>{format(stats.total)}</b>
          </div>
          <div title="缓存读取 ÷（未缓存输入 + 缓存读取 + 缓存写入）">
            缓存命中率<b>{stats.rate}</b>
          </div>
        </div>
        <dl>
          {(
            [
              ['输入', stats.input],
              ['输出', stats.output],
              ['缓存读取', stats.read],
              ['缓存写入', stats.write],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{format(v)}</dd>
            </div>
          ))}
        </dl>
        <p>
          {stats.reported
            ? '已汇总 ' +
              stats.reported +
              ' 条用量记录' +
              (stats.missing ? '，另有 ' + stats.missing + ' 条未上报' : '')
            : s.billing
              ? '用量来自网关会话快照'
              : '网关未提供用量'}
          {stats.rate === '—' ? ' · 缓存数据不足' : ''}
        </p>
        <section>
          <h3>
            <Sparkles />
            已使用的技能 <small>{stats.skills.length}</small>
          </h3>
          {stats.skills.length ? (
            <div className="usageNames">
              {stats.skills.map((name) => (
                <span key={name}>{name}</span>
              ))}
            </div>
          ) : (
            <p>未发现技能调用或技能文件读取记录</p>
          )}
        </section>
        <section>
          <h3>
            <Plug />
            已调用的 MCP 工具 <small>{stats.mcp.length}</small>
          </h3>
          {stats.mcp.length ? (
            <div className="usageNames">
              {stats.mcp.map((name) => (
                <span key={name}>{name}</span>
              ))}
            </div>
          ) : (
            <p>{inventory || failed ? '未发现可识别的调用' : '正在核对调用记录…'}</p>
          )}
          {(failed || inventory?.partial) && <p>工具目录不完整，部分调用可能无法识别。</p>}
        </section>
        <footer>
          <span>{extra.older ? '仅统计已读取的记录' : '已统计可读取的历史'}</span>
          {extra.older && generation && (
            <button className="btn" disabled={loading} onClick={more}>
              {loading ? '统计中…' : '继续统计更早记录'}
            </button>
          )}
        </footer>
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
