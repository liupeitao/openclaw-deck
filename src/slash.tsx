import { useState, useMemo, useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { Plus, Sparkles, History, Minimize2, ScanLine, CornerDownLeft } from 'lucide-react'
import { api, type Session } from './api'
import { lists } from './cache'
type Command = {
  id: string
  text: string
  note: string
  icon: typeof Plus
  remote?: boolean
  complete?: boolean
  label?: string
}
type Catalog = {
  commands: { id: string; skill: boolean; label: string; description: string }[]
}
const actions: Command[] = [
  { id: 'new', text: '新会话', note: '保留旧记录，首次发送时创建', icon: Plus },
  { id: 'continue', text: '继续聊', note: '继续当前对话或上次现场会话', icon: History },
  { id: 'compact', text: '压缩上下文', note: '确认后由网关压缩空闲会话', icon: Minimize2 },
  { id: 'reset', text: '重新开始', note: '等同 /new，不清除原会话', icon: Plus },
  { id: 'tasks', text: '任务追踪', note: '查看正在执行的任务与待收汇报', icon: ScanLine },
]
const composerActions = [
  { id: 'rewind', text: '回退到本轮之前', note: 'Alt Z · 确认后回填原消息', icon: History },
  { id: 'versions', text: '会话版本', note: 'Alt V · 查看和恢复原对话', icon: History },
  { id: 'steer', text: '补充当前任务', note: '可在命令后加空格和消息', icon: CornerDownLeft },
  { id: 'queue', text: '下一轮发送', note: '可在命令后加空格和消息', icon: History },
  { id: 'permissions', text: '会话权限', note: 'Alt P · 仅作用于此会话', icon: ScanLine },
  { id: 'branch', text: '新建子会话', note: '保留父会话，独立开始对话', icon: Plus },
  { id: 'sessions', text: '切换会话', note: '查找当前角色的会话', icon: History },
  { id: 'stop', text: '停止运行', note: '确认后停止当前任务', icon: Minimize2 },
  { id: 'model', text: '选择模型', note: 'Alt M · 指定参数时交由网关处理', icon: ScanLine },
  { id: 'think', text: '思考等级', note: 'Alt T · 指定参数时交由网关处理', icon: ScanLine },
  { id: 'files', text: '会话附件', note: 'Alt B', icon: History },
  ...[
    ['status', '会话状态'],
    ['context', '上下文用量'],
    ['reasoning', '推理显示设置'],
    ['usage', '用量设置'],
    ['help', '网关帮助'],
    ['commands', '网关命令列表'],
  ].map(([id, text]) => ({
    id,
    text,
    note: '发送给网关，支持情况取决于当前角色',
    icon: CornerDownLeft,
    remote: true,
  })),
]
export function sessionCommand(text: string, full = false) {
  const match = text.trim().match(/^\/([a-z]+)(?:\s+([\s\S]*))?$/i)
  if (full && match) {
    const id = match[1].toLowerCase()
    const item = composerActions.find((a) => a.id === id)
    if (item && !('remote' in item) && !(match[2] && ['model', 'think'].includes(id)))
      return { id, draft: match[2] || '' }
  }
  const m = text.trim().match(/^\/(new|reset|continue|compact|compass|tasks)(?:\s+([\s\S]*))?$/i)
  if (!m) return
  const id = m[1].toLowerCase()
  return { id: id === 'compass' ? 'compact' : id, draft: m[2] || '' }
}

// Row height is shared by the rendered rows and the scroll spacers.
const rowHeight = 42
export function useSlash(
  text: string,
  choose: (key: string) => void,
  edit: (value: string) => void,
  agent?: string,
  session?: Session,
  full = false,
) {
  const q = /^\/[\p{L}\p{N}_.:-]*$/u.test(text) ? text.slice(1).toLowerCase() : null
  const id = session?.id,
    generation = session?.generation
  const keyName = agent && q !== null ? 'commands:' + JSON.stringify([agent, id, generation]) : ''
  const [catalog, update] = useState<{ key: string; data: Catalog }>()
  const [focus, set] = useState({ query: '', index: 0 })
  const [start, shift] = useState(0)
  const pending = useRef<{ key: string; text: string; target: EventTarget } | null>(null)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!keyName) return
    let ignore = false
    lists
      .read(keyName, () => api<Catalog>('commands', { agent, id, generation }), 60000)
      .then((data) => {
        if (!ignore) update({ key: keyName, data })
      })
      .catch(() => {
        if (!ignore) update({ key: keyName, data: { commands: [] } })
      })
    return () => {
      ignore = true
    }
  }, [keyName, agent, id, generation])
  const data = keyName && catalog?.key === keyName ? catalog.data : undefined
  const options = useMemo(() => {
    const local: Command[] = full
      ? [...actions, ...composerActions]
      : [...actions, ...composerActions.filter((a) => 'remote' in a)]
    const seen = new Set(local.map((a) => a.id))
    seen.add('compass')
    for (const c of data?.commands || []) {
      if (seen.has(c.id)) continue
      local.push({
        id: c.id,
        label: c.label,
        text: c.skill ? '技能' : '网关',
        note: c.description || c.label,
        icon: c.skill ? Sparkles : CornerDownLeft,
        remote: true,
        complete: true,
      })
    }
    return local
  }, [full, data])
  const items = useMemo(() => {
    if (q === null) return []
    if (!q) return options
    const normalize = (s: string) => s.toLowerCase().replace(/-/g, '_')
    const needle = normalize(q)
    const exact: Command[] = [],
      prefix: Command[] = [],
      inside: Command[] = []
    for (const a of options) {
      const name = normalize(a.id)
      if (a.id === q) exact.push(a)
      else if (name.startsWith(needle) || (a.id === 'compact' && 'compass'.startsWith(q))) prefix.push(a)
      else if (name.includes(needle) || (a.label && normalize(a.label).includes(needle))) inside.push(a)
    }
    return [...exact, ...prefix, ...inside]
  }, [options, q])
  const index = focus.query === text && focus.index < items.length ? focus.index : 0
  const current = items[index]
  const windowSize = Math.max(24, Math.ceil((window.innerHeight * 0.45) / rowHeight) + 10)
  const first = Math.max(0, Math.min(start, items.length - windowSize))
  const end = Math.min(items.length, first + windowSize)
  useLayoutEffect(() => {
    const saved = pending.current
    if (!saved) return
    if (saved.key !== keyName || saved.text !== text || data) pending.current = null
    if (
      data &&
      saved.key === keyName &&
      saved.text === text &&
      document.activeElement === saved.target &&
      current
    )
      pick(current, true)
  }, [keyName, text, data])
  useLayoutEffect(() => {
    const el = menu.current
    if (!el) return
    const top = index * rowHeight
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + rowHeight + 10 > el.scrollTop + el.clientHeight)
      el.scrollTop = top + rowHeight + 10 - el.clientHeight
    shift(Math.max(0, Math.floor(el.scrollTop / rowHeight) - 5))
  }, [index, q, items.length])
  function pick(a: Command, tab = false) {
    set({ query: '', index: 0 })
    if (tab || (a.remote && (!full || a.complete))) edit('/' + a.id + ' ')
    else choose(a.remote ? '/' + a.id : a.id)
  }
  function key(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey)
      return false
    pending.current = null
    if (!current) {
      // A cold gateway may still be resolving skills. Never send or edit a different draft.
      if (e.key !== 'Tab' || data || !keyName) return false
      e.preventDefault()
      pending.current = { key: keyName, text, target: e.target }
      return true
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      set({ query: text, index: (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length })
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      if (!e.repeat) pick(current, e.key === 'Tab')
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      edit('')
      set({ query: '', index: 0 })
    } else return false
    return true
  }
  const list = current ? (
    <div
      ref={menu}
      className="slashList scroll"
      aria-label="会话命令"
      onScroll={(e) => {
        shift(Math.max(0, Math.floor(e.currentTarget.scrollTop / rowHeight) - 5))
      }}
    >
      {first > 0 && <div style={{ height: first * rowHeight }} aria-hidden="true" />}
      {items.slice(first, end).map((a) => (
        <button
          key={a.id}
          style={{ height: rowHeight }}
          type="button"
          className={a === current ? 'chosen' : ''}
          title={'/' + a.id + ' · ' + a.note}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => pick(a)}
        >
          <a.icon size={16} />
          <b className="crop">/{a.id}</b>
          <span>{a.text}</span>
          <small className="crop">{a.note}</small>
          {current === a && <kbd>Tab</kbd>}
        </button>
      ))}
      {end < items.length && <div style={{ height: (items.length - end) * rowHeight }} aria-hidden="true" />}
    </div>
  ) : null
  return { list, key }
}
