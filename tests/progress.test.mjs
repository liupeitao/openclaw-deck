import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture } from './fixture.mjs'
import { missionTurns, sessionStatus } from '../src/progress.ts'

test('progress is per execution and generation, with the original start time and every receipt', () => {
  const root = {
    id: 'one',
    generation: 'old',
    run: 'a',
    ref: '1',
    at: 1,
    text: 'first',
    toolCount: 2,
    state: 'active',
  }
  const note = { ...root, ref: '2', at: 2, text: 'detail', state: 'accepted', toolCount: 0 }
  const rows = [
    { ...note, ref: '5', id: 'other' },
    { ...note, ref: '4', generation: 'new' },
    { ...note, ref: '3', run: 'b' },
    note,
    root,
    { ...root, ref: 'archived', run: undefined },
  ]
  const tasks = missionTurns(rows)
  assert.equal(tasks.length, 4)
  const task = tasks.at(-1)
  assert.deepEqual(task.refs, ['2', '1'])
  assert.deepEqual(task.prompts, ['detail', 'first'])
  assert.equal(task.at, 1)
  assert.equal(task.toolCount, 2)
  assert.equal(task.state, 'active')
  assert.equal(note.state, 'accepted')
})

test('terminal events take precedence over a stale list, without hiding a newer run', () => {
  const row = { status: 'running', started: 100 }
  assert.equal(sessionStatus(row, { state: 'final', received: 200 }), 'done')
  assert.equal(sessionStatus(row, { state: 'error', received: 200 }), 'error')
  assert.equal(sessionStatus(row, { state: 'aborted', received: 200 }), 'aborted')
  assert.equal(sessionStatus(row, { state: 'final', received: 50 }), 'running')
  assert.equal(sessionStatus({ status: 'done' }, { state: 'sending' }), 'running')
})

test('session title fallback is scoped, preserves real titles and does not change order search', async () => {
  const { b, sessions } = fixture()
  const s = sessions[1]
  s.displayName = '新建会话'
  const { id, generation, agent } = (await b.overview()).sessions[1]
  const rpc = b.client.request
  b.client.request = async (method, p) =>
    method === 'chat.send' ? { status: 'started', runId: p.idempotencyKey } : rpc(method, p)
  const send = async (text) => {
    const result = await b.handle('send', { id, generation, text, requestId: randomUUID() })
    b.handlers.onEvent({ event: 'chat', payload: { sessionKey: s.key, runId: result.run, state: 'final' } })
  }
  const title = async () =>
    (await b.handle('agentpage', { agent })).sessions.find((row) => row.id === id).title
  await send('first task')
  assert.equal(await title(), 'first task')
  await send('another task')
  assert.equal(await title(), 'another task')
  assert.equal((await b.overview()).orders[0].title, '新建会话')
  s.displayName = 'custom'
  assert.equal(await title(), 'custom')
  s.displayName = '新建会话'
  s.sessionId = randomUUID()
  assert.equal(await title(), '新建会话')
  await assert.rejects(send('stale'), /会话已切换/)
})

test('a completed run settles a steering receipt whose acknowledgement arrives after the final event', async () => {
  const { b, sessions } = fixture()
  const { id, generation } = (await b.overview()).sessions[1]
  const rpc = b.client.request
  const run = randomUUID()
  b.client.request = async (method, p) => {
    if (method !== 'chat.send') return rpc(method, p)
    if (p.queueMode)
      b.handlers.onEvent({
        event: 'chat',
        payload: {
          sessionKey: p.sessionKey,
          runId: run,
          state: 'final',
          message: { content: 'done' },
        },
      })
    return { status: p.queueMode ? 'accepted' : 'started', runId: run }
  }
  const send = (text, queueMode) =>
    b.handle('send', { id, generation, text, queueMode, requestId: randomUUID() })
  await send('first')
  await send('more', 'steer')
  const rows = b.orders.list(b)
  assert.equal(rows.length, 2)
  assert.ok(rows.every((o) => o.endedAt && o.state === 'replied'))
  assert.equal(b.sessions.get(id).key, sessions[1].key)
  assert.equal(b.runs.has(run), false)
})
