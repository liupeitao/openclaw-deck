import { useState, type KeyboardEvent } from 'react'
import { Plus, History, Minimize2, ScanLine, CornerDownLeft } from 'lucide-react'
const actions = [
  { id: 'new', text: '新会话', note: '保留旧记录，首次发送时创建', icon: Plus },
  { id: 'continue', text: '继续聊', note: '继续当前对话或上次现场会话', icon: History },
  { id: 'compact', text: '压缩上下文', note: '确认后由网关压缩空闲会话', icon: Minimize2 },
  { id: 'reset', text: '重新开始', note: '等同 /new，不清除原会话', icon: Plus },
  { id: 'tasks', text: '任务追踪', note: '查看正在执行的任务与待收汇报', icon: ScanLine },
]
export function sessionCommand(text: string) {
  const m = text.trim().match(/^\/(new|reset|continue|compact|compass|tasks)(?:\s+([\s\S]*))?$/i)
  if (!m) return
  const id = m[1].toLowerCase()
  return { id: id === 'compass' ? 'compact' : id, draft: m[2] || '' }
}
export function useSlash(text: string, choose: (key: string) => void, clear: () => void) {
  const [selected, set] = useState(0)
  const q = text.toLowerCase()
  const items = /^\/[a-z]*$/.test(q)
    ? actions.filter((a) => ('/' + a.id).startsWith(q) || (a.id === 'compact' && '/compass'.startsWith(q)))
    : []
  const current = items[selected] || items[0]
  function key(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.shiftKey || !current) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      set((items.indexOf(current) + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (!e.repeat) choose(current.id)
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
    <div className="slashList" aria-label="会话命令">
      {items.map((a) => (
        <button
          type="button"
          className={a === current ? 'chosen' : ''}
          key={a.id}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            choose(a.id)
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
