import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture } from './fixture.mjs'

async function subject() {
  const { b, sessions, calls } = fixture()
  sessions[10].key = 'agent:nova:main'
  sessions[5].category = 'ocean'
  const { sessions: rows } = await b.overview()
  const ref = ({ id, generation }) => ({ id, generation })
  const run = (action, values = {}, row = rows[5]) =>
    b.handle(action, {
      ...ref(row),
      requestId: randomUUID(),
      previous: false,
      confirm: true,
      ...values,
    })
  return { b, calls, run, rows, sessions, ref }
}
test('session management checks identity, scope, confirmation, main, busy and stale sources', async () => {
  const { b, calls, run, rows, sessions, ref } = await subject()
  assert.equal((await run('sessionid')).sessionId, sessions[5].sessionId)
  assert.ok(!JSON.stringify(rows).includes(sessions[5].sessionId))
  await assert.rejects(run('sessionid', { generation: 'old' }))
  for (const action of ['delete', 'archive', 'rename']) {
    const values = { name: 'Desk', archived: true }
    await assert.rejects(run(action, { ...values, confirm: false }))
    await assert.rejects(run(action, { ...values, generation: 'old' }))
    await assert.rejects(run(action, values, rows[0]))
    b.readonly = true
    await assert.rejects(run(action, values), /只读/)
    b.readonly = false
  }
  await assert.rejects(run('delete', {}, rows[10]))
  await assert.rejects(run('archive', { archived: true }, rows[10]))
  await assert.rejects(run('rename', { name: '\t' }))
  await assert.rejects(run('delete', { previous: true }))
  const { id, generation } = ref(rows[5])
  const same = { sibling: id, siblingGeneration: generation, group: 'ocean', agent: 'nova' }
  await assert.rejects(run('create', { ...same, agent: 'orbit' }))
  await assert.rejects(run('create', { ...same, group: 'new' }))
  await assert.rejects(run('create', { ...same, siblingGeneration: 'old' }))
  await assert.rejects(run('create', { ...same, parent: id }))
  b.sessions.get(id).blocked = true
  await assert.rejects(run('create', same))
  await assert.rejects(run('history', { export: true }))
  await assert.rejects(run('group', { previous: 'ocean', group: 'new' }))
  assert.ok(!calls.some(([m]) => ['sessions.create', 'sessions.patch', 'sessions.delete'].includes(m)))
})
test('delete guards an archived-only write against conflicting operations and a replaced session', async () => {
  const { b, run, rows } = await subject()
  const gate = Promise.withResolvers()
  let patches = 0
  b.client.request = async (method, params) => {
    assert.equal(method, 'sessions.patch')
    assert.equal(params.archived, true)
    assert.equal(params.expectedArchived, false)
    patches++
    return gate.promise
  }
  const removal = run('delete')
  await assert.rejects(run('rename', { name: 'second' }))
  await assert.rejects(run('send', { text: 'hello' }))
  const id = rows[5].id
  b.sessions.set(id, { ...b.sessions.get(id), sid: 'replacement' })
  gate.resolve({ ok: true })
  await assert.rejects(removal, /切换/)
  assert.equal(patches, 1)
  assert.equal(b.sessions.get(id).sid, 'replacement')
  assert.ok(!b.editingHistory.has(id))
})
test('delete never retries a refused archived-only call with broader privileges', async () => {
  const { b, run, sessions, rows } = await subject()
  const deleted = []
  b.client.request = async (method, p) => {
    if (method === 'sessions.patch') return { ok: true, entry: { archived: true } }
    deleted.push([method, p])
    return { deleted: false }
  }
  await assert.rejects(run('delete'), /检查已归档/)
  assert.deepEqual(deleted, [
    [
      'sessions.delete',
      {
        key: sessions[5].key,
        expectedSessionId: sessions[5].sessionId,
        archivedOnly: true,
        deleteTranscript: true,
      },
    ],
  ])
  assert.equal(b.sessions.get(rows[5].id).row.archived, true)
})
test('Markdown pages keep visible text without tool payloads or subscriptions and reject a stuck cursor', async () => {
  const { b, run } = await subject()
  b.client.request = async (method) => {
    assert.equal(method, 'chat.history')
    return {
      olderCursor: 'more',
      messages: [
        {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: 'private note' },
            { type: 'text', text: 'Public answer' },
            { type: 'toolCall', id: 'a', name: 'read', arguments: { example: 'hidden call' } },
          ],
        },
        { role: 'toolResult', toolCallId: 'a', content: 'hidden result' },
      ],
    }
  }
  const page = await run('history', { export: true })
  assert.deepEqual(page.older, { cursor: 'more' })
  assert.deepEqual(
    page.messages.map((m) => m.text),
    ['Public answer'],
  )
  assert.doesNotMatch(JSON.stringify(page), /hidden|private note/)
  await assert.rejects(run('history', { export: true, cursor: 'more' }), /翻页/)
})
