import { test } from 'node:test'
import assert from 'node:assert/strict'
import { streamBlocks } from '../src/streamMarkdown.ts'
import { pageKey } from '../src/sessionSearch.ts'
import { lists, expireLists, clearReads } from '../src/cache.ts'
import { fixture } from './fixture.mjs'

test('incremental Markdown keeps completed blocks, code fences and reference definitions intact', () => {
  const para = '## 阶段\n\n完成 **测试** 与 [清单](report.md)\n\n'
  const code = '~~~js\n' + 'const n = 1\n\n'.repeat(250) + '~~~\n\n'
  const text = para.repeat(80) + code + para.repeat(50)
  const blocks = streamBlocks(text)
  assert.ok(blocks.length > 2)
  assert.equal(blocks.join(''), text)
  assert.ok(blocks.some((s) => s.includes(code)))
  const extended = streamBlocks(text + para.repeat(32))
  assert.deepEqual(extended.slice(0, blocks.length - 1), blocks.slice(0, -1))
  const ref = text + '[id]: https://example.com'
  assert.deepEqual(streamBlocks(ref), [ref])
  const single = '字'.repeat(65000)
  assert.deepEqual(streamBlocks(single), [single])
})

test('gateway completion expires the matching agent and inventory, including secondary pages', async () => {
  clearReads()
  const key = (agent, offset = 0) => pageKey({ agent, filter: 'direct', search: 'ab', offset })
  const keys = [key('a'), key('a', 100), key('ab'), 'arsenal:11:x', 'arsenal:111:x', 'skills:a']
  for (const k of keys) await lists.read(k, async () => k)
  await lists.read(key('a'), async () => assert.fail(), 10000)
  assert.deepEqual(lists.stats, { hits: 1, reads: 7 })
  expireLists('a', '11')
  for (const k of keys)
    assert.equal(lists.get(k, 10000), [key('a'), key('a', 100), 'arsenal:11:x'].includes(k) ? undefined : k)
  clearReads()
  assert.deepEqual(lists.stats, { hits: 0, reads: 0 })
})

test('startup requests sessions and schedules separately, then preserves full snapshot compatibility', async () => {
  const { b, calls, sessions } = fixture()
  const core = await b.handle('snapshot', { part: 'core' })
  assert.ok(core.agents.length && core.sessions.length)
  assert.equal(core.jobs, undefined)
  const before = calls.length
  const cron = await b.handle('snapshot', { part: 'jobs' })
  assert.equal(calls.length - before, 1)
  assert.ok(cron.jobs.length)
  assert.equal(cron.sessions, undefined)
  const full = await b.handle('snapshot', {})
  assert.equal(full.jobs.length, cron.jobs.length)
  assert.equal(full.sessions.length, core.sessions.length)
  const changes = []
  b.emit = (name, change) => {
    if (name === 'change') changes.push(change)
  }
  b.handlers.onEvent({
    event: 'chat',
    payload: { sessionKey: sessions[1].key, state: 'final', runId: 'other' },
  })
  b.handlers.onEvent({ event: 'sessions.changed', payload: { sessionKey: sessions[0].key } })
  b.handlers.onEvent({ event: 'cron' })
  assert.deepEqual(changes, [
    { agent: core.sessions[1].agent, id: core.sessions[1].id },
    { agent: core.sessions[0].agent, id: core.sessions[0].id },
    { jobs: true },
  ])
})
