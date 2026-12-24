import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ChatStreams } from '../server/chat-stream.mjs'
import { revealEnd, paintDuration } from '../src/streamPace.ts'
import { fixture } from './fixture.mjs'

test('wire snapshots and compact deltas preserve token boundaries across tools', async () => {
  const events = []
  const { b, sessions } = fixture({
    emit: (type, data) => {
      if (type === 'chat') events.push(data)
    },
  })
  await b.overview()
  const run = { sessionKey: sessions[0].key, runId: 'reply' }
  const emit = (seq, payload) =>
    b.handlers.onEvent({ event: 'chat', payload: { ...run, state: 'delta', seq, ...payload } })
  emit(1, { message: { content: [{ type: 'text', text: '我' }] }, deltaText: '我' })
  emit(2, { deltaText: '来检查 ' })
  b.handlers.onEvent({
    event: 'agent',
    payload: { ...run, stream: 'tool', data: { name: 'lookup', toolCallId: 'tool', phase: 'start' } },
  })
  emit(4, { deltaText: 'Markdown\n\n' })
  emit(4, { deltaText: 'duplicate' })
  emit(3, { deltaText: 'out of order' })
  emit(5, { deltaText: '    code\t= 1' })
  emit(6, { message: { content: '已更新 ' }, deltaText: '更新 ' })
  emit(7, { deltaText: '完成' })
  emit(8, { deltaText: '', replace: true, message: { content: [{ type: 'text', text: '' }] } })
  emit(9, { deltaText: '新段落' })
  emit(10, { state: 'final', message: { content: '新段落。' } })
  emit(11, { deltaText: 'late' })
  assert.deepEqual(
    events.filter((e) => e.state !== 'tool').map((e) => e.text),
    [
      '我',
      '我来检查 ',
      '我来检查 Markdown\n\n',
      '我来检查 Markdown\n\n    code\t= 1',
      '已更新 ',
      '已更新 完成',
      '新段落',
      '新段落。',
    ],
  )
  assert.equal(events.at(-1).state, 'final')
})
test('stream assembly isolates simultaneous runs, reset, replacements, terminal states and caps', () => {
  const streams = new ChatStreams()
  const push = (id, run, deltaText, opt = {}) =>
    streams.read(id, 'current', run, { state: 'delta', deltaText, ...opt })
  assert.equal(push('a', 'i', 'old'), 'old')
  assert.equal(push('b', 'i', 'other'), 'other')
  assert.equal(push('a', 'ii', 'second'), 'second')
  assert.equal(push('a', 'i', '改写', { replace: true }), '改写')
  assert.equal(push('a', 'ii', '\n'), 'second\n')
  assert.equal(push('b', 'i', '.'), 'other.')
  assert.equal(streams.read('a', 'changed', 'i', { state: 'delta', deltaText: 'x' }), undefined)
  streams.clear('a')
  assert.equal(push('a', 'i', 'fresh'), 'fresh')
  assert.equal(push('b', 'i', '!'), 'other.!')
  for (const state of ['aborted', 'error', 'final']) {
    push('s', state, 'in flight')
    assert.equal(push('s', state, undefined, { state }), '')
    assert.equal(push('s', state, 'late'), undefined)
  }
  assert.equal(push('a', 'large', 'x'.repeat(70000)).length, 65000)
  assert.equal(push('a', 'large', 'y'), undefined)
  streams.clear()
  assert.equal(push('b', 'i', '!'), '!')
  assert.equal(push('b', 'i', '\uD83D'), undefined)
  assert.equal(push('b', 'i', '\uDE80'), '!🚀')
  assert.equal(streams.read('c', undefined, 'fresh', { state: 'delta', deltaText: 'A' }), 'A')
  assert.equal(push('c', 'fresh', 'B'), 'AB')
})
test('pacing has a bounded tail and never cuts a visible grapheme', () => {
  const pieces = ['星', '👩🏽‍🚀', '旗', '🇨🇳', 'e\u0301', '！']
  const text = pieces.join('')
  let pos = 0
  for (const part of pieces) {
    for (let i = 1; i <= part.length; i++) assert.equal(revealEnd(text, pos + i), pos + part.length)
    pos += part.length
  }
  assert.equal(paintDuration(1, false), 0)
  assert.ok(paintDuration(8, false) <= 80)
  assert.ok(paintDuration(65000, false) <= 240)
  assert.ok(paintDuration(65000, true) <= 128)
})
