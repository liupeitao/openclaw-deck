import { useCallback, useSyncExternalStore } from 'react'
import type { Live } from './api'

// Gateway deltas contain the complete draft. Only readers of this session need
// intermediate text. Status, tool calls and terminal events stay in the app state.
type Draft = { run: string; text: string; received: number; timer?: number }
const drafts = new Map<string, Draft>()
const listeners = new Map<string, Set<() => void>>()
function drop(id: string) {
  const prior = drafts.get(id)
  if (prior?.timer != null) window.clearTimeout(prior.timer)
  drafts.delete(id)
}
export function updateDraft(evt: Live) {
  const { id, run, state, text } = evt
  const prior = drafts.get(id)
  if (state === 'note' || state === 'tool' || (state === 'sending' && run === prior?.run)) return false
  if (state !== 'delta' || !prior || prior.run !== run) {
    drop(id)
    if (state === 'delta') drafts.set(id, { run, text, received: Date.now() })
    return false
  }
  prior.received = Date.now()
  if (prior.text === text) return true
  prior.text = text
  if (listeners.has(id) && prior.timer == null) {
    prior.timer = window.setTimeout(
      () => {
        prior.timer = undefined
        listeners.get(id)?.forEach((fn) => fn())
      },
      text.length > 4000 ? 72 : 35,
    )
  }
  return true
}
export function sweepDrafts(live: Record<string, Live>) {
  // Match the lifetime of the parent status entry, even for long tool pauses.
  for (const [id, d] of drafts) if (!live[id] || live[id].run !== d.run) drop(id)
}
export function lastUpdate(evt: Live) {
  const draft = drafts.get(evt.id)
  return draft && draft.run === evt.run ? draft.received : evt.received || 0
}
export function useStreamText(evt?: Live) {
  const id = evt?.state === 'delta' ? evt.id : undefined
  const subscribe = useCallback(
    (fn: () => void) => {
      if (!id) return () => {}
      const bucket = listeners.get(id) || new Set<() => void>()
      bucket.add(fn)
      listeners.set(id, bucket)
      return () => {
        bucket.delete(fn)
        if (!bucket.size) listeners.delete(id)
      }
    },
    [id],
  )
  return useSyncExternalStore(subscribe, () => {
    const draft = id ? drafts.get(id) : undefined
    return draft && draft.run === evt?.run ? draft.text : evt?.text || ''
  })
}
