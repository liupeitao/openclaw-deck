import { samples } from './samples.mjs'
// Integration only. Real OpenClaw in a disposable HOME with a local, deterministic chat endpoint.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { readdirSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { connect, cronWrite, compactSession, changePath, fullAccess } from '../server/gateway.mjs'
import { Board } from '../server/board.mjs'
import { approvalChannel } from '../server/approvals.mjs'
import { testPdf } from './fixture.mjs'
const root = mkdtempSync(join(tmpdir(), 'deck-test-'))
const state = join(root, '.openclaw')
mkdirSync(state, { mode: 0o700 })
const token = randomUUID()
let called = false
let onActive
const model = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
  }
  if (!req.url.endsWith('/chat/completions')) {
    res.writeHead(404)
    res.end()
    return
  }
  console.log('model call', JSON.parse(raw).model)
  if (onActive && raw.includes('active check') && JSON.parse(raw).tools?.length) {
    onActive()
    onActive = undefined
    await delay(800)
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const wantsTool = !called && JSON.parse(raw).tools?.some((t) => t.function?.name === 'tool_search')
  console.log(
    'tools',
    JSON.parse(raw)
      .tools?.map((t) => t.function.name)
      ?.slice(0, 5),
    wantsTool,
  )
  called ||= wantsTool
  if (wantsTool) {
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'local',
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: 'local-alt',
          choices: [
            {
              index: 0,
              delta: {
                role: 'assistant',
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_123',
                    type: 'function',
                    function: { name: 'tool_search', arguments: '{"query":"session_status"}' },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        }) +
        '\n\n',
    )
    res.end('data: [DONE]\n\n')
    return
  }
  for (const [delta, finish_reason] of [
    [{ role: 'assistant', content: 'DECK_' }, null],
    [{ content: 'OK' }, null],
    [{}, 'stop'],
  ]) {
    await delay(400)
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'local',
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: 'local-test',
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        '\n\n',
    )
  }
  res.end('data: [DONE]\n\n')
})
await new Promise((ok) => model.listen(0, '127.0.0.1', ok))
const tmp = createServer()
await new Promise((ok) => tmp.listen(0, '127.0.0.1', ok))
const port = tmp.address().port
await new Promise((ok) => tmp.close(ok))
const config = {
  gateway: {
    port,
    mode: 'local',
    bind: 'loopback',
    auth: { mode: 'token', token },
    controlUi: { enabled: false },
  },
  discovery: { mdns: { mode: 'off' } },
  agents: {
    defaults: {
      model: { primary: 'test/local-test' },
      workspace: join(root, 'workspace'),
      skipBootstrap: true,
    },
  },
  models: {
    providers: {
      test: {
        baseUrl: 'http://127.0.0.1:' + model.address().port + '/v1',
        api: 'openai-completions',
        apiKey: 'local',
        models: [
          { id: 'local-test', name: 'Test', reasoning: true },
          { id: 'local-alt', name: 'Alt', reasoning: true },
        ],
      },
    },
  },
  tools: { profile: 'minimal', deny: ['group:runtime', 'group:fs', 'group:web'] },
  browser: { enabled: false },
}
const demoSkill = join(root, 'workspace', 'skills', 'deck-tide-chart')
mkdirSync(demoSkill, { recursive: true })
writeFileSync(
  join(demoSkill, 'SKILL.md'),
  '---\nname: deck-tide-chart\ndescription: Show the test tide chart.\nuser-invocable: true\n---\nReturn a test chart.\n',
)
writeFileSync(join(state, 'openclaw.json'), JSON.stringify(config))
const env = {
  PATH: process.env.PATH,
  HOME: root,
  OPENCLAW_HOME: root,
  OPENCLAW_STATE_DIR: state,
  OPENCLAW_CONFIG_PATH: join(state, 'openclaw.json'),
  OPENCLAW_GATEWAY_PORT: String(port),
  OPENCLAW_DISABLE_BONJOUR: '1',
  OPENCLAW_GATEWAY_TOKEN: token,
  OPENCLAW_SKIP_CHANNELS: '1',
}
Object.assign(process.env, env)
const child = spawn('openclaw', ['gateway', 'run', '--port', String(port)], {
  env,
  cwd: root,
  stdio: ['ignore', 'pipe', 'pipe'],
})
let log = '',
  lastChat
for (const stream of [child.stderr, child.stdout])
  stream.on('data', (buf) => (log = (log + buf.toString()).slice(-4000)))
const events = []
let proposer
const b = new Board({
  cronWrite,
  compactSession,
  changePath,
  fullAccess,
  emit: (name, event) => {
    if (name === 'chat') {
      lastChat = event
      events.push(event)
      console.log('event', event.state, event.tool?.name, event.tool?.phase, event.text?.length)
    }
  },
})
try {
  await delay(2400)
  b.client = await connect(b.handlers)
  for (let i = 0; i < 80 && !b.online && child.exitCode == null; i++) await delay(500)
  assert.ok(b.online, b.error)
  const data = await b.overview()
  console.log('Gateway', data.version, b.scopes, data.errors)
  // This gateway has a disposable HOME and no command executor. Exercise a
  // denial all the way through the gateway, independently of the model.
  const notice = Promise.withResolvers()
  b.approval = approvalChannel(connect, notice.resolve)
  assert.deepEqual((await b.handle('approvals', {})).items, [])
  const proposal = randomUUID()
  await new Promise((resolve, reject) => {
    connect({ scopes: ['operator.approvals'], caps: [], onHelloOk: resolve, onConnectError: reject }).then(
      (c) => {
        proposer = c
      },
      reject,
    )
  })
  const pending = proposer
    .request('exec.approval.request', {
      id: proposal,
      host: 'gateway',
      command: 'echo DECK_APPROVAL',
      agentId: data.defaultId,
      timeoutMs: 10000,
    })
    .then(
      (value) => ({ value }),
      (error) => ({ error }),
    )
  const early = await Promise.race([notice.promise, pending])
  if (early) throw early.error || Error('Approval notice missing')
  const item = (await b.handle('approvals', {})).items.find((row) => row.id === proposal)
  assert.ok(
    item?.allowed.includes('deny') && item.command === 'echo DECK_APPROVAL',
    'Missing pending command',
  )
  assert.ok(
    (await b.handle('approvals', { id: proposal, decision: 'deny', confirm: true, stamp: item.stamp })).ok,
  )
  assert.equal((await pending).value?.decision, 'deny')
  assert.equal((await b.handle('approvals', {})).items.length, 0)
  b.approval.stop()
  proposer.stop()
  proposer = undefined
  console.log('Approval notice, listing and denial confirmed')
  const { id } = await b.handle('create', { agent: data.defaultId, requestId: randomUUID() })
  console.log('session created')
  const catalog = await b.handle('models', { id })
  const alt = catalog.models.find((m) => m.id === 'test/local-alt')
  console.log('catalog', catalog.models.length, alt)
  assert.ok(alt)
  mkdirSync(join(root, 'workspace'), { recursive: true })
  writeFileSync(join(root, 'workspace', 'example.md'), 'Deck file example')
  writeFileSync(join(root, 'workspace', 'AGENTS.md'), '# Deck integration check')
  const agent = data.defaultId
  const files = await b.handle('dossier', { agent })
  assert.ok(files.files.some((f) => f.name === 'AGENTS.md' && !f.missing))
  const guide = await b.handle('guide', { agent, name: 'AGENTS.md' })
  assert.match(guide.content, /Deck integration check/)
  const scoped = await b.handle('agentpage', { agent })
  assert.ok(scoped.sessions.some((s) => s.id === id))
  console.log('profile, guide and filtered sessions ok')
  const targetSession = scoped.sessions.find((row) => row.id === id)
  const { commands } = await b.handle('commands', { agent, id, generation: targetSession.generation })
  assert.ok(commands.some((c) => c.id === 'status'))
  const known = commands.find((c) => c.id.replaceAll('_', '-') === 'deck-tide-chart')
  console.log('Isolated command catalog', known, commands.filter((c) => c.skill).length)
  assert.ok(known?.skill)
  const before = b.questionRevision
  const ask = await b.client.request('question.request', {
    id: 'ask_' + randomUUID().replaceAll('-', ''),
    agentId: agent,
    sessionKey: b.sessions.get(id).key,
    questions: [
      {
        questionId: 'color',
        header: 'Color',
        question: 'Pick a color',
        options: [{ label: 'Blue' }, { label: 'Green' }],
        isOther: true,
      },
    ],
    timeoutMs: 20000,
  })
  const request = { id, generation: targetSession.generation }
  const { prompts } = await b.handle('questions', request)
  assert.ok(b.questionRevision > before, 'missing question.requested event')
  assert.equal(prompts[0].items[0].header, 'Color')
  assert.deepEqual(
    await b.handle('answer', {
      ...request,
      ref: prompts[0].ref,
      responses: [{ choices: [0] }],
      confirm: true,
    }),
    { answered: true },
  )
  const answered = await b.client.request('question.waitAnswer', { id: ask.id })
  assert.deepEqual(answered.answers.answers.color, ['Blue'])
  console.log('Commands and question round trip passed', commands.length)
  const file = await b.handle('preview', { id, path: 'example.md' })
  assert.equal(file.content, 'Deck file example')
  console.log('preview ok')
  writeFileSync(join(root, 'workspace', 'sample.pdf'), testPdf())
  const pdf = await b.handle('preview', { id, path: join(root, 'workspace', 'sample.pdf') })
  console.log('pdf', pdf.base64, pdf.mime)
  assert.ok(pdf.base64 && pdf.mime === 'application/pdf')
  writeFileSync(
    join(root, 'workspace', 'sample.png'),
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  )
  const png = await b.handle('preview', { id, path: 'sample.png' })
  assert.ok(png.base64 && png.mime === 'image/png')
  console.log('image ok')
  const filesToSend = await samples()
  for (const [name, bytes] of Object.entries(filesToSend)) {
    writeFileSync(join(root, 'workspace', name), bytes)
    const preview = await b.handle('preview', { id, path: name })
    console.log('workspace preview', name, preview.mime, preview.base64)
    assert.ok(preview.base64 && Buffer.from(preview.content, 'base64').equals(bytes), name)
  }
  const attachments = Object.entries(filesToSend).map(([fileName, bytes]) => ({
    fileName,
    content: bytes.toString('base64'),
  }))
  const result = await b.handle('send', {
    id,
    model: alt.id,
    thinking: alt.levels.find((l) => l === 'low'),
    text: 'Reply DECK_OK',
    attachments,
    requestId: randomUUID(),
  })
  console.log('send accepted', !!result.run)
  for (let i = 0; i < 35 && !['final', 'error'].includes(lastChat?.state); i++) await delay(500)
  const { messages } = await b.handle('history', { id })
  const received = messages.find((m) => m.role === 'user' && m.files)?.files
  assert.equal(received?.length, attachments.length, 'attachment count')
  const uploadOrigin = messages.find((m) => m.role === 'user')?.source
  assert.ok(uploadOrigin)
  const index = await b.handle('artifacts', { id })
  assert.ok(received.every((f) => index.files.some((item) => item.path === f.path)))
  const fromMessage = await b.handle('preview', { id, source: uploadOrigin, path: 'example.md' })
  assert.equal(fromMessage.content, 'Deck file example')
  for (const a of received) {
    const f = await b.handle('preview', { id, path: a.path })
    assert.equal(f.name, a.name)
    assert.ok(f.base64 && Buffer.from(f.content, 'base64').equals(filesToSend[a.name]), a.name)
    assert.equal(f.local, undefined)
  }
  const mediaDir = join(state, 'media', 'inbound')
  const first = readdirSync(mediaDir).find((name) => name.endsWith('.png'))
  assert.ok(first)
  for (const path of ['media://inbound/' + first, 'file://' + join(mediaDir, first)]) {
    const f = await b.handle('preview', { id, path })
    assert.equal(f.content, filesToSend['地图.png'].toString('base64'))
  }
  console.log('Verified attachment round trips', received.length, 'and media/file URLs')
  console.log(
    'chat event',
    lastChat?.state,
    lastChat?.error || '',
    messages.map((m) => [m.role, m.tool?.name || m.text.slice(0, 100)]),
  )
  const chunks = events.filter((e) => e.state === 'delta').map((e) => e.text)
  assert.ok(chunks.includes('DECK_') && chunks.includes('DECK_OK'), 'show the second packet before final')
  assert.ok(events.some((e) => e.tool?.phase === 'running'))
  assert.ok(events.some((e) => e.tool?.phase === 'done'))
  assert.equal(lastChat.state, 'final')
  assert.ok(messages.some((m) => m.tool?.name === 'tool_search' && m.tool?.output))
  assert.ok(!events.some((e) => e.state === 'status' || (e.state === 'delta' && !e.text)))
  const receipt = await b.handle('order', { ref: result.ref })
  assert.equal(receipt.session?.id, id)
  assert.equal(receipt.turn?.text, 'Reply DECK_OK')
  assert.match(receipt.answer, /DECK_OK/)
  console.log('receipt links directly to the user turn')
  const newSession = await b.handle('create', {
    agent: data.defaultId,
    model: alt.id,
    thinking: 'high',
    requestId: randomUUID(),
  })
  const created = (await b.overview()).sessions.find((s) => s.id === newSession.id)
  console.log('model on create', created?.modelId, created?.thinking)
  assert.ok(created?.modelId.includes('local-alt'))
  assert.equal(created?.thinking, 'high')
  const outcome = await b.handle('compact', {
    id: newSession.id,
    agent: data.defaultId,
    confirm: true,
    requestId: randomUUID(),
  })
  assert.equal(outcome.compacted, false)
  assert.ok(outcome.reason)
  console.log('verified empty transcript compaction response')
  const history = await b.client.request('chat.history', { sessionKey: b.sessions.get(id).key, limit: 1 })
  assert.ok(history.olderCursor || history.nextOffset)
  const older = await b.handle('history', {
    id,
    ...(history.olderCursor ? { cursor: history.olderCursor } : { offset: history.nextOffset }),
  })
  assert.ok(older.messages.length)
  console.log('Older gateway history page passed')
  const original = (await b.overview()).sessions.find((r) => r.id === id)
  const target = { id, generation: original.generation, agent: original.agent }
  const user = messages.find((m) => m.role === 'user')
  assert.ok(user.rewind)
  const back = await b.handle('rewind', {
    ...target,
    ref: user.rewind,
    confirm: true,
    requestId: randomUUID(),
  })
  assert.equal(back.text, 'Reply DECK_OK')
  assert.equal(back.files.length, attachments.length)
  for (const file of back.files) assert.ok(Buffer.from(file.data, 'base64').equals(filesToSend[file.name]))
  assert.equal((await b.handle('history', target)).messages.length, 0)
  const { versions } = await b.handle('versions', target)
  assert.ok(versions.length && !versions[0].active)
  const exported = join(root, 'outside-report.md')
  writeFileSync(exported, 'scoped export')
  const edited = await b.handle('send', {
    ...target,
    text: 'Reply DECK_OK to the edited note [report](' + exported + ')',
    requestId: randomUUID(),
  })
  const finished = () => events.some((e) => e.run === edited.run && e.state === 'final')
  for (let i = 0; i < 80 && !finished(); i++) await delay(250)
  assert.ok(finished())
  const editedPage = await b.handle('history', target)
  const origin = editedPage.messages.find((m) => m.role === 'user')?.source
  assert.ok(origin)
  const report = await b.handle('preview', { ...target, path: exported, source: origin })
  assert.equal(report.content, 'scoped export')
  assert.ok(editedPage.messages.some((m) => m.role === 'user' && m.text.includes('edited note')))
  const next = await b.handle('versions', target)
  assert.ok(next.versions.some((v) => v.active))
  const prior = next.versions.find((v) => !v.active && v.count === versions[0].count)
  assert.ok(prior)
  await b.handle('restore', { ...target, ref: prior.ref, confirm: true, requestId: randomUUID() })
  assert.ok((await b.handle('versions', target)).versions.some((v) => v.active))
  const restored = await b.handle('history', target)
  assert.ok(!restored.messages.some((m) => m.text.includes('edited note')))
  assert.equal(restored.messages.find((m) => m.role === 'user').files.length, attachments.length)
  assert.ok(restored.messages.some((m) => m.role === 'assistant' && m.text.includes('DECK_OK')))
  console.log('Rewind, original editor text and attachments, and version switch passed')
  const patchMode = async (row, permission) => {
    await b.handle('permission', {
      id: row.id,
      generation: row.generation,
      confirm: true,
      previous: row.permission,
      permission,
      requestId: randomUUID(),
    })
    const after = (await b.overview()).sessions.find((s) => s.id === row.id)
    assert.equal(after.permission, permission)
    return after
  }
  let check = created
  for (const mode of ['read-only', 'guarded', 'workspace', 'full', null]) check = await patchMode(check, mode)
  console.log('All permission modes confirmed in isolated workspace')
  const groups = await b.handle('groups', {})
  assert.ok(Array.isArray(groups.groups))
  await b.handle('group', {
    id: check.id,
    generation: check.generation,
    previous: check.group,
    group: 'Docs',
    confirm: true,
    requestId: randomUUID(),
  })
  const grouped = await b.handle('agentpage', { agent, filter: 'group:Docs', offset: 0 })
  assert.ok(grouped.sessions.some((s) => s.id === check.id && s.group === 'Docs'))
  const branch = await b.handle('create', {
    agent,
    parent: check.id,
    parentGeneration: check.generation,
    parentPermission: check.permission,
    confirm: true,
    requestId: randomUUID(),
  })
  const nested = (await b.overview()).sessions.find((s) => s.id === branch.id)
  assert.equal(nested.parent, check.id)
  assert.equal(nested.group, 'Docs')
  {
    const groups = await b.handle('agentgroups', { agent, offset: 0 })
    assert.ok(groups.groups.includes('Docs'))
    const ref = { id: check.id, generation: check.generation }
    const sessionKey = b.sessions.get(check.id).key
    // Seed a card only on this disposable gateway. Deck itself never writes a plan.
    await b.client.request('progressCard.put', {
      sessionKey,
      agentId: agent,
      markdown: 'Mock progress',
      plan: [{ step: 'Verify', status: 'completed' }],
    })
    const sectionMs = {}
    const start = performance.now()
    const details = await b.handle('sessioncontext', ref, ({ part }) => {
      sectionMs[part] = Math.round(performance.now() - start)
    })
    console.log('Isolated context response times (ms)', sectionMs)
    assert.equal(details.plan?.steps[0]?.step, 'Verify')
    assert.ok(details.children.some((r) => r.id === nested.id))
    console.log('Isolated group catalog, progress card and direct child confirmed')
  }
  {
    const sibling = await b.handle('create', {
      agent,
      sibling: check.id,
      siblingGeneration: check.generation,
      group: 'Docs',
      confirm: true,
      requestId: randomUUID(),
    })
    const ref = { id: sibling.id, generation: sibling.generation }
    const manage = (action, extra) =>
      b.handle(action, { ...ref, confirm: true, requestId: randomUUID(), ...extra })
    const item = (await b.overview()).sessions.find((s) => s.id === sibling.id)
    assert.equal(item.group, 'Docs')
    assert.ok(!item.parent)
    assert.ok((await b.handle('sessionid', ref)).sessionId)
    await manage('rename', { name: 'Deck lifecycle' })
    assert.equal((await b.overview()).sessions.find((s) => s.id === item.id).title, 'Deck lifecycle')
    await manage('archive', { previous: false, archived: true })
    const archive = () => b.handle('agentpage', { agent, filter: 'archived', offset: 0 })
    assert.ok((await archive()).sessions.some((s) => s.id === item.id && s.archived))
    const archivedDocs = await b.handle('agentpage', { agent, filter: 'archived:Docs', offset: 0 })
    assert.ok(archivedDocs.sessions.some((s) => s.id === item.id && s.archived && s.group === 'Docs'))
    assert.ok((await b.handle('agentgroups', { agent, archived: true })).groups.includes('Docs'))
    await manage('archive', { previous: true, archived: false })
    assert.ok((await b.overview()).sessions.some((s) => s.id === item.id && !s.archived))
    await manage('delete', { previous: false })
    assert.ok(!(await archive()).sessions.some((s) => s.id === item.id))
  }
  console.log('Native group, child, same-group, rename, archive, restore and delete confirmed')
  const active = Promise.withResolvers()
  onActive = active.resolve
  const send = (text, queueMode) =>
    b.handle('send', {
      text,
      id: nested.id,
      generation: nested.generation,
      queueMode,
      requestId: randomUUID(),
    })
  const primary = await send('Reply DECK_OK for the active check')
  await Promise.race([
    active.promise,
    delay(12000, undefined, { ref: false }).then(() => {
      throw Error('Missing active run')
    }),
  ])
  const supplement = await send('Also check the second note', 'steer')
  assert.ok(supplement.followUp)
  assert.equal(primary.run, supplement.run)
  for (let i = 0; i < 100 && !events.some((e) => e.id === nested.id && e.state === 'final'); i++)
    await delay(200)
  assert.ok(events.some((e) => e.id === nested.id && e.state === 'final'))
  assert.ok(events.filter((e) => e.id === nested.id).every((e) => e.run === primary.run))
  const historyAfter = await b.handle('history', { id: nested.id })
  assert.ok(historyAfter.messages.some((m) => m.role === 'user' && m.text.includes('second note')))
  console.log('Active run steering confirmed')
  let admin
  const job = await new Promise((resolve, reject) => {
    connect({
      scopes: ['operator.admin'],
      onConnectError: reject,
      onHelloOk: () =>
        admin
          .request('cron.add', {
            name: 'Deck verification',
            enabled: false,
            sessionTarget: 'isolated',
            schedule: { kind: 'every', everyMs: 3600000 },
            payload: { kind: 'agentTurn', message: 'DECK_OK' },
            delivery: { mode: 'none' },
          })
          .then(resolve, reject),
    }).then((c) => {
      admin = c
    }, reject)
  })
  admin.stop()
  console.log('test job created')
  const j = (await b.overview()).jobs.find((j) => j.id === job.id)
  await b.handle('toggle', { id: j.id, enabled: true, rev: j.rev, requestId: randomUUID(), confirm: true })
  const j2 = (await b.overview()).jobs.find((j) => j.id === job.id)
  assert.equal(j2.enabled, true)
  console.log('Cron toggle passed')
  await b.handle('run', { id: j.id, rev: j2.rev, requestId: randomUUID(), confirm: true })
  console.log('Cron run accepted')
  assert.ok(messages.some((m) => m.role === 'assistant' && m.text.includes('DECK_OK')))
} catch (err) {
  console.error(log.slice(-450).replaceAll(token, '***'), err.message)
  process.exitCode = 1
} finally {
  proposer?.stop()
  b.approval?.stop()
  b.client?.stop()
  child.kill('SIGTERM')
  model.close()
  model.closeAllConnections()
  setTimeout(() => {
    if (child.exitCode === null) child.kill('SIGKILL')
  }, 8000).unref()
}
