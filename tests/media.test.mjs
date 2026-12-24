import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture, testPdf } from './fixture.mjs'
import { isArtifactGrant } from '../server/gateway.mjs'
import { prepareUploads, messageFiles, asFile } from '../server/media.mjs'
import { checkFiles, maxBytes, maxCount } from '../server/formats.mjs'

const content = Buffer.from('mock private attachment data').toString('base64')
const note = { fileName: 'notes.txt', content }
test('upload checks validate real byte counts, names, base64 and type on the server', () => {
  const send = (file) => prepareUploads([file])
  assert.deepEqual(send({ ...note, mimeType: 'image/png' }), [
    { ...note, mimeType: 'text/plain', type: 'file' },
  ])
  for (const fileName of ['../leak.txt', '/tmp/x.jpg', '.env', 'evil.exe', 'foo\\bar.mp4', 'a\nb.txt'])
    assert.throws(() => send({ ...note, fileName }))
  for (const value of ['', '%%%', content + '#']) assert.throws(() => send({ ...note, content: value }))
  assert.throws(() => prepareUploads(Array(maxCount + 1).fill(note)))
  assert.throws(() => checkFiles([{ name: '1.png', size: 6 * 1024 * 1024 + 1 }]), /6 MiB/)
  assert.throws(
    () =>
      checkFiles([
        { name: '1.docx', size: maxBytes },
        { name: '2.pdf', size: 1 },
      ]),
    /16 MiB/,
  )
  assert.equal(asFile('文档', 'application/pdf', testPdf()).name, '文档.pdf')
  assert.deepEqual(
    messageFiles({
      __openclaw: { media: [null, { url: 'media://inbound/../file' }, { url: 'http://example.test/1.jpg' }] },
    }),
    [],
  )
})
test('attachments travel with chat.send, never with the local audit or order summary', async () => {
  const { b, log, calls } = fixture()
  const { id, generation } = (await b.overview()).sessions[1]
  const payload = { id, generation, text: '阅读附件', attachments: [note], requestId: randomUUID() }
  await b.handle('send', payload)
  assert.equal(calls.find(([m]) => m === 'chat.send')[1].attachments[0].content, content)
  assert.equal(JSON.stringify([log, await b.overview()]).includes(content), false)
  await assert.rejects(b.handle('send', { ...payload, requestId: randomUUID(), generation: 'old' }), /切换/)
  assert.equal(calls.filter(([m]) => m === 'chat.send').length, 1)
})
test('media references require current session membership, coalesce simultaneous lookups and reject stale responses', async () => {
  const { b, sessions } = fixture()
  const [s, other] = (await b.overview()).sessions
  const rpc = b.client.request
  let reads = 0,
    gate
  b.client.request = async (method, params) => {
    if (method !== 'chat.history') return rpc(method, params)
    reads++
    if (gate) await gate.promise
    return {
      messages:
        params.sessionKey === sessions[0].key
          ? [
              {
                role: 'assistant',
                content: [{ type: 'document', data: content, mimeType: 'text/plain', fileName: 'notes.txt' }],
              },
            ]
          : [],
    }
  }
  const result = await b.handle('history', { id: s.id })
  assert.equal(JSON.stringify(result).includes(content), false)
  const path = result.messages[0].files[0].path
  const read = ({ id, generation }) => b.handle('preview', { id, generation, path })
  const files = await Promise.all([read(s), read(s)])
  assert.equal(reads, 2)
  assert.equal(files[0].content, 'mock private attachment data')
  await assert.rejects(read(other), /过期/)
  gate = Promise.withResolvers()
  const pending = read(s)
  sessions[0].sessionId = randomUUID()
  await b.overview()
  gate.resolve()
  await assert.rejects(pending, /切换/)
  await assert.rejects(read(s), /切换/)
})
test('missing files resolve under a verified root, avoid unsafe or ambiguous names, honor gateway grants', async () => {
  const { b } = fixture()
  const { id, generation } = (await b.overview()).sessions[0]
  const read = (path) => b.handle('preview', { id, generation, path })
  let files = ['.hidden/doc.pdf', 'cat/doc.pdf', 'dog/doc.pdf'],
    partial = false
  const rpc = b.client.request
  b.client.request = async (method, params) => {
    if (method === 'sessions.files.get') {
      if (params.path === 'cat/doc.pdf')
        return { file: { name: 'doc.pdf', truncated: true, contentEncoding: 'base64', content: 'x' } }
      throw Error('session file not found')
    }
    if (method === 'sessions.files.download') return { url: 'temporary-grant' }
    if (method === 'sessions.files.list')
      return {
        root: '/session',
        browser: { entries: files.map((path) => ({ kind: 'file', path })), hasMore: partial },
      }
    return rpc(method, params)
  }
  b.client.readArtifact = async (url) => {
    assert.equal(url, 'temporary-grant')
    return testPdf()
  }
  assert.deepEqual((await read('doc.pdf')).choices, ['cat/doc.pdf', 'dog/doc.pdf'])
  files.pop()
  partial = true
  assert.equal((await read('doc.pdf')).partial, true)
  partial = false
  for (const name of ['doc.pdf', 'sandbox:/mnt/data/doc.pdf', 'file:///session/cat/doc.pdf']) {
    assert.equal((await read(name)).content, testPdf().toString('base64'))
  }
  for (const name of [
    '.hidden/doc.pdf',
    '../doc.pdf',
    'file:///private/doc.pdf',
    'https://example.test/doc.pdf',
  ])
    await assert.rejects(read(name))
})

test('only a current source message can resolve an external gateway file', async () => {
  const { b, sessions } = fixture()
  const [s, other] = (await b.overview()).sessions
  const rpc = b.client.request
  const raw = {
    role: 'assistant',
    content: '[报告](/tmp/allowed%20report.md) /tmp/.private/note.md /tmp/secrets.key',
    __openclaw: { id: 'stored' },
  }
  const reads = []
  b.client.request = async (method, params) => {
    if (method === 'chat.history') return { sessionId: sessions[0].sessionId, messages: [raw] }
    if (method === 'sessions.files.list') return { root: '/workspace' }
    if (method === 'sessions.files.get') {
      reads.push(params)
      return { file: { name: 'report.md', content: 'ok' } }
    }
    return rpc(method, params)
  }
  const origin = (await b.handle('history', { id: s.id })).messages[0].source
  assert.ok(origin)
  const open = (path, params = {}) =>
    b.handle('preview', { id: s.id, generation: s.generation, path, source: origin, ...params })
  const path = '/tmp/allowed report.md'
  assert.equal((await open(path)).content, 'ok')
  await assert.rejects(open(path, { id: other.id, generation: other.generation }), /位置已过期/)
  await assert.rejects(open(path, { source: 'stored' }), /位置已过期/)
  for (const name of ['/tmp/unmentioned.md', '/tmp/.private/note.md', '/tmp/secrets.key', '../doc.md'])
    await assert.rejects(open(name))
  raw.content = 'report removed'
  await assert.rejects(open(path))
  assert.equal(reads.length, 1)
  assert.equal(reads[0].messageEntryId, 'stored')
  assert.equal(reads[0].path, path)
})
test('attachments indexed outside the recent history page are scoped to this session', async () => {
  const { b, sessions } = fixture()
  const [s] = (await b.overview()).sessions
  const rpc = b.client.request
  const attachments = {
    sessionId: sessions[0].sessionId,
    messages: [
      {
        role: 'user',
        content: [{ type: 'document', fileName: 'notes.txt', mimeType: 'text/plain', data: content }],
        __openclaw: { seq: 1 },
      },
    ],
  }
  b.client.request = async (method, params) => {
    if (method === 'chat.history') return { messages: [] }
    if (method === 'artifacts.list') return { artifacts: [], attachments }
    return rpc(method, params)
  }
  const opts = { id: s.id, generation: s.generation }
  const { files } = await b.handle('artifacts', opts)
  assert.equal(files.length, 1)
  assert.equal(files[0].seq, 1)
  assert.equal(JSON.stringify(files).includes(content), false)
  const read = () => b.handle('preview', { ...opts, path: files[0].path })
  assert.equal((await read()).content, 'mock private attachment data')
  attachments.sessionId = randomUUID()
  await assert.rejects(read(), /切换/)
  await assert.rejects(b.handle('artifacts', opts), /切换/)
})

test('generated image grants respect identity, thumbnail compatibility and authorization', async () => {
  const { b } = fixture()
  const [s] = (await b.overview()).sessions
  const rpc = b.client.request
  const opts = { id: s.id, generation: s.generation }
  let mode = 'legacy'
  const calls = []
  b.client.request = async (method, params) => {
    if (method === 'artifacts.list')
      return { artifacts: [{ id: 'map', fileName: 'map.png', mimeType: 'image/png' }] }
    if (method === 'artifacts.download') {
      calls.push(params)
      assert.equal(params.artifactId, 'map')
      if (mode === 'legacy' && params.previewWidth)
        throw Error('invalid params: unexpected property previewWidth')
      if (mode === 'denied') throw Error('permission denied')
      if (mode === 'stale') return { url: 'old', artifact: { id: 'replaced' } }
      if (params.transport === 'http') return { url: 'temporary-grant', artifact: { id: 'map' } }
      return { encoding: 'base64', data: content, artifact: { id: 'map' } }
    }
    return rpc(method, params)
  }
  b.client.readArtifact = async () => {
    throw Error('transport unavailable')
  }
  const { files } = await b.handle('artifacts', opts)
  const read = () => b.handle('preview', { ...opts, path: files[0].path, thumbnail: true })
  assert.equal((await read()).content, content)
  assert.ok(calls.some((p) => p.previewWidth === 720))
  const count = calls.length
  mode = 'denied'
  await assert.rejects(read(), /denied/)
  mode = 'stale'
  await assert.rejects(read(), /版本已变化/)
  assert.equal(calls.length, count + 2)
})

// A reply may cite another file by basename, while the actual path appears
// only on a neighbouring Markdown link in the same message.
test('same-reply workspace files take precedence over a prior artifact and unrelated partial results', async () => {
  const { b, sessions } = fixture()
  const [s] = (await b.overview()).sessions
  const rpc = b.client.request
  const name = 'FILES-INDEX.md'
  const root = '/srv/fixture/.openclaw/isolated'
  const dir = 'projects/orion'
  const sibling = root + '/' + dir + '/brief.md'
  const old = {
    role: 'assistant',
    content: [
      { type: 'attachment', attachment: { label: name, artifactId: 'older', mimeType: 'text/markdown' } },
    ],
    __openclaw: { id: 'earlier', seq: 7 },
  }
  const reply = {
    role: 'assistant',
    content: '[报告](file://' + sibling + ') 和 `' + name + '`',
    __openclaw: { id: 'answer', seq: 9 },
  }
  const reads = []
  let listed = 0,
    mode = 'ok'
  b.profiles.set(s.agent, { workspace: root })
  b.client.request = async (method, p) => {
    if (method === 'chat.history') return { sessionId: sessions[0].sessionId, messages: [old, reply] }
    if (method === 'artifacts.list')
      return { artifacts: [{ id: 'older', title: name, messageSeq: 7, download: { mode: 'url' } }] }
    if (method === 'artifacts.download') {
      assert.equal(p.artifactId, 'older')
      return { data: Buffer.from('older').toString('base64'), encoding: 'base64' }
    }
    if (method === 'sessions.files.list') {
      if (p.search) listed++
      return {
        root,
        browser: {
          hasMore: true,
          entries: [dir, 'projects/elsewhere'].map((d) => ({ kind: 'file', path: d + '/' + name })),
        },
      }
    }
    if (method === 'sessions.files.get') {
      reads.push(p)
      if (p.path === dir + '/' + name) {
        if (mode === 'denied') throw Error('permission denied')
        return { file: { name, content: 'orion index' } }
      }
      throw Error('session file not found')
    }
    return rpc(method, p)
  }
  const opts = { id: s.id, generation: s.generation }
  const { messages } = await b.handle('history', opts)
  const source = messages.find((m) => m.text.includes('报告')).source
  const open = (hints) => b.handle('preview', { ...opts, path: name, source, hints })
  const result = await open(['file://' + sibling, sibling])
  assert.equal(result.content, 'orion index')
  assert.equal(result.resolved, dir + '/' + name)
  assert.deepEqual(
    reads.map((p) => [p.path, p.messageEntryId]),
    [[dir + '/' + name, 'answer']],
  )
  assert.equal(listed, 0)
  b.profiles.delete(s.agent)
  assert.equal((await open([sibling])).content, 'orion index')
  assert.equal(listed, 0)
  mode = 'denied'
  await assert.rejects(open([sibling]), /denied/)
  assert.equal(listed, 0)
  for (const hints of [
    [],
    [sibling, root + '/projects/elsewhere/brief.md'],
    ['/private/doc.md', '../doc.md', 'https://example.test/a.md'],
  ]) {
    const choice = await open(hints)
    assert.equal(choice.choices.length, 3)
    assert.equal(choice.partial, true)
  }
  const attached = messages.find((m) => m.seq === 7)
  assert.equal(attached.files[0].name, name)
  assert.match(attached.files[0].path, /^deck-artifact:/)
  assert.equal((await b.handle('preview', { ...opts, path: name, source: attached.source })).content, 'older')
  assert.equal(listed, 3)
})

test('outgoing media grants require the exact session, recognized route and a single ticket', () => {
  const key = 'agent:nova:deck:sample'
  const path = '/api/chat/media/outgoing/' + encodeURIComponent(key) + '/' + randomUUID() + '/full'
  const ticket = '?mediaTicket=' + randomUUID() + '%2Ftest_value'
  assert.equal(isArtifactGrant(path + ticket, key), true)
  assert.equal(isArtifactGrant(path.replace('/full', '/thumbnail') + ticket, key), true)
  assert.equal(isArtifactGrant('/api/artifacts/download/client/sample'), true)
  assert.equal(isArtifactGrant(path + ticket, key + '-other'), false)
  assert.equal(isArtifactGrant(path + ticket), false)
  for (const url of [
    path,
    'https://example.test' + path + ticket,
    path + ticket + '&other=1',
    path + ticket + '#bad',
    path + '?mediaTicket=x',
    path + '/../full' + ticket,
    path.replace('/full', '/raw') + ticket,
  ])
    assert.equal(isArtifactGrant(url, key), false)
})

test('indexed versions are bound to a verified entry, not a recycled sequence after rewind', async () => {
  const { b, sessions } = fixture()
  const [s] = (await b.overview()).sessions
  let entry = 'original',
    downloads = 0
  b.client.request = async (method, p) => {
    if (method === 'chat.history')
      return {
        sessionId: sessions[0].sessionId,
        messages: [{ role: 'assistant', content: 'note.md', __openclaw: { id: entry, seq: 6 } }],
      }
    if (method === 'sessions.files.get') throw Error('session file not found')
    if (method === 'sessions.files.list')
      return { root: '/workspace', browser: { entries: [{ path: 'other/note.md' }], hasMore: true } }
    if (method === 'artifacts.list')
      return {
        artifacts: [
          { id: 'current', title: 'note.md', messageSeq: 6 },
          { id: 'other', title: 'note.md', messageSeq: 5 },
        ],
      }
    if (method === 'artifacts.download') {
      downloads++
      assert.equal(p.artifactId, 'current')
      return { encoding: 'base64', data: content }
    }
    throw Error('unexpected request')
  }
  const opts = { id: s.id, generation: s.generation }
  const { messages } = await b.handle('history', opts)
  const open = () => b.handle('preview', { ...opts, path: 'note.md', source: messages[0].source })
  const match = await open()
  assert.equal(match.content, 'mock private attachment data')
  assert.equal(match.attachment, true)
  entry = 'different'
  assert.equal((await open()).choices.length, 3)
  assert.equal(downloads, 1)
})
