// Split only at blank lines between top-level blocks. Keep open fences and
// indented continuations together. Final messages always use the full GFM parser.
export function streamBlocks(text: string) {
  if (text.length < 1200 || /^ {0,3}(?:\[[^\n]+\]:|<\/?[a-zA-Z!])/m.test(text)) return [text]
  const blocks: string[] = []
  let start = 0,
    fence = '',
    blank = false
  let next = 0
  while (next < text.length) {
    const offset = next
    const end = text.indexOf('\n', offset)
    if (end < 0) break
    next = end + 1
    const line = text.slice(offset, end)
    if (fence) {
      if (/^ {0,3}(?:`{3,}|~{3,})\s*$/.test(line) && line.trim().startsWith(fence)) fence = ''
      continue
    }
    if (blank && offset - start >= 900 && /^[^\s>+*\-\d]/.test(line)) {
      blocks.push(text.slice(start, offset))
      start = offset
    }
    blank = !line.trim()
    const token = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    if (token) fence = token[1]
  }
  blocks.push(text.slice(start))
  return blocks
}
