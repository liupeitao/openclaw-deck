import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture } from './fixture.mjs'
import { Orders } from '../server/orders.mjs'

async function context(opts = {}) {
  const invoked = []
  const { b, sessions } = fixture({
    compactSession: async (...args) => {
      invoked.push(args)
      return { ok: true, compacted: true }
    },
    ...opts,
  })
  const { id, agent } = (await b.overview()).sessions[2]
  const compact = (extra = {}) =>
    b.handle('compact', { id, agent, confirm: true, requestId: randomUUID(), ...extra })
  return { b, invoked, id, agent, session: sessions[2], compact }
}
test('compaction requires confirmation, write scope and a current idle session owned by the recipient', async () => {
  const { compact, session, b, id, invoked } = await context()
  await assert.rejects(compact({ confirm: false }), /确认/)
  await assert.rejects(compact({ agent: 'other' }), /角色/)
  const sid = session.sessionId
  session.sessionId = randomUUID()
  await assert.rejects(compact(), /切换/)
  session.sessionId = sid
  for (const props of [
    { isBackground: true },
    { archived: true },
    { sendDisabledReason: 'read only' },
    { status: 'running' },
    { activeRunIds: ['busy'] },
    { hasActiveRun: true },
  ]) {
    const old = { ...session }
    Object.assign(session, props)
    await assert.rejects(compact(), /切换|忙碌/)
    for (const k of Object.keys(props)) session[k] = old[k]
  }
  assert.deepEqual(invoked, [])
  assert.equal(b.editingHistory.has(id), false)
  const ro = await context({ readonly: true })
  await assert.rejects(ro.compact(), /只读/)
  assert.deepEqual(ro.invoked, [])
  const payload = { requestId: randomUUID(), key: 'injected', maxLines: 1 }
  const results = await Promise.all([compact(payload), compact(payload)])
  assert.ok(results.every((r) => r.compacted))
  assert.deepEqual(invoked, [[session.key]])
})
test('overlapping compaction and messages are blocked and a failed request releases its lock', async () => {
  const barrier = Promise.withResolvers(),
    ready = Promise.withResolvers()
  const { compact, b, id } = await context({
    compactSession: () => {
      ready.resolve()
      return barrier.promise
    },
  })
  const first = compact()
  await ready.promise
  await assert.rejects(compact(), /忙碌/)
  await assert.rejects(b.handle('send', { id, text: 'later', requestId: randomUUID() }), /调整会话记录/)
  barrier.reject(Error('not available'))
  await assert.rejects(first, /not available/)
  assert.equal(b.editingHistory.size, 0)
  b.compactSession = async () => ({ ok: true, compacted: false, reason: 'empty' })
  assert.equal((await compact()).reason, 'empty')
})
test('mission tools and terminal signals only affect their own run and count each tool once', async () => {
  const orders = new Orders()
  const id = 'id',
    run = randomUUID()
  const row = orders.begin('send', { requestId: run, id, text: 'draft' }, { row: { agent: 'orbit' } })
  orders.accepted(row, run, 'draft')
  const snapshot = () => orders.list({ sessions: new Map() })[0]
  const read = { name: 'read', phase: 'running', id: 'r' }
  orders.tool('other', run, read)
  orders.tool(id, 'other', read)
  assert.equal(snapshot().toolCount, undefined)
  orders.tool(id, run, read)
  orders.tool(id, run, read)
  assert.equal(snapshot().toolCount, 1)
  assert.equal(snapshot().currentTool, 'read')
  orders.tool(id, run, { ...read, phase: 'done' })
  assert.equal(snapshot().currentTool, undefined)
  orders.event(id, run, 'final', 'yes')
  const done = snapshot()
  assert.ok(done.endedAt >= row.at)
  assert.equal(done.state, 'replied')
  orders.event(id, run, 'error', null, 'late')
  orders.tool(id, run, { ...read, id: 'extra' })
  assert.deepEqual(snapshot(), done)
})
test('pending chat sends also exclude compaction before the gateway returns a run id', async () => {
  const barrier = Promise.withResolvers(),
    ready = Promise.withResolvers()
  const { compact, b, id, invoked } = await context()
  const request = b.client.request
  b.client.request = (method, p) => {
    if (method !== 'chat.send') return request(method, p)
    ready.resolve()
    return barrier.promise
  }
  const send = b.handle('send', { id, text: 'later', requestId: randomUUID() })
  await ready.promise
  await assert.rejects(compact(), /忙碌/)
  assert.deepEqual(invoked, [])
  barrier.resolve({ runId: randomUUID() })
  await send
  assert.equal(b.sending.size, 0)
})

test('only a matching final permits fresh compaction checks before a delayed session refresh', async () => {
  const { compact, b, session, invoked } = await context()
  const runId = randomUUID()
  session.status = 'running'
  session.activeRunIds = [runId]
  await b.overview()
  const end = (run) =>
    b.handlers.onEvent({ event: 'chat', payload: { sessionKey: session.key, runId: run, state: 'final' } })
  end('different-run')
  await assert.rejects(compact(), /忙碌/)
  end(runId)
  await assert.rejects(compact(), /忙碌/)
  session.status = 'done'
  session.activeRunIds = [randomUUID()]
  await assert.rejects(compact(), /忙碌/)
  assert.equal(invoked.length, 0)
  session.activeRunIds = []
  assert.ok((await compact()).compacted)
  assert.deepEqual(invoked, [[session.key]])
})
