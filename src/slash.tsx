import { useState, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { Plus, History, Minimize2, ScanLine, CornerDownLeft } from 'lucide-react'
const actions = [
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
export function useSlash(text: string, choose: (key: string) => void, clear: () => void, full = false) {
  const [selected, set] = useState(0)
  const q = text.toLowerCase()
  const items = /^\/[a-z]*$/.test(q)
    ? (full ? [...actions, ...composerActions] : actions).filter(
        (a) => ('/' + a.id).startsWith(q) || (a.id === 'compact' && '/compass'.startsWith(q)),
      )
    : []
  const current = items.find((a) => '/' + a.id === q) || items[selected] || items[0]
  const menu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    menu.current?.querySelector('.chosen')?.scrollIntoView({ block: 'nearest' })
  }, [current])
  function pick(a: typeof current) {
    if (a) choose('remote' in a ? '/' + a.id : a.id)
  }
  function key(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.shiftKey || !current) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      set((items.indexOf(current) + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (!e.repeat) pick(current)
      set(0)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      clear()
      set(0)
    } else return false
    return true
  }
  const list = current ? (
    <div ref={menu} className="slashList" aria-label="会话命令">
      {items.map((a) => (
        <button
          type="button"
          className={a === current ? 'chosen' : ''}
          key={a.id}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            pick(a)
            set(0)
          }}
        >
          <a.icon size={16} />
          <b>/{a.id}</b>
          <span>{a.text}</span>
          <small className="crop">{a.note}</small>
          {a === current && <CornerDownLeft size={14} />}
        </button>
      ))}
    </div>
  ) : null
  return { list, key }
}
