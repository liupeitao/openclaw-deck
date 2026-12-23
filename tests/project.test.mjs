import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, readFile, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { Library } from '../server/library.mjs'
import { inspectProject } from '../server/project.mjs'

test('Git history is bounded, literal, local and read-only including linked trees', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'deck-repo-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const root = join(home, 'Projects', '资料库'),
    path = join(root, 'src'),
    tree = join(home, 'Projects', 'side')
  await mkdir(path, { recursive: true })
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=Deck', '-c', 'user.email=deck@example.test', ...args], {
      cwd: root,
      env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1' },
    })
  git('init', '-q', '-b', 'main')
  git('remote', 'add', 'origin', 'git@gitee.com:unit/example.git')
  const library = new Library(home, '')
  const read = (opts = {}) => inspectProject(library, { path, ...opts })
  assert.deepEqual((await read()).log, [])
  const file = 'src/你好 [main].md'
  await writeFile(join(root, file), 'one\n')
  await writeFile(join(root, '.env'), 'placeholder')
  git('add', '.')
  git('commit', '-qm', 'first')
  git('worktree', 'add', '-q', '-b', 'feature', tree)
  await writeFile(join(root, file), 'two\n')
  git('commit', '-qam', 'second')
  await writeFile(join(root, file), 'wip\n')
  const index = await readFile(join(root, '.git/index'))
  const data = await read()
  assert.equal(data.project, 'unit/example')
  assert.equal(data.branch, 'main')
  assert.equal(data.changed[0].name, file)
  assert.equal(data.trees.length, 2)
  assert.equal((await read({ path: tree })).branch, 'feature')
  const to = data.head,
    from = data.log[1].id
  const diff = await read({ from, to, file })
  assert.match(diff.patch, /\+two/)
  assert.doesNotMatch(diff.patch, /wip/)
  assert.equal((await read({ to: from })).omitted, 1)
  await assert.rejects(read({ from: '--help', to }))
  await assert.rejects(read({ to, file: '.env' }))
  await assert.rejects(read({ to, head: from }))
  await assert.rejects(read({ path: home }))
  assert.deepEqual(await readFile(join(root, '.git/index')), index)
  git('remote', 'set-url', 'origin', 'https://user@example.test/team/repo.git')
  assert.equal((await read()).project, undefined)
  git('config', 'filter.example.clean', 'false')
  await assert.rejects(read(), /外部/)
  const link = join(home, 'Projects', 'alias')
  await mkdir(link)
  await symlink(join(root, '.git'), join(link, '.git'))
  await assert.rejects(read({ path: link }))
})
