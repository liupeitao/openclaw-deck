// Loaded only by codegraph.mjs. No CLI, shell, project config or post-install scripts.
const { mkdir, writeFile } = require('node:fs/promises')
const { dirname, isAbsolute } = require('node:path')
const declarations = new Set([
  'class',
  'struct',
  'interface',
  'trait',
  'protocol',
  'function',
  'method',
  'variable',
  'constant',
  'enum',
  'type_alias',
  'component',
  'union',
  'namespace',
])
const priority = (node) => (['constant', 'variable'].includes(node.kind) ? 2 : node.isExported ? 0 : 1)

async function run(sources) {
  const { CodeGraph, loadGrammarsForLanguages, detectLanguage } = require('@colbymchenry/codegraph')
  const files = new Map()
  for (const { path, content, lines } of sources) {
    if (isAbsolute(path) || path.split(/[\\/]/).some((s) => !s || s.startsWith('.'))) throw Error('path')
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, content, { mode: 0o600, flag: 'wx' })
    files.set(path, { path, lines, symbols: [], imports: new Map() })
  }
  const graph = await CodeGraph.init(process.cwd(), { index: false })
  try {
    const paths = [...files.keys()]
    await loadGrammarsForLanguages(sources.map(({ path, content }) => detectLanguage(path, content)))
    await graph.indexFiles(paths)
    graph.resolveReferences()
    // Project only names and source coordinates. No text, docstrings, signatures or SDK objects leave here.
    const nodes = graph.getNodesInFiles(paths)
    const byId = new Map()
    const ids = new Map()
    const calls = []
    const parsed = []
    let limited = false,
      symbolCount = 0,
      serial = 0
    for (const node of nodes) {
      const file = files.get(node.filePath)
      if (!file || node.language === 'unknown') continue
      byId.set(node.id, node)
      if (node.kind === 'file') {
        file.top = ++serial
        ids.set(node.id, file.top)
        parsed.push(file)
      }
    }
    if (!parsed.length) return { state: 'fallback', reason: '未识别到支持的源码' }
    for (const node of nodes.sort((a, b) => priority(a) - priority(b))) {
      const file = files.get(node.filePath)
      if (
        !file?.top ||
        !declarations.has(node.kind) ||
        !node.name ||
        node.name.length > 150 ||
        node.startLine < 1 ||
        node.startLine > file.lines
      )
        continue
      if (file.symbols.length >= 180 || symbolCount >= 24000) {
        limited = true
        continue
      }
      ids.set(node.id, ++serial)
      symbolCount++
      file.symbols.push({ id: serial, name: node.name, kind: node.kind, line: node.startLine })
    }
    const seen = new Set()
    for (const edge of graph.getOutgoingEdgesFrom([...byId.keys()], ['calls', 'imports'])) {
      const a = byId.get(edge.source),
        b = byId.get(edge.target)
      if (!a || !b || !Number.isInteger(edge.line)) continue
      const from = files.get(a.filePath),
        to = files.get(b.filePath)
      if (!from.top || !to.top || edge.line < 1 || edge.line > from.lines) continue
      if (edge.kind === 'imports') {
        if (from === to) continue
        if (!from.imports.has(to.path)) {
          if (from.imports.size >= 180) {
            limited = true
            continue
          }
          from.imports.set(to.path, { path: to.path, line: edge.line })
        }
        const item = from.imports.get(to.path)
        item.line = Math.min(item.line, edge.line)
        if (b.kind !== 'file' && declarations.has(b.kind) && b.name.length <= 120) {
          item.names ||= []
          if (!item.names.includes(b.name) && item.names.length < 6) item.names.push(b.name)
        }
      } else {
        const source = ids.get(a.id),
          target = ids.get(b.id)
        if (!source || !target || b.kind === 'file' || (edge.metadata?.confidence ?? 1) < 0.75) continue
        const key = [source, target, edge.line].join('/')
        if (seen.has(key)) continue
        if (calls.length >= 24000) {
          limited = true
          continue
        }
        seen.add(key)
        calls.push({ from: source, to: target, line: edge.line })
      }
    }
    for (const file of parsed) {
      file.imports = [...file.imports.values()].sort((a, b) => a.line - b.line)
      file.symbols.sort((a, b) => a.line - b.line)
    }
    return { state: 'ready', parsed, total: sources.length, calls, limited }
  } finally {
    graph.close()
  }
}
process.once('message', async (sources) => {
  const result = await run(sources).catch((err) => ({
    state: 'fallback',
    reason:
      err.code === 'MODULE_NOT_FOUND' || err.message.includes('platform bundle')
        ? '缺少 CodeGraph 依赖'
        : '索引未完成',
  }))
  if (process.connected) process.send(result, () => process.exit(0))
})
