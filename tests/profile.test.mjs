import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture } from './fixture.mjs'
import { tmpdir } from 'node:os'
import { mkdtemp, mkdir, writeFile, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { Library } from '../server/library.mjs'

test('agent scoped listing never returns other agents and passes filter and offset to the gateway', async () => {
  const { b, calls } = fixture()
  await b.overview()
  const page = await b.handle('agentpage', { agent: 'nova', filter: 'active', search: '文档', offset: 0 })
  assert.ok(page.sessions.length && page.sessions.every((s) => s.agent === 'nova'))
  const [m, q] = calls.at(-1)
  assert.equal(m, 'sessions.list')
  assert.equal(q.agentId, 'nova')
  assert.equal(q.search, '文档')
  assert.equal(q.activeOnly, true)
  await assert.rejects(b.handle('agentpage', { agent: 'some-other-id' }))
  await assert.rejects(b.handle('agentpage', { agent: 'nova', offset: -1 }))
})
test('guidance files are restricted to the agent list, secrets and paths stay server side', async () => {
  const { b } = fixture()
  await b.overview()
  b.client.request = async (m) => {
    if (m === 'agents.files.list')
      return {
        files: [{ name: 'SOUL.md', path: '/private/path' }, { name: '../escape.md' }, { name: '.env' }],
      }
    if (m === 'agents.files.get') return { file: { name: 'SOUL.md', content: 'trial' } }
    if (m === 'skills.status')
      return {
        skills: [
          {
            name: 'sample',
            eligible: true,
            disabled: true,
            filePath: '/private/path',
            configChecks: { token: 'not-for-ui' },
          },
        ],
      }
    throw Error('unexpected RPC')
  }
  const f = await b.handle('dossier', { agent: 'nova' })
  assert.equal(f.files.length, 1)
  assert.equal(f.files[0].path, undefined)
  await assert.rejects(b.handle('guide', { agent: 'nova', name: 'other.md' }))
  assert.equal((await b.handle('guide', { agent: 'nova', name: 'SOUL.md' })).content, 'trial')
  const skills = await b.handle('skills', { agent: 'nova' })
  assert.equal(skills.skills[0].enabled, false)
  assert.doesNotMatch(JSON.stringify(skills), /private|not-for-ui/)
})
test('relay rechecks permissions, never spoofs the receiving agent and requires confirmation', async () => {
  const { b, calls, log, sessions } = fixture()
  const d = await b.overview()
  const s = d.sessions[5]
  const send = {
    id: s.id,
    agent: 'nova',
    target: 'orbit',
    text: 'Internal sample only',
    confirm: true,
    requestId: randomUUID(),
  }
  let allowed = false
  const rpc = b.client.request
  b.client.request = async (m, p) =>
    m === 'tools.effective'
      ? {
          agentId: 'nova',
          groups: [{ id: 'core', tools: [{ id: 'sessions_send' }] }],
          toolAccess: { tools: [{ id: 'sessions_send', status: allowed ? 'allowed' : 'excluded' }] },
        }
      : rpc(m, p)
  assert.equal((await b.handle('arsenal', send)).relay, false)
  await assert.rejects(b.handle('relay', { ...send, requestId: randomUUID() }))
  allowed = true
  for (const x of [
    { confirm: false },
    { agent: 'orbit' },
    { target: 'nova' },
    { target: 'nobody' },
    { id: d.sessions[0].id },
    { text: ' ' },
  ])
    await assert.rejects(b.handle('relay', { ...send, ...x, requestId: randomUUID() }))
  b.readonly = true
  await assert.rejects(b.handle('relay', send))
  b.readonly = false
  assert.ok(!calls.some(([m]) => m === 'chat.send'))
  await Promise.all([b.handle('relay', send), b.handle('relay', send)])
  const sent = calls.filter(([m]) => m === 'chat.send')
  assert.equal(sent.length, 1)
  assert.equal(sent[0][1].sessionKey, sessions[5].key)
  assert.equal(sent[0][1].deliver, false)
  assert.equal(JSON.stringify(log).includes(send.text), false)
  const [receipt] = b.orders.list(b)
  assert.deepEqual(
    [receipt.kind, receipt.agent, receipt.to, receipt.text],
    ['relay', 'nova', 'orbit', send.text],
  )
  assert.equal((await b.handle('order', { ref: receipt.ref })).turn.text, sent[0][1].message)
})
test('task paths and bare sibling image links work when session storage cannot resolve them', async () => {
  const home = await mkdtemp(join(tmpdir(), 'deck-session-test-'))
  const dir = join(home, 'mytasks', 'case')
  await mkdir(join(dir, 'nested'), { recursive: true })
  await writeFile(join(dir, 'REPORT.md'), '# Sample')
  await writeFile(join(dir, 'nested', 'bg.jpg'), 'image')
  await symlink(join(dir, 'nested', 'bg.jpg'), join(dir, 'redirect.jpg'))
  const { b } = fixture({ library: new Library(home, '') })
  const {
    sessions: [{ id }],
  } = await b.overview()
  b.client.request = async () => {
    throw Error('session file not found')
  }
  const hints = ['mytasks/case/REPORT.md']
  assert.equal((await b.handle('preview', { id, path: hints[0] })).content, '# Sample')
  const image = await b.handle('preview', { id, hints, path: 'bg.jpg' })
  assert.equal(image.local, join(dir, 'nested', 'bg.jpg'))
  await assert.rejects(b.handle('preview', { id, path: 'bg.jpg' }))
  await assert.rejects(b.handle('preview', { id, path: 'redirect.jpg', hints }))
  await assert.rejects(b.handle('preview', { id, path: 'mytasks/case/../../file' }))
  await writeFile(join(dir, 'bg.jpg'), 'image2')
  const multi = await b.handle('preview', { id, hints, path: 'bg.jpg' })
  assert.equal(multi.choices.length, 2)
  assert.equal(multi.content, undefined)
})
test('skill manual with agent-scoped references, hover excerpt, refresh and verified content', async () => {
  const { b } = fixture({ readonly: true })
  await b.overview()
  const path = '/private/path/sample/SKILL.md'
  const content = '---\nname: sample\n---\n# Sample\n' + '正文'.repeat(550)
  let changed = false,
    wrong = false
  const requests = []
  b.client.request = async (m, p) => {
    if (m === 'skills.status')
      return {
        agentId: p.agentId,
        skills: changed ? [] : [{ name: 'sample', filePath: path, eligible: true }],
      }
    assert.equal(m, 'skills.files.get')
    requests.push(p)
    return { name: 'sample', path: wrong ? '/other/SKILL.md' : path, content }
  }
  const agent = 'nova'
  const list = await b.handle('skills', { agent })
  const ref = list.skills[0].manual
  assert.ok(ref)
  assert.ok(!JSON.stringify(list).includes(path))
  await assert.rejects(b.handle('skillfile', { agent: 'orbit', ref }))
  await assert.rejects(b.handle('skillfile', { agent, ref: path }))
  assert.equal(requests.length, 0)
  const peek = await b.handle('skillfile', { agent, ref, excerpt: true, path: '/other/SKILL.md' })
  assert.equal(peek.excerpt.length, 620)
  assert.match(peek.excerpt, /^# Sample/)
  assert.deepEqual(requests[0], { agentId: agent, path })
  const full = await b.handle('skillfile', { agent, ref })
  assert.equal(full.content, content)
  assert.ok(!JSON.stringify(full).includes(path))
  wrong = true
  await assert.rejects(b.handle('skillfile', { agent, ref }), /归属/)
  changed = true
  b.handlers.onEvent({ event: 'skills.changed' })
  await assert.rejects(b.handle('skillfile', { agent, ref }), /刷新/)
  assert.equal(requests.length, 3)
})

test('tool inventory keeps per-session MCP groups, permissions and safe discovery notices', async () => {
  const { b } = fixture()
  await b.overview()
  const { sessions } = await b.handle('agentpage', { agent: 'nova' })
  const id = sessions[0].id
  const q = { id, agent: 'nova' }
  b.client.request = async (m) => {
    assert.equal(m, 'tools.effective')
    return {
      agentId: 'nova',
      groups: [
        { id: 'core', tools: Array.from({ length: 1501 }, (_, i) => ({ id: 'local-' + i })) },
        { id: 'mcp', label: 'builtin', tools: [{ id: 'one', deniedBySession: true }] },
        { id: 'mcp', tools: [{ id: 'two', mcpServer: 'station', mcpToolName: 'read' }] },
        {
          id: 'plugin',
          tools: [
            { id: 'three', source: 'mcp' },
            { id: 'four', mcpServer: 'data' },
          ],
        },
        { source: 'mcp', tools: [{ id: 'five' }] },
      ],
      toolAccess: { tools: [{ id: 'three', status: 'unavailable' }] },
      notices: [
        { id: 'mcp-not-yet-listed' },
        { id: 'mcp-not-yet-connected' },
        { id: 'mcp-stale-catalog' },
        { id: 'mcp-server-diagnostic:private-data', message: 'private-data' },
        { id: 'unrecognized', message: 'private-data' },
      ],
    }
  }
  const result = await b.handle('arsenal', q)
  const all = result.tools.filter((t) => t.source === 'mcp')
  assert.equal(all.length, 5)
  assert.equal(all[1].provider, 'station')
  assert.equal(all[1].name, 'read')
  assert.deepEqual(
    all.map((t) => t.enabled),
    [false, true, false, true, true],
  )
  assert.deepEqual(result.signals, ['listing', 'offline', 'stale', 'partial'])
  assert.ok(!JSON.stringify(result).includes('private-data'))
  assert.deepEqual(await b.handle('arsenal', { ...q, countOnly: true }), { count: 5 })
  await assert.rejects(b.handle('arsenal', { id, agent: 'atlas', countOnly: true }), /请选择/)
})
