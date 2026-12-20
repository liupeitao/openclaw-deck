import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture } from './fixture.mjs'
import { Orders } from '../server/orders.mjs'

async function scenario() {
  const { b, log } = fixture()
  const { id, agent } = (await b.overview()).sessions[2]
  const messages = []
  const request = b.client.request
  b.client.request = async (method, p) => {
    if (method === 'chat.history') return { messages }
    if (method !== 'chat.send') return request(method, p)
    const runId = randomUUID()
    messages.push(
      { role: 'user', timestamp: Date.now(), content: p.message },
      { role: 'assistant', content: '回复 ' + p.message },
    )
    return { runId }
  }
  const send = async (text, kind = 'field') => b.handle('send', { id, text, kind, requestId: randomUUID() })
  return { b, agent, id, log, messages, send }
}
test('outbox matches the exact round, survives restart without copied bodies and guards reset sessions', async () => {
  const { b, id, agent, log, send } = await scenario()
  const first = await send('private-A')
  const second = await send('private-B', 'crew')
  for (const e of [first, second]) b.orders.event(id, e.run, 'final')
  b.orders.event(id, first.run, 'delta', 'old')
  const list = (await b.overview()).orders
  assert.deepEqual(
    list.map((r) => [r.ref, r.state, r.agent, r.kind]),
    [
      [second.ref, 'final', agent, 'crew'],
      [first.ref, 'final', agent, 'field'],
    ],
  )
  assert.equal((await b.handle('order', first)).answer, '回复 private-A')
  assert(!JSON.stringify(log).includes('private'))
  assert(!JSON.stringify(list).includes(b.sessions.get(id).key))
  b.orders = new Orders(log.slice().reverse())
  assert.equal(b.orders.list(b)[1].text, undefined)
  const restored = await b.handle('order', first)
  assert.equal(restored.turn.text, 'private-A')
  assert.equal(restored.answer, '回复 private-A')
  assert.equal(restored.state, 'replied')
  assert.equal(restored.session.id, id)
  b.sessions.get(id).sid = randomUUID()
  const reset = await b.handle('order', second)
  assert.match(reset.notice, /已重置/)
  assert.equal(reset.session, undefined)
  await assert.rejects(b.handle('order', { ref: 'invalid' }))
})
test('never attach an adjacent answer to an unresolved or ambiguous turn', async () => {
  const { b, messages, send } = await scenario()
  const r = await send('same')
  messages.splice(1)
  await send('different')
  const first = await b.handle('order', r)
  assert.equal(first.answer, undefined)
  await send('same')
  const ambiguous = await b.handle('order', r)
  assert.equal(ambiguous.turn, undefined)
  assert.equal(ambiguous.answer, undefined)
  assert.match(ambiguous.notice, /唯一/)
})
test('explicit failed, aborted and indeterminate results stay distinguishable', async () => {
  const { b, id, send, log } = await scenario()
  const err = await send('one')
  b.orders.event(id, err.run, 'error', '', 'no response')
  b.orders.event(id, err.run, 'final', 'too late')
  const stop = await send('two')
  b.orders.event(id, stop.run, 'aborted')
  const request = b.client.request
  b.client.request = async (method, p) => {
    if (method === 'chat.send') throw Error('timeout')
    return request(method, p)
  }
  await assert.rejects(send('keep draft'))
  assert.deepEqual(
    b.orders.list(b).map((r) => r.state),
    ['unknown', 'aborted', 'error'],
  )
  assert.equal(new Orders(log.slice().reverse()).list(b).length, 2)
  assert.equal((await b.handle('order', err)).error, 'no response')
})
test('an early final event must not turn a finished message back into an active run', async () => {
  const { b, id } = await scenario()
  const rpc = b.client.request
  b.client.request = async (method, p) => {
    if (method !== 'chat.send') return rpc(method, p)
    b.handlers.onEvent({
      event: 'chat',
      payload: {
        sessionKey: p.sessionKey,
        runId: p.idempotencyKey,
        state: 'final',
        message: { content: 'fast' },
      },
    })
    return { runId: p.idempotencyKey }
  }
  const r = await b.handle('send', { id, text: 'fast question', requestId: randomUUID() })
  assert.equal(b.orders.list(b)[0].state, 'replied')
  assert.equal((await b.handle('order', r)).answer, 'fast')
  assert.equal(b.sessions.get(id).run, undefined)
})
test('a live delta with a lost final can settle from the finished transcript', async () => {
  const { b, id, send } = await scenario()
  const r = await send('restore')
  b.orders.event(id, r.run, 'delta', 'partial')
  b.sessions.get(id).row.status = 'running'
  assert.equal((await b.handle('order', r)).state, 'active')
  b.sessions.get(id).row.status = 'done'
  const d = await b.handle('order', r)
  assert.equal(d.state, 'replied')
  assert.equal(d.answer, '回复 restore')
})

test('long command tails are searchable without bloating snapshots', async () => {
  const { b, send } = await scenario()
  const r = await send('a'.repeat(500) + 'Tail query')
  const [row] = b.orders.list(b)
  assert(row.long)
  assert.equal(row.text.length, 360)
  assert.deepEqual(await b.handle('orderMatches', { query: 'Tail Query' }), [r.ref])
  assert.equal((await b.handle('order', r)).text.length, 510)
})

test('a later occurrence of the same words cannot replace a turn outside the history window', async () => {
  const { b, send, messages } = await scenario()
  const r = await send('same')
  messages[0].timestamp += 3600000
  const d = await b.handle('order', r)
  assert.equal(d.turn, undefined)
  assert.equal(d.answer, undefined)
})
