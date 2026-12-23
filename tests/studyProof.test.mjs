import { test } from 'node:test'
import assert from 'node:assert/strict'
import { affected, questions, evidence } from '../src/studyProof.ts'
const data = {
  path: '/apps/demo',
  steps: [{ path: 'app.ts' }],
  files: [
    { path: 'app.ts', imports: [{ path: 'mod.ts', line: 9 }], usedBy: ['test.ts'] },
    { path: 'mod.ts', imports: [], usedBy: ['app.ts'] },
    {
      path: 'test.ts',
      imports: [
        { path: 'app.ts', line: 1 },
        { path: 'mod.ts', line: 1 },
      ],
      usedBy: ['app.ts'],
    },
  ],
}
test('questions require an unambiguous edge and a valid distractor', () => {
  const quiz = questions(data)
  assert.equal(quiz.length, 1)
  assert.equal(quiz[0].to, 'mod.ts')
  assert.ok(quiz[0].choices.includes('test.ts'))
})
test('reverse change tracing stops after two levels, excludes absent files and handles cycles', () => {
  assert.deepEqual(
    affected(data, ['mod.ts', 'missing.ts']).map((r) => [r.path, r.depth]),
    [
      ['mod.ts', 0],
      ['app.ts', 1],
      ['test.ts', 2],
    ],
  )
})
test('V8 observations are limited to same-repository positive file URLs and deduplicated', () => {
  const hit = (name, count = 1) => ({ url: 'file:///apps/' + name, functions: [{ ranges: [{ count }] }] })
  assert.deepEqual(
    [
      ...evidence(data, {
        result: [
          hit('demo/app.ts'),
          hit('demo/app.ts'),
          hit('demo/mod.ts', 0),
          hit('demo2/test.ts'),
          hit('demo/missing.ts'),
        ],
      }),
    ],
    ['app.ts'],
  )
  assert.throws(() => evidence(data, { result: null }))
})
