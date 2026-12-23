import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture } from './fixture.mjs'
import { messagesOf } from '../server/conversation.mjs'
import { localTitles, sessionForest } from '../src/sessionSearch.ts'
import { ReadCache } from '../src/cache.ts'
import { fullAccess } from '../server/gateway.mjs'

test('ordered visible notes, redaction and brief summaries', () => {
  const messages = [
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'token=hidden ok', thinkingSignature: 'hidden' },
        { type: 'text', text: 'intro' },
        { type: 'toolCall', id: 'read', name: 'read' },
        { type: 'thinking', thinking: 'look up file' },
        { type: 'redacted_thinking', data: 'hidden' },
        { type: 'reasoning', redacted: true, text: 'hidden' },
        { type: 'text', text: 'done' },
      ],
    },
    { role: 'toolResult', toolCallId: 'read', content: 'output' },
  ]
  const rows = messagesOf(messages)
  assert.deepEqual(
    rows.map((m) => m.role),
    ['reasoning', 'assistant', 'tool', 'reasoning', 'assistant'],
  )
  assert.equal(rows[2].tool.output, 'output')
  assert.doesNotMatch(JSON.stringify(rows), /hidden/)
  assert.equal(messagesOf(messages, true)[0].text, 'intro\ndone')
  assert.equal(
    messagesOf(messages, false, false).some((m) => m.role === 'reasoning'),
    false,
  )
})
test('history follows older cursor, handles offset fallback and rejects generation changes', async () => {
  const { b, sessions } = fixture()
  const { id, generation } = (await b.overview()).sessions[0]
  const read = (params) => b.handle('history', { id, generation, ...params })
  const req = b.client.request
  let reset = false
  b.client.request = (method, p) => {
    if (method !== 'chat.history') return req(method, p)
    assert.equal(p.agentId, 'nova')
    return {
      sessionId: reset ? 'changed' : sessions[0].sessionId,
      messages: [{ role: 'user', content: p.cursor || 'latest' }],
      ...(p.cursor
        ? { hasMore: true, nextOffset: 2 }
        : p.offset
          ? { hasMore: false }
          : { olderCursor: 'older' }),
    }
  }
  const first = await read()
  assert.deepEqual(first.older, { cursor: 'older' })
  const second = await read(first.older)
  assert.equal(second.messages[0].text, 'older')
  assert.deepEqual(second.older, { offset: 2 })
  assert.equal((await read(second.older)).older, undefined)
  await assert.rejects(read({ cursor: 123 }))
  reset = true
  await assert.rejects(read(), /已切换/)
})
test('permissions use guarded writes and explicit consent; full mode has a narrow one-shot transport', async () => {
  const grants = []
  const { b, sessions, calls } = fixture({
    fullAccess: async (m, p) => {
      grants.push([m, p])
      return { key: 'new' }
    },
  })
  const { id, generation } = (await b.overview()).sessions[1]
  const patch = (args) =>
    b.handle('permission', {
      id,
      generation,
      confirm: true,
      previous: null,
      permission: 'guarded',
      requestId: randomUUID(),
      ...args,
    })
  for (const args of [
    { confirm: false },
    { generation: 'invalid' },
    { permission: 'admin' },
    { previous: 'full' },
  ])
    await assert.rejects(patch(args))
  assert.equal(calls.filter(([m]) => m === 'sessions.patch').length, 0)
  await patch({})
  assert.deepEqual(calls.find(([m]) => m === 'sessions.patch')[1], {
    key: sessions[1].key,
    expectedSessionId: sessions[1].sessionId,
    expectedPermissionMode: null,
    permissionMode: 'guarded',
  })
  await patch({ permission: 'full', previous: 'guarded' })
  assert.equal(grants.length, 1)
  await assert.rejects(b.handle('create', { agent: 'nova', permission: 'full', requestId: randomUUID() }))
  assert.throws(() =>
    fullAccess('sessions.patch', {
      key: 'a',
      expectedPermissionMode: null,
      permissionMode: 'full',
      expectedSessionId: 'b',
      model: 'other',
    }),
  )
  b.readonly = true
  await assert.rejects(patch({ permission: null, previous: 'full' }), /只读/)
})
test('main lookup, native groups, safe children and cyclic session trees', async () => {
  const { b, sessions, calls } = fixture()
  const root = sessions[5]
  root.key = 'agent:nova:main'
  root.category = 'Build'
  sessions[10].sidebarParentKey = root.key
  const { sessions: rows } = await b.overview()
  const s = rows[5]
  const lookup = (q) => localTitles(new ReadCache(2, 8192, 900), { agent: 'nova', filter: '' }, q, rows)
  for (const q of ['主会话', 'main', 'build']) assert.equal(lookup(q)[0].id, s.id)
  assert.equal(rows[10].parent, s.id)
  const [[group, tree]] = sessionForest([rows[10], s])
  assert.equal(group, 'Build')
  assert.deepEqual(
    tree.map((t) => t.depth),
    [0, 1],
  )
  assert.equal(sessionForest([{ ...s, parent: rows[10].id }, rows[10]]).flatMap(([, a]) => a).length, 2)
  const assign = (extra) =>
    b.handle('group', {
      id: s.id,
      generation: s.generation,
      previous: 'Build',
      group: 'QA',
      confirm: true,
      requestId: randomUUID(),
      ...extra,
    })
  await assert.rejects(assign({ previous: 'other' }))
  await assign({})
  assert.equal(calls.find(([m]) => m === 'sessions.patch')[1].category, 'QA')
  const create = (agent) =>
    b.handle('create', {
      agent,
      parent: s.id,
      parentGeneration: s.generation,
      parentPermission: null,
      requestId: randomUUID(),
      confirm: true,
    })
  await assert.rejects(create('orbit'))
  await create('nova')
  const child = calls.find(([m]) => m === 'sessions.create')[1]
  assert.equal(child.parentSessionKey, root.key)
  assert.equal(child.category, 'QA')
})
test('steering guards the running task; failed admission is not treated as an acknowledgement', async () => {
  const { b } = fixture()
  const { id, generation } = (await b.overview()).sessions[0]
  const rpc = b.client.request
  let status = 'accepted'
  b.client.request = async (method, p) => {
    if (method !== 'chat.send') return rpc(method, p)
    assert.equal(p.queueMode, 'steer')
    return { status, runId: 'test-run' }
  }
  const submit = (queueMode = 'steer') =>
    b.handle('send', { id, generation, text: 'detail', queueMode, requestId: randomUUID() })
  assert.equal((await submit()).followUp, true)
  assert.equal(b.sessions.get(id).run, 'test-run')
  status = 'rejected'
  await assert.rejects(submit(), /未接受/)
  await assert.rejects(submit('queue'), /不支持/)
})
test('older page file previews recheck exact session, generation and page', async () => {
  const { b } = fixture()
  const [s, other] = (await b.overview()).sessions
  const rpc = b.client.request
  const asset = {
    type: 'file',
    name: 'log.txt',
    mimeType: 'text/plain',
    data: Buffer.from('older sample').toString('base64'),
  }
  b.client.request = (method, p) =>
    method !== 'chat.history'
      ? rpc(method, p)
      : Promise.resolve({
          messages:
            p.cursor === 'previous' && p.sessionKey === b.sessions.get(s.id).key
              ? [{ role: 'user', content: [asset] }]
              : [],
        })
  const page = await b.handle('history', { id: s.id, generation: s.generation, cursor: 'previous' })
  const path = page.messages[0].files[0].path
  const preview = (row) => b.handle('preview', { id: row.id, generation: row.generation, path })
  assert.equal((await preview(s)).content, 'older sample')
  await assert.rejects(preview(other))
  await assert.rejects(preview({ ...s, generation: 'stale' }))
})
test('steer with a new run id preserves streaming identity, stop targets the current id and receipts settle', async () => {
  const events = []
  const { b, sessions } = fixture({
    emit: (type, data) => {
      if (type === 'chat') events.push(data)
    },
  })
  const { id, generation } = (await b.overview()).sessions[0]
  const rpc = b.client.request
  let stop
  b.client.request = async (method, p) => {
    if (method === 'chat.send') return { status: 'started', runId: 'new-run' }
    if (method === 'chat.abort') {
      stop = p.runId
      return { aborted: true }
    }
    return rpc(method, p)
  }
  const ack = await b.handle('send', {
    id,
    generation,
    queueMode: 'steer',
    requestId: randomUUID(),
    text: 'follow up',
  })
  assert.equal(ack.run, 'test-run')
  assert.equal(ack.followUp, true)
  const emit = (runId, state) =>
    b.handlers.onEvent({
      event: 'chat',
      payload: { sessionKey: sessions[0].key, runId, state, message: { content: 'reply' } },
    })
  emit('test-run', 'delta')
  emit('new-run', 'delta')
  await b.handle('abort', { id, run: 'test-run', confirm: true, requestId: randomUUID() })
  assert.equal(stop, 'new-run')
  emit('new-run', 'aborted')
  assert.deepEqual(
    events.map((x) => x.run),
    ['test-run', 'test-run', 'test-run'],
  )
  assert.equal(b.orders.rows.get(ack.ref).state, 'aborted')
  assert.equal(b.steered.size, 0)
})
