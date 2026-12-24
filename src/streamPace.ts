// Pace only what the open reader paints. Queueing, abort and completion
// continue to use the real gateway state, including in background sessions.
// The world and text share the renderer's frame budget. Only the mounted
// reader signals demand. A tool pause leaves the portrait free to animate.
let activeUntil = 0
export function prioritizeText() {
  activeUntil = performance.now() + 420
}
export function paintingText(now: number) {
  return now < activeUntil
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
export function revealEnd(text: string, count: number) {
  if (count >= text.length) return text.length
  if (count <= 0) return 0
  const part = graphemes.segment(text).containing(count - 1)
  return part ? part.index + part.segment.length : count
}

export function paintDuration(pending: number, final: boolean) {
  if (pending <= 1) return 0
  // Small packets should meet the next gateway tick. Larger bursts catch up
  // in bounded time instead of accumulating a fixed delay per character.
  return Math.min(final ? 128 : 240, 26 * Math.sqrt(pending))
}
