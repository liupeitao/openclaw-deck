const ext =
  '(?:mdx?|markdown|txt|log|html?|json[l5]?|toml|xml|ya?ml|csv|tsv|tsx?|[cm]?jsx?|png|jpe?g|gif|webp|avif|pdf|py|rs|go|sh|css|scss|less|zig|java|cpp|h|c|hpp|kt|sql|vue|svelte|rb|php|swift|dart|gd|tscn|lua|tex|ini|svg|rtf|ipynb|docx?|pptx?|xlsx?|od[tsp]|mp3|wav|ogg|m4a|mp4|webm|mov)'
const suffix = '(?:#L\\d+(?:-L?\\d+)?|:\\d+(?::\\d+)?)?'
const bare = new RegExp(
  '(^|[\\s\\[\\](){},，。；：、"\\x27《（【:])(?:MEDIA:(?!//))?((?:file://(?:localhost)?/|media://(?:inbound|outbound)/|sandbox:/|~/|\\./|/)?(?:[\\p{L}\\p{M}\\p{N}_.@%+~-]+/)*[\\p{L}\\p{M}\\p{N}_.@%+~-]+\\.' +
    ext +
    suffix +
    ')(?=$|[\\s,.;:\\]\\)\\}"\\x27，。；：、》）】！])',
  'giu',
)
export const inlineFile = new RegExp(
  '^(?:MEDIA:(?!//))?(?:file://(?:localhost)?/|media://(?:inbound|outbound)/|sandbox:/|~/|\\./|/)?[^\\r\\n\\x00<>|]+\\.' +
    ext +
    suffix +
    '$',
  'iu',
)
// CommonMark treats an unescaped space in a link destination as plain text.
// Recover only links with a recognizable local file suffix, outside code spans.
const spaced = /!?\[([^\[\]\n]{1,250})\]\(([^<>\n()]{1,2048})\)/gu
export function outputPaths(text: string) {
  const paths: string[] = []
  for (const m of text.matchAll(bare)) {
    if (paths.length >= 10) break
    paths.push(m[2])
  }
  return paths
}
type Node = { type: string; value?: string; url?: string; children?: Node[] }
// Transform text nodes once, including table cells and lists. Never nest links.
export function fileLinks() {
  function walk(node: Node) {
    if (
      !node.children ||
      ['link', 'linkReference', 'image', 'code', 'inlineCode', 'html'].includes(node.type)
    )
      return
    const next: Node[] = []
    for (const child of node.children) {
      if (child.type !== 'text' || !child.value) {
        walk(child)
        next.push(child)
        continue
      }
      function plain(s: string) {
        let i = 0
        for (const m of s.matchAll(bare)) {
          const before = m.index! + m[1].length
          if (i < before) next.push({ type: 'text', value: s.slice(i, before) })
          next.push({ type: 'link', url: m[2], children: [{ type: 'text', value: m[2] }] })
          i = m.index! + m[0].length
        }
        if (i < s.length) next.push({ type: 'text', value: s.slice(i) })
      }
      let at = 0
      for (const m of child.value.matchAll(spaced)) {
        const url = m[2].trim()
        if (!url.includes(' ') || !inlineFile.test(url) || /^(?!file:|sandbox:|media:)[a-z]+:/i.test(url))
          continue
        plain(child.value.slice(at, m.index))
        next.push({ type: 'link', url, children: [{ type: 'text', value: m[1] }] })
        at = m.index! + m[0].length
      }
      plain(child.value.slice(at))
    }
    node.children = next
  }
  return walk
}
export function parseRef(raw: string) {
  let path = raw.trim().replace(/^MEDIA:(?!\/\/)\s*/i, '')
  const loc = path.match(/(?:#L(\d+)(?:-L?\d+)?|:(\d+)(?::\d+)?)$/i)
  if (loc) path = path.slice(0, loc.index)
  path = path.split(/[?#]/)[0]
  try {
    path = decodeURIComponent(path)
  } catch {}
  return { path, line: Number(loc?.[1] || loc?.[2]) || 0 }
}

// Keep path context local to the reply that supplied the clicked name.
export function fileHints(paths: string[]) {
  return [...new Set(paths.filter((p) => p.includes('/')).map((p) => parseRef(p).path))].slice(0, 12)
}

export function attachments(text: string) {
  const files = new Set<string>()
  // Parse explicit link targets first so their visible labels don't become phantom attachments.
  const plain = text.replace(/!?\[[^\]\n]*\]\(<?([^<>\n()]+)>?\)/g, (_, path: string) => {
    if (inlineFile.test(path) && !/^(?!file:|sandbox:|media:)[a-z]+:|^\/\//i.test(path)) files.add(path)
    return ' '
  })
  for (const file of outputPaths(plain.replaceAll('`', ' '))) files.add(file)
  return Array.from(files)
}
