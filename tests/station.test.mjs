import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'

test('standby agents keep history but cannot be sent work, even over direct requests', async () => {
  const { b, sessions, calls } = fixture()
  sessions[0].agentId = 'clawdex'
  const row = (await b.overview()).sessions[0]
  assert.equal(row.readOnly, true)
  await b.handle('history', { id: row.id })
  for (const action of ['send', 'relay', 'create']) {
    await assert.rejects(
      b.handle(action, { id: row.id, agent: 'clawdex', text: 'pause', requestId: randomUUID() }),
      /待机/,
    )
  }
  assert.ok(!calls.some(([m]) => ['sessions.create', 'chat.send'].includes(m)))
})
test('approval decisions are expiring, single-use, revalidated and audited without the body', async () => {
  const { b, log } = fixture()
  let entries = [
    {
      id: randomUUID(),
      request: { command: 'echo sample-item', agentId: 'ken', cwd: '/tmp' },
      expiresAtMs: Date.now() + 10000,
    },
  ]
  const resolved = []
  b.approval = {
    request: async (m, p) => {
      if (m === 'exec.approval.list') return entries
      assert.equal(m, 'exec.approval.resolve')
      resolved.push(p)
      entries = []
      return { ok: true }
    },
  }
  const call = (p) => b.handle('approvals', p)
  const first = (await call({})).items[0]
  const data = { id: first.id, stamp: first.stamp, confirm: true, decision: 'allow-once' }
  await assert.rejects(call({ ...data, confirm: false }))
  await assert.rejects(call({ ...data, decision: 'allow-always' }))
  b.readonly = true
  await assert.rejects(call({}))
  await assert.rejects(call(data))
  b.readonly = false
  entries[0].request.cwd = '/changed'
  await assert.rejects(call(data))
  entries[0].request.cwd = '/tmp'
  entries[0].canDecide = false
  assert.deepEqual((await call({})).items[0].allowed, [])
  delete entries[0].canDecide
  entries[0].request.allowedDecisions = ['deny']
  await assert.rejects(call({ ...data, stamp: (await call({})).items[0].stamp }))
  delete entries[0].request.allowedDecisions
  const end = entries[0].expiresAtMs
  entries[0].expiresAtMs = 1
  await assert.rejects(call(data))
  entries[0].expiresAtMs = end
  assert.equal(resolved.length, 0)
  const outcomes = await Promise.allSettled([call(data), call(data)])
  assert.equal(outcomes.filter((o) => o.status === 'fulfilled').length, 1)
  assert.deepEqual(resolved, [{ id: first.id, decision: 'allow-once' }])
  await assert.rejects(call(data))
  assert.ok(!JSON.stringify(log).includes('sample-item'))
})
