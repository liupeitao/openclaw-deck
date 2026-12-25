// The caller owns focus. In particular, chat shortcuts are scoped to the log, never the composer.
function readingTarget(event: KeyboardEvent) {
  const target = event.target
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    !(target instanceof HTMLElement) ||
    target.closest('input,textarea,select,video,audio,[contenteditable],[role="textbox"]')
  )
    return
  return target
}

export function scrollReading(event: KeyboardEvent, pane: HTMLElement) {
  const key = event.key.toLowerCase()
  if (event.shiftKey || !['j', 'k', 'd', 'u'].includes(key)) return false
  const target = readingTarget(event)
  if (!target) return false
  const down = key === 'j' || key === 'd'
  const code = target.closest('pre')
  let view = pane
  if (code && code.scrollHeight > code.clientHeight) {
    // At either end of a long code block, keep reading the surrounding page.
    const box = code.getBoundingClientRect()
    const frame = pane.getBoundingClientRect()
    if (
      box.bottom > frame.top &&
      box.top < frame.bottom &&
      (down ? code.scrollTop + code.clientHeight < code.scrollHeight - 1 : code.scrollTop > 0)
    )
      view = code
  }
  const half = Math.round(view.clientHeight / 2)
  const step =
    key === 'd' || key === 'u'
      ? half
      : Math.min(half, Math.round(3 * (parseFloat(getComputedStyle(view).lineHeight) || 28)))
  view.scrollBy(0, down ? step : -step)
  event.preventDefault()
  return true
}

export function readChat(event: KeyboardEvent, log: HTMLElement) {
  if (scrollReading(event, log)) return
  const key = event.key.toLowerCase()
  if (!['t', '[', ']'].includes(key)) return
  const target = readingTarget(event)
  if (!target) return
  const selector = 'details.trace,details.workGroup'
  const groups = [...log.querySelectorAll<HTMLDetailsElement>(selector)].filter(
    (g) => !g.closest('.workGroup:not([open]) .trace'),
  )
  if (!groups.length) return
  event.preventDefault()
  if (event.repeat) return
  if (key === 't' && event.shiftKey) {
    if (target.closest(selector)) log.focus({ preventScroll: true })
    for (const group of groups) group.open = false
    return
  }
  const frame = log.getBoundingClientRect()
  const middle = (frame.top + frame.bottom) / 2
  // Prefer the focused tool while it is still visible. After a scroll, use the
  // closest group to the reading position, not a stale focus far off screen.
  const focused = target.closest<HTMLDetailsElement>(selector)
  const box = focused?.getBoundingClientRect()
  const active = focused && box && box.bottom > frame.top && box.top < frame.bottom ? focused : null
  let group: HTMLDetailsElement | undefined
  if (active) {
    const shift = key === '[' ? -1 : key === ']' ? 1 : 0
    group = groups[groups.indexOf(active) + shift]
  } else if (key === '[') {
    group = groups.reverse().find((g) => g.getBoundingClientRect().top <= frame.bottom)
  } else if (key === ']') {
    group = groups.find((g) => g.getBoundingClientRect().bottom >= frame.top)
  } else {
    let best = Infinity
    for (const g of groups) {
      const rect = (g.querySelector('summary') || g).getBoundingClientRect()
      const distance = Math.max(0, rect.top - middle, middle - rect.bottom)
      if (distance < best) {
        best = distance
        group = g
      }
    }
  }
  const summary = group?.querySelector('summary')
  if (!group || !summary) return
  summary.focus({ preventScroll: true })
  if (key === 't') group.open = !group.open
  // Leave room for the tool output beneath its header.
  const top = summary.getBoundingClientRect().top - frame.top
  if (top < 0 || top > log.clientHeight * 0.45) log.scrollBy(0, top - Math.round(log.clientHeight * 0.18))
}
