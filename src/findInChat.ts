import { useState, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import type { Msg } from './api'

export const markOf = (m: Msg) => [m.role, m.seq ?? '', m.time ?? '', m.text.length].join('.')
export type SearchHit = { msg: Msg; index: number; term: string; occurrence: number }
type Place = {
  top: number
  tail: boolean
  question?: Msg
  focus: HTMLElement | null
  anchor?: HTMLElement
  offset: number
}

// Find the text in the rendered Markdown. This also handles inline formatting
// and highlighted code split across text nodes without modifying React's DOM.

export function matchRanges(row: HTMLElement, term: string) {
  const ranges: Range[] = []
  if (!term) return ranges
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  let text = ''
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement?.closest('.who, .codeTools, .bringMap, [aria-hidden=true]')) continue
    nodes.push(n as Text)
    text += n.nodeValue
  }
  const value = text.toLowerCase()
  let idx = 0,
    start = 0
  for (let at = value.indexOf(term); at >= 0; at = value.indexOf(term, at + term.length)) {
    while (idx < nodes.length && start + nodes[idx].length <= at) start += nodes[idx++].length
    if (!nodes[idx]) break
    const range = new Range()
    range.setStart(nodes[idx], at - start)
    while (idx < nodes.length && start + nodes[idx].length < at + term.length) start += nodes[idx++].length
    if (!nodes[idx]) break
    range.setEnd(nodes[idx], at + term.length - start)
    ranges.push(range)
  }
  return ranges
}

// CodeBlock loads syntax coloring asynchronously. Recreate ranges if the
// highlighted HTML replaces the original code text nodes during a search.
export function useSyntaxRevision(pane: RefObject<HTMLElement | null>, active: boolean) {
  const [revision, update] = useState(0)
  useLayoutEffect(() => {
    const root = pane.current
    if (!root || !active) return
    const observer = new MutationObserver((changes) => {
      if (changes.some(({ target }) => target instanceof Element && target.closest('pre')))
        update((n) => n + 1)
    })
    observer.observe(root, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [active, pane])
  return revision
}

export function paintHit(log: HTMLElement, row: HTMLElement, range?: Range) {
  row.dataset.searchHit = 'true'
  if (range && typeof Highlight !== 'undefined' && CSS.highlights) {
    const selected = new Highlight(range)
    selected.priority = 1
    CSS.highlights.set('deck-hit', selected)
  }
  function position() {
    const frame = log.getBoundingClientRect()
    const block = range?.startContainer.parentElement?.closest<HTMLElement>('pre,.mdTable')
    if (range && block) {
      const area = block.getBoundingClientRect()
      const rect = range.getBoundingClientRect()
      if (rect.left < area.left || rect.right > area.right) block.scrollLeft += rect.left - area.left - 20
      if (rect.top < area.top || rect.bottom > area.bottom) block.scrollTop += rect.top - area.top - 20
    }
    const box = range?.getClientRects()[0] || row.getBoundingClientRect()
    log.scrollTop += box.top - frame.top - Math.max(24, (log.clientHeight - box.height) * 0.43)
  }
  position()
  const next = requestAnimationFrame(position)
  return () => {
    cancelAnimationFrame(next)
    delete row.dataset.searchHit
    CSS.highlights?.delete('deck-hit')
  }
}

export function useMessageSearch({
  log,
  sticky,
  messages,
  turn,
  focusTurn,
  follow,
  expand,
}: {
  log: RefObject<HTMLDivElement | null>
  sticky: RefObject<boolean>
  messages: Msg[]
  turn: number | null
  focusTurn: (turn: number | null) => void
  follow: (on: boolean) => void
  expand: React.Dispatch<React.SetStateAction<number>>
}) {
  const [indexOpen, find] = useState(false)
  const [selected, select] = useState<SearchHit>()
  // A pending page may be prepended after Enter. Locate the same message
  // even when its original array index no longer points to it.
  const destination = useMemo(() => {
    if (!selected || messages[selected.index] === selected.msg) return selected
    let index = messages.indexOf(selected.msg)
    if (index < 0)
      index = messages.findIndex((m) => markOf(m) === markOf(selected.msg) && m.text === selected.msg.text)
    return index < 0 ? undefined : { ...selected, index }
  }, [selected, messages])
  const syntax = useSyntaxRevision(log, !!destination)
  const origin = useRef<Place | undefined>(undefined)
  const restore = useRef<Place | undefined>(undefined)
  function openIndex() {
    const pane = log.current
    if (!pane) return
    if (indexOpen) return cancelIndex()
    const top = pane.getBoundingClientRect().top
    const anchor = Array.from(pane.querySelectorAll<HTMLElement>('[data-mark]')).find(
      (el) => el.getBoundingClientRect().bottom >= top,
    )
    origin.current = {
      top: pane.scrollTop,
      tail: sticky.current && pane.scrollHeight - pane.clientHeight - pane.scrollTop < 2,
      question: turn == null ? undefined : messages.filter((m) => m.role === 'user')[turn],
      focus: document.activeElement as HTMLElement | null,
      anchor,
      offset: anchor ? anchor.getBoundingClientRect().top - top : 0,
    }
    sticky.current = false
    follow(false)
    select(undefined)
    find(true)
  }
  function jumpTo(result: SearchHit) {
    sticky.current = false
    follow(false)
    focusTurn(null)
    expand((n) => Math.max(n, messages.length - result.index + 6))
    select(result)
    origin.current = undefined
    find(false)
  }
  function cancelIndex(focus = true) {
    const saved = origin.current
    if (!saved) return
    const n =
      saved.question &&
      messages.filter((m) => m.role === 'user').findIndex((m) => markOf(m) === markOf(saved.question!))
    if (n != null && n >= 0) focusTurn(n)
    follow(saved.tail)
    sticky.current = saved.tail
    restore.current = { ...saved, focus: focus ? saved.focus : null }
    origin.current = undefined
    find(false)
  }
  useLayoutEffect(() => {
    const pane = log.current
    const saved = restore.current
    if (!pane || !saved) return
    restore.current = undefined
    pane.scrollTop = saved.tail ? pane.scrollHeight : saved.top
    if (saved.anchor && !saved.tail) {
      const row = saved.anchor.isConnected
        ? saved.anchor
        : pane.querySelector<HTMLElement>('[data-mark="' + saved.anchor.dataset.mark + '"]')
      if (row)
        pane.scrollTop += row.getBoundingClientRect().top - pane.getBoundingClientRect().top - saved.offset
    }
    saved.focus?.focus({ preventScroll: true })
  }, [indexOpen, log])

  useLayoutEffect(() => {
    const pane = log.current
    if (!pane || !destination) return
    pane.focus({ preventScroll: true })
    const row = pane.querySelector<HTMLElement>('[data-index="' + destination.index + '"]')
    if (!row) return
    const ranges = matchRanges(row, destination.term)
    return paintHit(pane, row, ranges[destination.occurrence] || ranges[0])
  }, [destination, log, syntax])
  useLayoutEffect(() => {
    if (!selected) return
    const clear = (event: Event) => {
      if (event instanceof KeyboardEvent && ['Control', 'Meta', 'Shift', 'Alt'].includes(event.key)) return
      select(undefined)
    }
    const actions = ['keydown', 'pointerdown', 'wheel', 'beforeinput', 'input', 'compositionstart']
    for (const action of actions) window.addEventListener(action, clear, { capture: true, passive: true })
    return () => {
      for (const action of actions) window.removeEventListener(action, clear, true)
    }
  }, [selected])

  return { indexOpen, openIndex, cancelIndex, jumpTo, destination }
}
