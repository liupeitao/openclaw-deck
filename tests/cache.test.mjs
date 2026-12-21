import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ReadCache } from '../src/cache.ts'
import { fixture } from './fixture.mjs'
import { randomUUID } from 'node:crypto'

test('fresh and stale windows, LRU eviction and payload budget', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100 })
  const cache = new ReadCache(2, 128, 1000)
  return (async () => {
    await cache.read('one', async () => 1)
    await cache.read('two', async () => 2)
    assert.equal(cache.get('one', 100), 1)
    await cache.read('three', async () => 3)
    assert.equal(cache.peek('two'), undefined)
    t.mock.timers.tick(100)
    assert.equal(cache.get('one', 100), undefined)
    assert.equal(cache.peek('one').value, 1)
    t.mock.timers.tick(900)
    assert.equal(cache.peek('one'), undefined)
    await cache.read('large', async () => 'x'.repeat(160))
    assert.equal(cache.peek('large'), undefined)
  })()
})
test('concurrent requests join, manual refresh wins and old replies cannot restore cleared entries', async () => {
  const c = new ReadCache(3, 1024, 5000)
  const delayed = Promise.withResolvers()
  let calls = 0
  const load = () => {
    calls++
    return delayed.promise
  }
  const a = c.read('A', load, 200, 'v1')
  const b = c.read('A', load, 200, 'v1')
  assert.equal(calls, 1)
  await c.read('A', async () => 'new', 200, 'v2')
  delayed.resolve('old')
  await Promise.all([a, b])
  assert.equal(c.get('A', 200, 'v2'), 'new')
  assert.equal(c.get('A', 200, 'v1'), undefined)
  c.stale('A')
  await assert.rejects(
    c.read(
      'A',
      async () => {
        throw Error('offline')
      },
      200,
      'v2',
    ),
  )
  assert.equal(c.peek('A').value, 'new')
  assert.equal(c.get('A', 200, 'v2'), undefined)
  const p = c.read('A', async () => 'sensitive')
  c.enable(false)
  await p
  await c.read('B', async () => 'private')
  c.enable(true)
  assert.equal(c.peek('A'), undefined)
  assert.equal(c.peek('B'), undefined)
})
test('a replaced session cannot reuse the previous generation or an outstanding history request', async () => {
  const { b, sessions } = fixture()
  const s = (await b.overview()).sessions[0]
  assert.ok(s.generation && s.generation !== sessions[0].sessionId)
  const load = () => b.handle('history', { id: s.id, generation: s.generation })
  const req = b.client.request
  const gate = Promise.withResolvers()
  b.client.request = (m, p) => (m === 'chat.history' ? gate.promise : req(m, p))
  const early = load()
  sessions[0].sessionId = randomUUID()
  const replacement = (await b.overview()).sessions[0]
  assert.equal(s.id, replacement.id)
  assert.notEqual(s.generation, replacement.generation)
  gate.resolve({ messages: [] })
  await assert.rejects(early, /会话已切换/)
  await assert.rejects(load(), /会话已切换/)
})
