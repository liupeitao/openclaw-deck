import { useState } from 'react'
import { Check, Cpu, Users, Shield, BrainCircuit } from 'lucide-react'
import { Modal, SearchBox, Empty } from './ui'
import { matches } from './api'

export type Choice = { id: string; label: string; detail: string; disabled?: boolean }
export const depth = (s: string) =>
  ({
    off: '关闭',
    minimal: '极简',
    low: '低',
    medium: '中',
    high: '高',
    xhigh: '极高',
    max: '最大',
    ultra: '超高',
    persistent: '持续',
    adaptive: '自适应',
  })[s] || s
export type Pick = 'agent' | 'model' | 'thinking' | 'permission'
export function Chooser({
  kind,
  items,
  current,
  choose,
  close,
  loading,
  error,
}: {
  kind: Pick
  items: Choice[]
  current: string
  choose: (key: string) => void
  close: () => void
  loading?: boolean
  error?: string
}) {
  const [q, set] = useState('')
  const rows = items.filter((i) => matches(q, i.label, i.id, i.detail))
  const Icon = { agent: Users, model: Cpu, permission: Shield, thinking: BrainCircuit }[kind]
  return (
    <Modal
      title={
        { agent: '切换智能体 · 新会话', model: '会话模型', permission: '本会话权限', thinking: '思考等级' }[
          kind
        ]
      }
      onClose={close}
      variant="chooser"
    >
      <div className="tools">
        <SearchBox value={q} change={set} hint="输入名称，↑ ↓ 选择，Enter 确认" />
      </div>
      {error && <p className="warn">{error}</p>}
      <div className="scroll list">
        {rows.map((i) => (
          <button key={i.id} disabled={i.disabled} className="row" onClick={() => choose(i.id)}>
            <Icon className={i.id === current ? 'cyan' : 'muted'} size={18} />
            <span className="crop fill">
              <strong>{i.label}</strong>
              <small>{i.detail}</small>
            </span>
            {i.id === current && <Check size={18} className="mint" />}
          </button>
        ))}
        {loading ? <Empty loading>正在获取网关模型目录</Empty> : !rows.length && <Empty>没有匹配项</Empty>}
      </div>
    </Modal>
  )
}
