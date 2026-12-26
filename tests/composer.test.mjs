import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { questions } from '../server/questions.mjs'
import { messagesOf } from '../server/conversation.mjs'
import { messageFiles, readMedia } from '../server/media.mjs'
import { resolvePreview } from '../server/resolve.mjs'
import { usageOf } from '../server/metrics.mjs'

function form() {
  const s = { sid: 'first', key: 'agent:nova:first', row: { agent: 'nova', generation: 'gen' } }
  const prompt = {
    id: 'question',
    status: 'pending',
    sessionKey: s.key,
    agentId: s.row.agent,
    questions: [
      {
        questionId: 'mode',
        question: '导出哪种文件？',
        options: [{ label: '表格', value: 'sheet' }, { label: '文本' }],
      },
    ],
  }
  const sent = []
  const board = {
    questionRevision: 0,
    sessions: new Map([['id', s]]),
    once: (_, fn) => fn(),
    info: () => ({ write: true }),
    emit() {},
    client: {
      request: async (method, body) => {
        if (method === 'question.list')
          return {
            questions: [
              prompt,
              { ...prompt, id: 'other', sessionKey: 'other' },
              { ...prompt, id: 'expired', expiresAtMs: 1 },
              { ...prompt, id: 'old', sessionId: 'old' },
            ],
          }
        assert.equal(method, 'question.resolve')
        sent.push(body)
        return { status: 'answered' }
      },
    },
  }
  const b = { id: 'id', generation: 'gen', confirm: true, responses: [{ choices: [0] }] }
  const list = () => questions(board, b, s)
  const submit = () => questions(board, b, s, true)
  return { board, s, prompt, sent, b, list, submit }
}
test('questions are scoped and a reused id or expired prompt rejects a stale answer', async () => {
  const { b, prompt, sent, list, submit } = form()
  const { prompts } = await list()
  assert.equal(prompts.length, 1)
  b.ref = prompts[0].ref
  prompt.questions[0].question = '新问题'
  await assert.rejects(submit, /已变化/)
  b.ref = (await list()).prompts[0].ref
  prompt.expiresAtMs = 1
  await assert.rejects(submit, /已结束/)
  assert.equal(sent.length, 0)
})
test('question validation rejects unchecked, unauthorized and ambiguous replies', async () => {
  const { s, b, board, sent, list, submit } = form()
  b.ref = (await list()).prompts[0].ref
  for (const choices of [[], [-1], [0, 1], [2], ['0']]) {
    b.responses = [{ choices }]
    await assert.rejects(submit, /选项/)
  }
  b.responses = [{ choices: [], custom: '任意' }]
  await assert.rejects(submit, /选项/)
  b.responses = [{ choices: [1] }]
  b.confirm = false
  await assert.rejects(submit, /不能提交/)
  b.confirm = true
  s.row.readOnly = true
  await assert.rejects(submit, /不能提交/)
  s.row.readOnly = false
  board.info = () => ({ write: false })
  await assert.rejects(submit, /不能提交/)
  b.generation = 'wrong'
  await assert.rejects(list, /切换/)
  assert.equal(sent.length, 0)
})
test('a session change while reading pending questions prevents a write', async () => {
  const { board, b, s, sent, list, submit } = form()
  b.ref = (await list()).prompts[0].ref
  const request = board.client.request
  board.client.request = (...params) => {
    board.sessions.set('id', { ...s, sid: 'other' })
    return request(...params)
  }
  await assert.rejects(submit, /切换/)
  assert.equal(sent.length, 0)
})
test('secret, bound resource and desktop forms stay in the control UI', async () => {
  for (const field of ['isSecret', 'secretStore', 'resource', 'desktop']) {
    const { prompt, b, sent, list, submit } = form()
    prompt.questions[0][field] = true
    const [item] = (await list()).prompts
    assert.deepEqual(item.items, [])
    assert.equal(item.special, true)
    b.ref = item.ref
    await assert.rejects(submit, /控制台/)
    assert.equal(sent.length, 0)
  }
})
test('free text and multi-line answers retain their gateway format', async () => {
  const { prompt, b, sent, list, submit } = form()
  prompt.questions = [
    {
      questionId: 'names',
      question: '列出站点',
      multiSelect: true,
      isOther: true,
      answerFormat: 'lines',
      options: [],
    },
  ]
  b.ref = (await list()).prompts[0].ref
  b.responses = [{ choices: [], custom: '东港\n\n南港 ' }]
  await submit()
  assert.deepEqual(sent[0].answers.answers.names, ['东港', '南港'])
})
test('one charge per model message, only actual tool evidence counts', () => {
  const call = (name, id, args) => ({ type: 'toolCall', id, name, arguments: args })
  const rows = messagesOf([
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '计划' },
        { type: 'text', text: '示例 skills/unrelated/SKILL.md' },
        call('read', '1', { path: 'skills/failed/SKILL.md' }),
        call('read', '2', { path: 'skills/seen/SKILL.md' }),
        call('dispatch_action', '3', { id: 'mcp:ocean:ocean__today' }),
        call('dispatch_action', '4', { id: 'read', input: { file_path: 'skills/weather/SKILL.md' } }),
      ],
      usage: { input: 3, output: 7, cacheRead: 4, cacheWrite: 1 },
    },
    ...['1', '2', '3', '4'].map((id) => ({
      role: 'toolResult',
      toolCallId: id,
      isError: id === '1',
      content: 'ok',
    })),
  ])
  assert.deepEqual(
    rows.flatMap((r) => (r.usage ? [r.usage.total] : [])),
    [15],
  )
  assert.deepEqual(
    rows.flatMap((r) => (r.tool?.skill ? [r.tool.skill] : [])),
    ['seen', 'weather'],
  )
  assert.deepEqual(
    rows.flatMap((r) => (r.tool?.mcp ? [r.tool.mcp] : [])),
    ['ocean / ocean__today'],
  )
  assert.equal(usageOf({ input: -1, output: '1' }), undefined)
  assert.equal(usageOf({ input: 10, cacheTelemetry: { state: 'unavailable' } }).missing, true)
})
test('named videos require the matching gateway projection or exact message authorization', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'deck-video-'))
  process.env.OPENCLAW_STATE_DIR = dir
  t.after(() => rm(dir, { recursive: true, force: true }))
  const folder = join(dir, 'media', 'outbound'),
    name = '潮汐 观测-01.mp4',
    path = join(folder, name)
  await mkdir(folder, { recursive: true })
  await writeFile(path, 'demo')
  const s = { key: 'agent:nova:demo', sid: 'same', row: { agent: 'nova' } }
  const msg = { role: 'assistant', content: 'MEDIA:' + path, __openclaw: { id: 'e', seq: 7 } }
  const p = { ...msg, __openclaw: { ...msg.__openclaw, media: [{ path, mimeType: 'video/mp4' }] } }
  assert.equal(messageFiles(msg)[0].path, path)
  assert.equal(messageFiles({ role: 'user', content: path }).length, 0)
  assert.equal(messageFiles({ ...msg, content: folder + '/../other.mp4' }).length, 0)
  assert.equal(messageFiles({ ...msg, content: '`' + path + '`' }).length, 1)
  const projected = messageFiles(p)
  assert.equal(projected.length, 1)
  assert.match(projected[0].path, /^deck-media:/)
  assert.equal((await readMedia({}, s, projected[0].path, async () => ({ messages: [p] }))).mime, 'video/mp4')
  const client = {
    request: async (method) => {
      if (method === 'chat.history') return { sessionId: s.sid, messages: [msg] }
      if (method === 'artifacts.list') return { attachments: { sessionId: 'different' } }
      throw Error('unexpected request ' + method)
    },
  }
  const open = (source) => resolvePreview({ home: dir }, client, s, dir, { path }, source)
  await assert.rejects(open(), /不属于/)
  await assert.rejects(open({ entryId: 'other', seq: 7 }), /不属于/)
  await assert.rejects(open({ entryId: 'e', seq: 8 }), /不属于/)
  await assert.rejects(open({ entryId: 'e', seq: 7 }), /切换/)
})
