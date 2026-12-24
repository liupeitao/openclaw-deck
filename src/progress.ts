import type { Live, Session } from './api'
import type { Order } from './orders'

export function sessionStatus(s: Session, event?: Live) {
  if (!event || (s.started && event.received && s.started > event.received)) return s.status
  if (event.state === 'sending' || event.state === 'delta') return 'running'
  if (event.state === 'final') return 'done'
  if (event.state === 'aborted' || event.state === 'error') return event.state
  return s.status
}

export type Mission = Order & { refs: string[]; prompts: string[] }

// Newest receipt links to the result. Steers share one run with the original
// prompt, but each receipt remains individually accessible in the order log.
export function missionTurns(orders: Order[]) {
  const turns = new Map<string, Mission>()
  for (const o of orders) {
    if (!o.run) continue
    const key = JSON.stringify([o.id, o.generation, o.run])
    const row = turns.get(key)
    if (!row) {
      turns.set(key, { ...o, refs: [o.ref], prompts: o.text ? [o.text] : [] })
      continue
    }
    row.refs.push(o.ref)
    if (o.text) row.prompts.push(o.text)
    row.at = Math.min(row.at, o.at)
    row.toolCount = Math.max(row.toolCount || 0, o.toolCount || 0)
    row.currentTool ||= o.currentTool
    if (!row.endedAt && o.endedAt) {
      row.endedAt = o.endedAt
      row.state = o.state
    } else if (!row.endedAt && o.state === 'active') row.state = 'active'
  }
  return [...turns.values()]
}
