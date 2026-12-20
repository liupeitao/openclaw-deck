import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowUpRight, BookOpen, Network, RefreshCw, Search } from 'lucide-react'
import { api, type Session } from './api'

export type Capability = {
  manual?: string
  id: string
  name: string
  source: string
  provider: string
  description: string
  enabled: boolean
  reason?: string
}
export type Gear = { tools: Capability[]; relay: boolean; signals?: string[]; truncated?: boolean }
export const entryKey = (t: Capability) => t.manual || JSON.stringify([t.source, t.provider, t.id])
export const kindName = (t: Capability) =>
  t.source === 'mcp'
    ? 'MCP 工具'
    : t.source === 'skill'
      ? '技能'
      : t.source === 'plugin'
        ? '插件工具'
        : '内置工具'

const notices: Record<string, string> = {
  listing: '网关仍在获取部分服务的工具清单',
  offline: '部分 MCP 服务尚未连接此会话',
  stale: '服务配置已变化，当前会话的清单待更新',
  partial: '部分 MCP 服务未能加载',
}
// Counts are checked separately. Do not mix tool lists or change a selected conversation implicitly.
export function McpStatus({
  source,
  options,
  data,
  switchTo,
  refresh,
  privateMode,
}: {
  source: Session
  options: Session[]
  data: Gear
  switchTo: (id: string) => void
  refresh: () => void
  privateMode: boolean
}) {
  const count = data.tools.filter((t) => t.source === 'mcp').length
  const reason = data.signals
    ?.map((n) => notices[n])
    .filter(Boolean)
    .join('，')
  const ids = options
    .filter((s) => s.id !== source.id)
    .slice(0, 3)
    .map((s) => s.id)
    .join(',')
  const [check, start] = useState(false)
  const [result, set] = useState<{ id?: string; count?: number; error?: boolean }>()
  const look = check || !count
  useEffect(() => {
    if (!look || !ids) return
    let stale = false
    set(undefined)
    async function probe() {
      let error = false
      for (const id of ids.split(',')) {
        if (stale) return
        const alt = await api<{ count: number }>('arsenal', {
          id,
          agent: source.agent,
          countOnly: true,
        }).catch(() => undefined)
        if (stale) return
        if (!alt) error = true
        else if (alt.count > count) {
          set({ id, count: alt.count })
          return
        }
      }
      if (!stale) set({ error })
    }
    void probe()
    return () => {
      stale = true
    }
  }, [ids, source.agent, count, look])
  const other = options.find((s) => s.id === result?.id)
  if (count && !reason && !data.truncated) return null
  return (
    <div className="catalogState" role="status">
      <span>
        {reason || (data.truncated ? '此会话仅显示前 1500 项' : '该会话未返回 MCP 工具')}。
        {!count && reason ? '可换会话查看，或在该会话下次运行后刷新。' : ''}
      </span>
      <div>
        <button onClick={refresh} title="重新读取工具清单 · Alt+R">
          <RefreshCw size={13} />
          刷新
        </button>
        {ids &&
          (!look ? (
            <button onClick={() => start(true)}>
              <Search size={13} />
              检查其他会话
            </button>
          ) : !result ? (
            <span>正在核对近期会话…</span>
          ) : other ? (
            <button className="catalogChoice" onClick={() => switchTo(other.id)}>
              <span className="crop">
                查看{privateMode ? '会话 ' + other.id.slice(0, 6) : '「' + other.title + '」'}
              </span>{' '}
              · {result.count} 项 <ArrowUpRight size={14} />
            </button>
          ) : (
            <span>{result.error ? '部分会话未能核对' : '近期会话中未找到更多工具'}</span>
          ))}
      </div>
    </div>
  )
}

export function CapabilityTip({
  entry,
  cell,
  excerpt,
  error,
  color,
}: {
  entry: Capability
  cell: HTMLButtonElement
  excerpt?: string
  error?: string
  color?: string
}) {
  const tip = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const node = tip.current!
    const area = cell.closest('.vaultBody')!
    function position() {
      const r = cell.getBoundingClientRect(),
        clip = area.getBoundingClientRect()
      node.hidden = !cell.isConnected || r.top >= clip.bottom || r.bottom <= clip.top
      if (node.hidden) return
      const w = node.offsetWidth,
        h = node.offsetHeight,
        pad = 10
      const middle = r.top + (r.height - h) / 2
      const side = r.left >= w + 24 || innerWidth - r.right >= w + 24
      const x = side ? (r.left >= w + 24 ? r.left - w - 14 : r.right + 14) : (innerWidth - w) / 2
      const y = side ? middle : r.top > innerHeight - r.bottom ? r.top - h - 8 : r.bottom + 8
      node.style.left = Math.max(pad, Math.min(innerWidth - w - pad, x)) + 'px'
      node.style.top = Math.max(pad, Math.min(innerHeight - h - pad, y)) + 'px'
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(node)
    observer.observe(cell)
    area.addEventListener('scroll', position, { passive: true })
    window.addEventListener('resize', position)
    return () => {
      observer.disconnect()
      area.removeEventListener('scroll', position)
      window.removeEventListener('resize', position)
    }
  }, [cell])
  return (
    <aside
      ref={tip}
      role="tooltip"
      id="capabilityTip"
      className={'skillPopover' + (entry.source === 'mcp' ? ' mcpPeek' : '')}
      style={{ '--tint': color || '#7deaff' } as CSSProperties}
    >
      <div className="popoverTitle">
        {entry.manual ? <BookOpen size={16} /> : <Network size={16} />}
        {entry.manual ? 'SKILL.md' : kindName(entry)}
        <span>{entry.reason || (entry.enabled ? '本会话可用' : '本会话受限')}</span>
      </div>
      <strong>{entry.name}</strong>
      {!entry.manual && <code>{entry.id}</code>}
      <p className={entry.manual ? 'skillExcerpt' : ''}>
        {excerpt || entry.description || error || '网关未提供说明'}
      </p>
      <footer>
        <span className="crop">{entry.provider}</span>
        {entry.manual ? '点击阅读全文' : '点击查看详情'}
        <ArrowUpRight size={14} />
      </footer>
    </aside>
  )
}
