import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, symlink, link } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Library } from '../server/library.mjs'
import { inspectRepo } from '../server/academy.mjs'

test('academy follows only verified library imports and exposes metadata, not content', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'deck-study-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const root = join(home, 'Projects', 'study'),
    lib = new Library(home, '')
  await mkdir(join(root, 'src'), { recursive: true })
  await mkdir(join(root, 'dist'))
  for (const [name, body] of Object.entries({
    'README.md': 'Hello',
    'package.json': '{"main":"src/start.ts"}',
    'src/start.ts': "// demo\nimport {go} from './go.js'\ngo()",
    'src/go.ts': "import './start';\nexport function go(){return 'HIDDEN_VALUE'}",
    'src/go.test.ts': "import './go'",
    'dist/large.ts': 'ignored',
    '.env': 'PRIVATE',
    'src/credentials.js': 'ignored',
    'src/none.ts': 'a'.repeat(220000),
  }))
    await writeFile(join(root, name), body)
  await symlink('/etc', join(root, 'external'))
  await link(join(root, '.env'), join(root, 'alias.js'))
  const report = await inspectRepo(lib, root)
  assert.equal(report.partial, true)
  assert.deepEqual(
    report.steps.map((s) => s.path),
    ['README.md', 'package.json', 'src/start.ts', 'src/go.ts', 'src/go.test.ts'],
  )
  assert.deepEqual(report.files.find((f) => f.path === 'src/start.ts').imports, [
    { path: 'src/go.ts', line: 2 },
  ])
  assert.doesNotMatch(JSON.stringify(report), /HIDDEN_VALUE|external|large.ts|credentials|alias.js|PRIVATE/)
  await assert.rejects(inspectRepo(lib, '/etc'))
  await assert.rejects(inspectRepo(lib, join(root, 'external')))
})
test('unusual repos still have a starting point', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'deck-study-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  await mkdir(join(home, 'Projects', 'specs'), { recursive: true })
  await writeFile(join(home, 'Projects', 'specs', 'example.py'), 'def test_ok(): pass')
  const data = await inspectRepo(new Library(home, ''), join(home, 'Projects'))
  assert.equal(data.steps.length, 1)
})
