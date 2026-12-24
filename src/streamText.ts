import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { paintDuration, prioritizeText, revealEnd } from './streamPace'
import type { Live } from './api'

// Board reconstructs the complete draft. Only readers of this session need
// intermediate text. Status, tool calls and terminal events stay in the app state.
type Draft = { run: string; text: string; received: number; frame?: number }
const drafts = new Map<string, Draft>()
const listeners = new Map<string, Set<() => void>>()
function drop(id: string) {
  const prior = drafts.get(id)
  if (prior?.frame != null) cancelAnimationFrame(prior.frame)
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
  if (listeners.has(id) && prior.frame == null) {
    prior.frame = requestAnimationFrame(() => {
      prior.frame = undefined
      listeners.get(id)?.forEach((fn) => fn())
    })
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

// Keep animation state local to one mounted reply. Changing session/run
// remounts this component, so old frames cannot write into another turn.
export function usePacedText(target: string, final: boolean, existing: boolean) {
  const [shown, show] = useState(() => (existing ? target : ''))
  const visible = useRef(shown)
  // Carry the clock between packets. Otherwise faster-than-frame arrivals
  // could endlessly restart the wait for the next visible character.
  const clock = useRef<number | null>(null)
  useLayoutEffect(() => {
    const from = visible.current
    if (target === from) return
    if (target && !document.hidden) prioritizeText()
    const duration = paintDuration(target.length - from.length, final)
    const publish = (next: string) => {
      if (next === visible.current) return
      visible.current = next
      show(next)
    }
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (!duration || !target.startsWith(from) || document.hidden || reduce.matches) {
      clock.current = null
      publish(target)
      return
    }
    const started = (clock.current ??= performance.now())
    const step = target.length > 12000 ? 38 : target.length > 4000 ? 25 : 14
    let frame = 0
    const finish = () => {
      cancelAnimationFrame(frame)
      clock.current = null
      publish(target)
    }
    function tick(now: number) {
      const elapsed = now - started
      if (elapsed >= duration) return finish()
      if (now - (clock.current ?? started) >= step) {
        const end = from.length + Math.floor(((target.length - from.length) * elapsed) / duration)
        publish(target.slice(0, revealEnd(target, end)))
        clock.current = now
      }
      frame = requestAnimationFrame(tick)
    }
    if (!from) publish(target.slice(0, revealEnd(target, 1)))
    frame = requestAnimationFrame(tick)
    document.addEventListener('visibilitychange', finish)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', finish)
    }
  }, [target, final])
  return shown
}
