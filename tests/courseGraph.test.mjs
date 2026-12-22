import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arms, graphIndex, citations, cluster } from '../src/courseGraph.ts'

function project() {
  const roots = [
    'src/main.ts',
    'alpha/shared.ts',
    'beta/shared.ts',
    'beta/next.ts',
    'other.ts',
    'src/main.test.ts',
  ]
  const files = roots.map((path) => ({
    path,
    imports: [],
    usedBy: [],
    symbols: [],
    lines: 20,
    type: 'module',
  }))
  const edge = (from, to, line) => {
    files[from].imports.push({ path: roots[to], line })
    files[to].usedBy.push(roots[from])
  }
  edge(0, 1, 1)
  edge(0, 2, 3)
  edge(1, 2, 2)
  edge(2, 3, 7)
  edge(3, 0, 9)
  edge(5, 2, 4)
  return graphIndex({ files, steps: [{ stage: '找入口', path: roots[0] }] })
}
test('shortest directed import route preserves source lines without crossing cycles', () => {
  const graph = project()
  assert.deepEqual(graph.route('beta/next.ts'), [
    { from: 'src/main.ts', line: 3, to: 'beta/shared.ts' },
    { from: 'beta/shared.ts', line: 7, to: 'beta/next.ts' },
  ])
  assert.deepEqual(graph.route('src/main.ts'), [])
  assert.deepEqual(graph.route('other.ts'), [])
  assert.deepEqual(graph.route('src/main.test.ts'), [])
  const [west, east] = arms(graph.byPath.get('beta/shared.ts'), 'links', graph)
  assert.deepEqual(
    west.map((t) => [t.at, t.line]),
    [
      ['src/main.ts', 3],
      ['alpha/shared.ts', 2],
      ['src/main.test.ts', 4],
    ],
  )
  assert.deepEqual(
    east.map((t) => [t.path, t.at, t.line]),
    [['beta/next.ts', 'beta/shared.ts', 7]],
  )
})
test('folder branches partition all sampled files, including repeated basenames', () => {
  const graph = project(),
    groups = cluster(graph, '')
  assert.equal(groups.length, 4)
  assert.equal(new Set(groups.flatMap((g) => g.items)).size, graph.report.files.length)
  assert.deepEqual(
    cluster(graph, 'alpha')[0].items.map((t) => t.path),
    ['alpha/shared.ts'],
  )
  assert.equal(cluster(graph, 'beta')[0].items.length, 2)
})
test('lecturer annotations require sampled relative files and in-range line numbers', () => {
  const pins = citations(
    [
      '[load](./src/main.ts#L3) — 入口',
      '[duplicate](src/main.ts#L3)',
      '[invalid](src/main.ts#L0) [out](src/main.ts#L21)',
      '[file](file:///src/main.ts#L5) [remote](https://elsewhere.test/#L4)',
      '[missing](shared.ts#L9) [traversal](../alpha/shared.ts#L9)',
      '[wrong](%zz#L1) ![image](beta/shared.ts#L3)',
      '~~~ts',
      '[example](beta/shared.ts#L3)',
      '~~~',
      '[sample](beta/%73hared.ts#L20) — 读取模块',
    ].join('\n'),
    project(),
  )
  assert.deepEqual(pins, [
    { path: 'src/main.ts', line: 3, label: 'load', note: '入口' },
    { path: 'beta/shared.ts', line: 20, label: 'sample', note: '读取模块' },
  ])
})
