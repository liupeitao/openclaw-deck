import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { serve } from '../server/http.mjs'
test('local only, one-time bootstrap, deny unauthorized and cross-origin requests', async (t) => {
  const app = await serve({ board: fixture().b, port: 0, root: import.meta.dirname + '/../dist' })
  t.after(() => app.close())
  const { origin, hash } = new URL(app.url)
  const post = (path, b = {}, headers = {}) =>
    fetch(origin + '/api/' + path, {
      method: 'POST',
      headers: { origin, 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(b),
    })
  assert.equal((await post('snapshot')).status, 401)
  const auth = await post('auth', { code: hash.slice(1) })
  const authorization = 'Bearer ' + (await auth.json()).ticket
  assert.equal((await post('auth', { code: hash.slice(1) })).status, 401)
  assert.equal((await post('snapshot', {}, { authorization })).status, 200)
  assert.equal((await post('snapshot', {}, { authorization, origin: 'https://example.test' })).status, 403)
  assert.equal((await fetch(origin + '/server/main.mjs')).status, 404)
  assert.equal((await fetch(origin + '/.local/audit.jsonl')).status, 404)
  assert.equal((await post('request', { method: 'config.get' }, { authorization })).status, 400)
})

test('only content-hashed assets can persist in browser cache', async (t) => {
  const app = await serve({ board: fixture().b, port: 0, root: import.meta.dirname + '/../dist' })
  t.after(() => app.close())
  const { origin } = new URL(app.url)
  const index = await fetch(origin + '/')
  assert.equal(index.headers.get('Cache-Control'), 'no-store')
  const asset = (await index.text()).match(/src="(\/assets\/index-[^"]+\.js)"/)[1]
  const bundle = await fetch(origin + asset)
  assert.equal(bundle.status, 200)
  assert.match(bundle.headers.get('Cache-Control'), /private, .*immutable/)
  assert.equal((await fetch(origin + '/claw.svg')).headers.get('Cache-Control'), 'no-store')
  assert.equal(
    (await fetch(origin + '/api/history', { method: 'POST' })).headers.get('Cache-Control'),
    'no-store',
  )
})
