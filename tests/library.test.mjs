import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, link, symlink, writeFile, truncate } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fixture } from './fixture.mjs'
import { Library } from '../server/library.mjs'

async function create() {
  const home = await mkdtemp(join(tmpdir(), 'deck-lib-test-'))
  const project = join(home, 'Projects', '潮汐')
  await mkdir(join(project, 'docs'), { recursive: true })
  await writeFile(join(project, 'project.godot'), '')
  await writeFile(join(project, 'docs', '周 报.md'), '# 数据')
  const library = new Library(home, '')
  return { home, project, library }
}
test('local enumeration recognizes projects, pages and searches by name without a gateway', async () => {
  const { project, library } = await create()
  const { b, calls } = fixture({ library })
  b.handlers.onClose()
  assert.deepEqual(
    (await b.handle('browse', {})).items.map((e) => e.name),
    ['Projects'],
  )
  assert.equal((await b.handle('projects', {})).items[0].path, project)
  await Promise.all(Array.from({ length: 121 }, (_, i) => writeFile(join(project, i + '.txt'), 'test')))
  const page = await b.handle('browse', { path: project })
  assert.equal(page.next, 120)
  assert.equal((await b.handle('browse', { path: project, offset: page.next })).items.length, 3)
  const result = await b.handle('browse', { path: project, search: '周 报' })
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].sub, 'docs')
  assert.equal((await b.handle('local', { path: result.items[0].path })).content, '# 数据')
  await assert.rejects(b.handle('locate', { path: project, dir: true }))
  assert.ok((await b.handle('resources', {})).host.ram > 0)
  assert.ok(!calls.some(([m]) => m === 'chat.send' || m === 'sessions.files.get'))
})
test('absolute and project relative paths in chat resolve only under allowed roots', async () => {
  const { project, library } = await create()
  const { b, calls } = fixture({ library })
  const {
    sessions: [{ id }],
  } = await b.overview()
  for (const path of [
    '~/Projects/潮汐/docs/周 报.md',
    'file://' + project + '/docs/周 报.md',
    project + '/docs/周 报.md',
    'docs/周 报.md',
    './docs/周 报.md',
  ]) {
    const file = await b.handle('preview', { id, base: project, path })
    assert.equal(file.content, '# 数据')
  }
  await assert.rejects(b.handle('preview', { id, base: project, path: '../README.md' }))
  await assert.rejects(b.handle('preview', { id, path: 'file://another-machine/public.md' }))
  assert.ok(!calls.some(([m]) => m === 'sessions.files.get' || m === 'chat.send'))
})
test('hidden paths, secret names, symlinks, hardlinks, oversized files and traversal', async () => {
  const { home, project, library } = await create()
  const outside = join(home, 'outside.txt')
  await writeFile(outside, 'private')
  await symlink(outside, join(project, 'sym.txt'))
  await symlink(home, join(project, 'jump'))
  await link(outside, join(project, 'hard.txt'))
  for (const name of [
    '.env',
    'api-key.json',
    'private.pem',
    'keep.p12',
    'passwords.txt',
    'secrets.json',
    'vault.db',
  ]) {
    await writeFile(join(project, name), 'test')
    await assert.rejects(library.read(join(project, name)))
  }
  for (const path of [
    outside,
    project + '/../../outside.txt',
    project + '/jump/outside.txt',
    project + '/hard.txt',
    project + '/sym.txt',
    '//share/readme',
    'https://foo.invalid/abc',
  ]) {
    await assert.rejects(library.read(path))
  }
  assert.deepEqual(
    (await library.list({ path: project })).items.map((i) => i.name),
    ['docs', 'project.godot'],
  )
  await assert.rejects(library.list({ path: project + '/jump' }))
  const large = join(project, 'large.pdf')
  await writeFile(large, '')
  await truncate(large, 13 * 1024 * 1024)
  const r = await library.read(large)
  assert.ok(r.notice)
  assert.equal(r.content, '')
})
