import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Bounties } from '../server/bounties.mjs'
import { normalizeFeed } from '../server/feed.mjs'

test('recent discovery uses push time, fixes project scope, paginates, de-duplicates and caches', async () => {
  const calls = []
  const request = async (url, params) => {
    assert.equal(params.method, 'GET')
    assert.equal(params.redirect, 'error')
    calls.push(url)
    if (url.pathname.endsWith('/user/repos'))
      return Response.json([
        { pushed_at: new Date().toISOString(), full_name: 'foo/bar' },
        { pushed_at: new Date(Date.now() - 31 * 86400000).toISOString(), full_name: 'foo/before' },
      ])
    assert.equal(url.searchParams.get('state'), 'open')
    if (url.pathname.endsWith('/issues'))
      return Response.json(
        Array.from({ length: url.searchParams.get('page') === '1' ? 50 : 1 }, () => ({
          number: 'I33',
          title: 'Question',
          body: 'notes',
        })),
      )
    return Response.json([{ number: 'I33', title: 'Change', body: 'review' }])
  }
  const driver = new Bounties({
    request,
    sources: [{ id: 'desk', kind: 'gitee', name: 'test', recent: true, hidden: 'PRIVATE_MARK' }],
  })
  assert.doesNotMatch(JSON.stringify(await driver.catalog()), /PRIVATE_MARK/)
  const arg = { id: 'desk', project: 'foo/bar' }
  await assert.rejects(driver.list(arg), /刷新/)
  const data = await driver.discover({ id: 'desk' })
  assert.deepEqual(data.projects, ['foo/bar'])
  await assert.rejects(driver.list({ ...arg, project: 'foo/before' }), /刷新/)
  const [a, b] = await Promise.all([driver.list(arg), driver.list(arg)])
  assert.equal(calls.length, 4)
  assert.deepEqual(a, b)
  assert.equal(a.items.length, 2)
  assert.equal(a.items[0].body, undefined)
  assert.equal((await driver.detail({ ...arg, key: a.items[1].key })).body, 'review')
  await driver.list(arg)
  assert.equal(calls.length, 4)
  await assert.rejects(driver.detail({ ...arg, project: 'other', key: a.items[0].key }))
})
test('failed sources keep previous data and do not expose credentials', async () => {
  let offline = false
  const service = new Bounties({
    sources: [{ id: 'm', name: 'Mirror', kind: 'gitlab', project: 'team/sub/repo' }],
    request: async (url) => {
      assert.match(url.pathname, /team%2Fsub%2Frepo/)
      if (offline) throw Error('private data')
      if (url.pathname.endsWith('issues')) return new Response('', { status: 403 })
      return Response.json([{ iid: 4, title: 'Update', description: '## Summary', state: 'opened' }])
    },
  })
  const page = await service.list({ id: 'm' })
  assert.match(page.warning, /权限/)
  assert.equal(page.items[0].kind, 'pr')
  offline = true
  const stale = await service.list({ id: 'm', fresh: true })
  assert.ok(stale.stale)
  assert.doesNotMatch(stale.warning, /private/)
  assert.deepEqual(page.items, stale.items)
})
test('JSON driver maps custom fields, strips unsafe links and excludes closed items', () => {
  const data = {
    result: {
      rows: [
        { uid: 'D-4', name: 'Open', url: 'javascript:alert(1)' },
        { uid: 5, name: 'Skip', state: 'closed' },
      ],
    },
  }
  const { items } = normalizeFeed(data, { list: 'result.rows', fields: { number: 'uid' } })
  assert.equal(items.length, 1)
  assert.equal(items[0].url, '')
  assert.throws(() => normalizeFeed({ items: [{ x: 1 }] }))
})
