import { useEffect, useRef, useState, type RefObject } from 'react'
import { Check, CornerDownLeft } from 'lucide-react'
import { Modal, SearchBox, Empty } from './ui'
import { type Agent, matches } from './api'
import { Portrait } from './visor'
import { isEngineer } from '../server/codex.mjs'
import './agentPicker.css'

type Props = {
  agents: Agent[]
  current: Agent
  anchor: RefObject<HTMLButtonElement | null>
  chat?: boolean
  choose: (agent: Agent) => void
  close: () => void
}

export function AgentPicker({ agents, current, anchor, chat, choose, close }: Props) {
  const [query, search] = useState('')
  const panel = useRef<HTMLDivElement>(null)
  const rows = agents.filter((a) => (!chat || !isEngineer(a.id)) && matches(query, a.name, a.id, a.model))
  // Use the same search/keyboard routing as other pickers, but dock to the invoking
  // control. The dialog's top layer keeps the list out of clipped and scrolling panes.
  useEffect(() => {
    const pop = panel.current!.closest('dialog')!
    function position() {
      const button = anchor.current
      if (!button) return
      const box = button.getBoundingClientRect()
      const width = Math.min(
        innerWidth - 20,
        chat ? 386 : Math.min(416, Math.max(368, button.parentElement!.clientWidth)),
      )
      const above = box.top - 18
      const below = innerHeight - box.bottom - 18
      const up = below < 420 && above > below
      const height = Math.min(524, Math.max(240, up ? above : below), innerHeight - 20)
      const left = Math.max(
        10,
        Math.min(
          innerWidth - width - 10,
          chat ? box.left : button.parentElement!.getBoundingClientRect().left,
        ),
      )
      const top = Math.max(
        10,
        Math.min(innerHeight - height - 10, up ? box.top - height - 8 : box.bottom + 8),
      )
      Object.assign(pop.style, {
        top: top + 'px',
        left: left + 'px',
        width: width + 'px',
        height: height + 'px',
      })
    }
    position()
    window.addEventListener('resize', position)
    return () => window.removeEventListener('resize', position)
  }, [anchor, chat])
  return (
    <Modal
      title={chat ? '切换智能体 · 新会话' : '切换智能体'}
      variant="chooser agentPicker"
      initialRow={current.id}
      onClose={close}
    >
      <div className="tools" ref={panel}>
        <SearchBox value={query} change={search} hint="搜索智能体、ID 或模型" />
      </div>
      <div className="scroll list">
        {rows.map((agent) => {
          const selected = agent.id === current.id
          const showId = agent.name.toLowerCase() !== agent.id.toLowerCase()
          return (
            <button
              type="button"
              className="row"
              data-path={agent.id}
              key={agent.id}
              aria-current={selected}
              onClick={() => (selected ? close() : choose(agent))}
            >
              <span className="rosterIcon">
                <Portrait item={{ agent: agent.id }} agents={agents} />
              </span>
              <span className="crop fill">
                <strong className="crop">{agent.name}</strong>
                <small className="crop">
                  {showId ? '@' + agent.id + ' · ' : ''}
                  {agent.model || '默认模型'}
                </small>
              </span>
              {selected ? (
                <span className="rosterHere">
                  <Check size={14} />
                  当前
                </span>
              ) : (
                <CornerDownLeft size={16} />
              )}
            </button>
          )
        })}
        {!rows.length && <Empty>没有匹配的智能体</Empty>}
      </div>
      <div className="rosterHint">
        <span>{rows.length} 位智能体</span>
        <kbd>↑ ↓</kbd>选择<kbd>Enter</kbd>切换<kbd>Esc</kbd>取消
      </div>
    </Modal>
  )
}
