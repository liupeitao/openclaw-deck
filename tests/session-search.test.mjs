import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ReadCache } from '../src/cache.ts'
import { pageKey, localTitles } from '../src/sessionSearch.ts'

const scope = { agent: 'nova', filter: '' }
const row = (id, title = 'Xiaoxi', updated = 1) => ({ agent: scope.agent, id, title, updated })
const put = (cache, sessions, extra = {}) =>
  cache.read(pageKey({ ...scope, offset: 0, search: '', ...extra }), async () => ({
    sessions,
    total: sessions.length,
    next: null,
  }))

test('local title matches can narrow across pages and never cross agents or filters', async () => {
  const cache = new ReadCache(8, 100000, 1000)
  await put(cache, [row('hidden')], { agent: 'nova-alt' })
  await put(cache, [row('archived')], { filter: 'archived' })
  await put(cache, [row('main'), { ...row('foreign'), agent: 'alt' }, row('old')])
  await put(cache, [row('next', '查询 xiaoxi 的进度', 2)], { offset: 100 })
  await put(cache, [row('main'), row('old', '改名', 3)], { search: 'x' })
  assert.deepEqual(
    localTitles(cache, scope, '  XiaO ').map((s) => s.id),
    ['next', 'main'],
  )
  assert.deepEqual(
    localTitles(cache, scope, '进度').map((s) => s.id),
    ['next'],
  )
  assert.deepEqual(localTitles(cache, scope, '  '), [])
  assert.deepEqual(
    localTitles(cache, scope, 'x', [row('main', '新标题')]).map((s) => s.id),
    ['next'],
  )
  cache.enable(false)
  assert.deepEqual(localTitles(cache, scope, 'x'), [])
})

test('searching cached titles does not renew their lifetime, and the open page is still usable', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100 })
  const cache = new ReadCache(5, 100000, 1000)
  const rows = Array.from({ length: 100 }, (_, i) => row(String(i), 'x', i))
  await put(cache, rows)
  await put(cache, [row('newest', 'x', 101)], { offset: 100 })
  t.mock.timers.tick(950)
  const results = localTitles(cache, scope, 'x')
  assert.equal(results.length, 100)
  assert.equal(results[0].id, 'newest')
  t.mock.timers.tick(50)
  assert.deepEqual(localTitles(cache, scope, 'x'), [])
  assert.equal(localTitles(cache, scope, 'x', rows).length, 100)
})
