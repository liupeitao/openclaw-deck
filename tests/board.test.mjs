import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture } from './fixture.mjs'
test('overview projects metadata, paginates and limits history by session', async () => {
  const { b, sessions } = fixture()
  const d = await b.overview()
  assert.equal(d.sessions.length, 100)
  assert.ok(!JSON.stringify(d).includes(sessions[0].key))
  assert.equal((await b.handle('page', { offset: d.next })).sessions.length, 9)
  await assert.rejects(b.handle('history', { id: 'forged' }))
  await assert.rejects(b.handle('page', { offset: -1 }))
})
test('concurrent sends coalesce. No text in audit. No delivery flag', async () => {
  const { b, calls, log } = fixture()
  const {
    sessions: [{ id }],
  } = await b.overview()
  const p = { id, text: 'Private message', requestId: randomUUID() }
  await Promise.all([b.handle('send', p), b.handle('send', p)])
  assert.equal(calls.filter(([m]) => m === 'chat.send').length, 1)
  assert.equal(calls.find(([m]) => m === 'chat.send')[1].deliver, false)
  assert.ok(!JSON.stringify(log).includes(p.text))
  await assert.rejects(b.handle('abort', { id, requestId: randomUUID() }))
  await b.handle('abort', { id, requestId: randomUUID(), confirm: true })
})
test('unknown, unconfirmed, stale or readonly writes are refused', async () => {
  const { b } = fixture()
  const {
    jobs: [j],
  } = await b.overview()
  const p = { id: j.id, enabled: false, rev: j.rev, requestId: randomUUID() }
  await assert.rejects(b.handle('cron.remove', p))
  await assert.rejects(b.handle('toggle', p))
  await assert.rejects(b.handle('run', { ...p, confirm: true, rev: 'bad' }))
  b.readonly = true
  await assert.rejects(b.handle('toggle', { ...p, confirm: true }))
})
test('disconnect reports failure and reconnect recovers', async () => {
  const { b } = fixture()
  b.handlers.onClose()
  assert.equal((await b.overview()).online, false)
  await assert.rejects(b.handle('page', { offset: 0 }))
  b.handlers.onHelloOk({ auth: { scopes: ['operator.read'] }, server: { version: 'test' } })
  assert.equal((await b.overview()).online, true)
})
test('cron run is blocked if the task changes after user confirmation', async () => {
  const { b, jobs, calls } = fixture()
  const {
    jobs: [j],
  } = await b.overview()
  jobs[0] = { ...jobs[0], configRevision: randomUUID() }
  await assert.rejects(b.handle('run', { id: j.id, rev: j.rev, confirm: true, requestId: randomUUID() }))
  assert.equal(
    calls.some(([m]) => m === 'cron.run'),
    false,
  )
})
test('a late abort cannot stop a different run', async () => {
  const { b, calls } = fixture()
  const {
    sessions: [s],
  } = await b.overview()
  await assert.rejects(
    b.handle('abort', { id: s.id, run: 'outdated', requestId: randomUUID(), confirm: true }),
  )
  assert.equal(
    calls.some(([m]) => m === 'chat.abort'),
    false,
  )
})

import { eventTool, messagesOf, previewPath } from '../server/conversation.mjs'
test('model and thinking level are constrained to gateway capability metadata', async () => {
  const { b, calls } = fixture()
  await b.overview()
  const create = (opt) => b.handle('create', { agent: 'nova', requestId: randomUUID(), ...opt })
  await assert.rejects(create({ model: 'other/Deep' }))
  await assert.rejects(create({ model: 'test/Deep', thinking: 'super' }))
  await create({ model: 'test/Deep', thinking: 'high' })
  const sent = calls.filter(([m]) => m === 'sessions.create')
  assert.equal(sent.length, 1)
  assert.equal(sent[0][1].thinkingLevel, 'high')
})
test('preview never asks the gateway for paths beyond the workspace, hidden files or private keys', () => {
  const ws = '/home/test/workspace'
  for (const path of [
    '../test',
    '/home/test/workspace2/report.pdf',
    'file:///etc/hosts',
    '/.env',
    '//share',
    'http://example.test/x',
    'docs/.git/config',
    '.env',
    'cert.pem',
    'id_ed25519',
    'a\\b',
  ]) {
    assert.throws(() => previewPath(path, ws))
  }
  assert.equal(previewPath('file://' + ws + '/docs/协议.md', ws), 'docs/协议.md')
  assert.equal(previewPath('sandbox:/home/test/workspace/a.png', ws), 'a.png')
})
test('streamed tool events and history pair calls and results, with common secret fields masked', () => {
  const call = { type: 'toolCall', id: 't', name: 'read', arguments: { api_key: 'hidden' } }
  const result = { role: 'toolResult', toolCallId: 't', content: 'token=hidden ok' }
  const entries = messagesOf([{ role: 'assistant', content: [call] }, result])
  assert.equal(entries.length, 1)
  assert.equal(entries[0].tool.phase, 'done')
  assert.ok(!JSON.stringify(entries).includes('hidden'))
  assert.equal(
    eventTool({ data: { phase: 'result', toolCallId: 't', result: { token: 'hidden' } } }).output.includes(
      'hidden',
    ),
    false,
  )
  assert.deepEqual(messagesOf([result], true), [])
})
