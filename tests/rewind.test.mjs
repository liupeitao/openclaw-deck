import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture } from './fixture.mjs'

async function setup(options = {}) {
  const invoked = []
  const { b, sessions, log } = fixture({
    changePath: async (...args) => {
      invoked.push(args)
      return { editorText: 'edit' }
    },
    ...options,
  })
  const raw = sessions[1]
  const { id, agent, generation } = (await b.overview()).sessions[1]
  const query = { id, agent, generation }
  const data = {
    sessionId: raw.sessionId,
    messages: [
      { role: 'user', content: 'edit', __openclaw: { id: 'original' } },
      { role: 'assistant', content: 'ok', __openclaw: { id: 'answer' } },
    ],
  }
  const versions = [
    { leafEntryId: 'answer', active: true, headline: 'current' },
    { leafEntryId: 'other', active: false, headline: 'prior' },
  ]
  const request = b.client.request
  b.client.request = async (method, p) => {
    if (method === 'sessions.branches.list') return { branches: versions }
    if (method === 'chat.history') return data
    return request(method, p)
  }
  const history = await b.handle('history', query)
  const rewind = (params = {}) =>
    b.handle('rewind', {
      ...query,
      ref: history.messages[0].rewind,
      requestId: randomUUID(),
      confirm: true,
      ...params,
    })
  return { b, raw, query, rewind, history, invoked, log, data, versions }
}
test('rewind only resolves confirmed, persisted user messages in the same writable session', async () => {
  const { b, history, invoked, rewind, raw, query, data } = await setup()
  assert.ok(history.messages[0].rewind)
  assert.equal(history.messages[1].rewind, undefined)
  assert.doesNotMatch(JSON.stringify(history), /original|answer/)
  assert.ok(!(await b.handle('history', { ...query, brief: true })).messages[0].rewind)
  await assert.rejects(rewind({ confirm: false }), /确认/)
  await assert.rejects(rewind({ ref: 'original' }), /确认/)
  await assert.rejects(rewind({ generation: undefined }), /会话已切换/)
  await assert.rejects(rewind({ agent: 'other' }), /不可写/)
  const other = (await b.overview()).sessions[2]
  await assert.rejects(rewind({ id: other.id, generation: other.generation, agent: other.agent }), /变化/)
  for (const change of [
    { archived: true },
    { isBackground: true },
    { sessionId: 'reset' },
    { sendDisabledReason: 'read only' },
    { status: 'running' },
    { activeRunIds: ['busy'] },
  ]) {
    const previous = { ...raw }
    Object.assign(raw, change)
    await assert.rejects(rewind(), /切换|忙碌/)
    for (const k of Object.keys(change)) raw[k] = previous[k]
  }
  data.pendingInputs = [{ id: 'one' }]
  await assert.rejects(rewind(), /忙碌/)
  data.pendingInputs = []
  data.messages[0].role = 'assistant'
  await assert.rejects(rewind(), /变化/)
  data.messages[0].role = 'user'
  data.messages.push({ role: 'assistant', __openclaw: { id: 'later' } })
  await assert.rejects(rewind(), /变化/)
  assert.equal(invoked.length, 0)
  const ro = await setup({ readonly: true })
  assert.equal(ro.history.messages[0].rewind, undefined)
  await assert.rejects(ro.rewind(), /只读/)
})
test('rewind deduplicates concurrent actions, protects the editor and releases the session lock', async () => {
  const { b, invoked, raw, query, rewind, log } = await setup()
  const params = { requestId: randomUUID(), entryId: 'other', method: 'other', key: 'other' }
  const a = rewind(params),
    copy = rewind(params)
  await assert.rejects(
    b.handle('send', { ...query, text: 'concurrent', requestId: randomUUID() }),
    /调整会话/,
  )
  assert.deepEqual(await a, await copy)
  assert.deepEqual(invoked, [['rewind', raw.key, query.agent, 'original']])
  await assert.rejects(rewind(params), /已执行/)
  assert.equal(b.editingHistory.size, 0)
  assert.doesNotMatch(JSON.stringify(log), /original|edit|answer/)
  b.changePath = async () => {
    throw Error('rejected')
  }
  await assert.rejects(rewind(), /rejected/)
  assert.equal(b.editingHistory.size, 0)
})
test('versions never expose raw leaf ids or switch to active or obsolete paths', async () => {
  const { b, raw, query, invoked, versions } = await setup()
  const restore = (ref) => b.handle('restore', { ...query, ref, confirm: true, requestId: randomUUID() })
  const choices = (await b.handle('versions', query)).versions
  assert.doesNotMatch(JSON.stringify(choices), /answer|other/)
  await assert.rejects(restore(choices[0].ref), /版本已变化/)
  versions[0].leafEntryId = 'newer'
  await assert.rejects(restore(choices[1].ref), /版本已变化/)
  const fresh = (await b.handle('versions', query)).versions[1]
  await restore(fresh.ref)
  assert.deepEqual(invoked, [['restore', raw.key, query.agent, 'other']])
})
test('older page locator is rechecked and unsafe editor attachments are dropped with a warning', async () => {
  const { b, query, data } = await setup({
    changePath: async () => ({
      editorText: 'ok',
      editorAttachments: [
        { fileName: '../outside.md', data: 'eA==' },
        { fileName: 'test.txt', data: 'YQ==' },
      ],
    }),
  })
  const rpc = b.client.request
  let reads = 0
  b.client.request = async (method, p) => {
    if (method === 'chat.history' && p.cursor === 'older') {
      reads++
      return { ...data, messages: [{ role: 'user', content: 'page', __openclaw: { id: 'earlier' } }] }
    }
    return rpc(method, p)
  }
  const page = await b.handle('history', { ...query, cursor: 'older' })
  const out = await b.handle('rewind', {
    ...query,
    ref: page.messages[0].rewind,
    confirm: true,
    requestId: randomUUID(),
  })
  assert.equal(reads, 2)
  assert.equal(out.incomplete, true)
  assert.deepEqual(
    out.files.map((f) => f.name),
    ['test.txt'],
  )
})
