import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, readdir, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Library } from '../server/library.mjs'
import { Board } from '../server/board.mjs'
import { graphIndex } from '../src/courseGraph.ts'
import { GraphJobs } from '../server/codegraph.mjs'

test('CodeGraph resolves multi-line aliases and Python calls on the original authorized snapshot', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'deck-cg-test-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const root = join(home, 'Projects', 'study')
  await mkdir(join(root, 'src'), { recursive: true })
  const board = new Board({ library: new Library(home, '') })
  const project = {
    'src/main.ts': [
      'import {',
      '  compute as step,',
      '  idle',
      "} from './math.js'",
      'const doc = "import {wrong} from \'./trap\'"',
      'export const start = () => step(1)',
      'start()',
    ].join('\n'),
    'src/math.ts':
      "export function compute(n:number) { return n+1 }\nexport function idle(){return 'HIDDEN_VALUE'}",
    'src/trap.ts': 'export function wrong(){}',
    'src/observe.py': 'def collect():\n    return 42\n\ndef forecast():\n    return collect()',
    'src/credentials.ts': 'export function secretName(){}',
    'src/.hidden.ts': 'export function hiddenName(){}',
    'src/unparsed.sh': 'echo noop',
    'package.json': '{"main":"src/main.ts","scripts":{"postinstall":"exit 1"}}',
  }
  for (const [name, content] of Object.entries(project)) await writeFile(join(root, name), content)
  await symlink(join(root, 'src/.hidden.ts'), join(root, 'src/leak.ts'))
  const before = await readdir(root)
  const quick = await board.handle('academy', { path: root, enrich: true })
  assert.equal(quick.graph.state, 'pending')
  const graphId = quick.graph.id
  await assert.rejects(board.handle('academy', { path: home, graphId }))
  await assert.rejects(board.handle('academy', { path: root, graphId: 'missing' }))
  await writeFile(join(root, 'src/main.ts'), 'export function newVersion(){}')
  const result = await board.handle('academy', { path: root, graphId })
  assert.equal(result.graph.state, 'ready', result.graph.reason)
  assert.deepEqual(await readdir(root), before)
  assert.doesNotMatch(
    JSON.stringify(result),
    /HIDDEN_VALUE|secretName|hiddenName|leak.ts|newVersion|postinstall/,
  )
  assert.equal(result.graph.parsed, 4)
  assert.equal(result.graph.total, 5)
  const index = graphIndex(result),
    main = index.byPath.get('src/main.ts')
  assert.deepEqual(
    main.imports.map((i) => i.path),
    ['src/math.ts'],
  )
  assert.deepEqual(index.byPath.get('src/trap.ts').usedBy, [])
  const start = main.symbols.find((s) => s.name === 'start')
  assert.equal(start.kind, 'function')
  const [parents, children] = index.calls(main, start.id)
  assert.deepEqual(
    parents.map((edge) => [edge.label, edge.line]),
    [['文件顶层', 7]],
  )
  assert.deepEqual(
    children.map((edge) => [edge.label, edge.line, edge.path]),
    [['compute', 6, 'src/math.ts']],
  )
  const math = index.byPath.get('src/math.ts')
  assert.equal(index.connected(math.symbols.find((s) => s.name === 'idle').id), false)
  const back = index.calls(math, children[0].node)[0][0]
  assert.deepEqual([back.node, back.line, back.at], [start.id, 6, 'src/main.ts'])
  const python = index.byPath.get('src/observe.py')
  assert.equal(index.calls(python, python.symbols.find((s) => s.name === 'forecast').id)[1][0].line, 5)
  assert.equal(quick.graph.state, 'pending')
  const next = await board.handle('academy', { path: root, enrich: true })
  const updated = await board.handle('academy', { path: root, graphId: next.graph.id })
  assert.equal(graphIndex(updated).byPath.get('src/main.ts').symbols[0].name, 'newVersion')
})

test('fallback is explicit for docs and unsupported languages, job IDs are scoped to one board', async () => {
  const jobs = new GraphJobs()
  assert.equal(jobs.start('/docs', [], () => {}).state, 'fallback')
  const task = jobs.start('/demo', [{ path: 'demo.sh', lines: 1, content: 'echo test' }], () => {})
  await assert.rejects(new GraphJobs().take('/demo', task.id))
  assert.equal((await jobs.take('/demo', task.id)).graph.state, 'fallback')
})
