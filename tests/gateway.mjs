// Integration only. Real OpenClaw in a disposable HOME with a local, deterministic chat endpoint.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { writeFileSync, mkdtempSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { connect, cronWrite } from '../server/gateway.mjs'
import { Board } from '../server/board.mjs'
const root = mkdtempSync(join(tmpdir(), 'deck-test-'))
const state = join(root, '.openclaw')
mkdirSync(state, { mode: 0o700 })
const token = randomUUID()
const model = createServer(async (req, res) => {
  for await (const chunk of req) {
  }
  if (!req.url.endsWith('/chat/completions')) {
    res.writeHead(404)
    res.end()
    return
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  for (const [delta, finish_reason] of [
    [{ role: 'assistant', content: 'DECK_OK' }, null],
    [{}, 'stop'],
  ])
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
        models: [{ id: 'local-test', name: 'Test' }],
      },
    },
  },
  tools: { profile: 'minimal', deny: ['group:runtime', 'group:fs', 'group:web'] },
  browser: { enabled: false },
}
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
const b = new Board({
  cronWrite,
  emit: (name, event) => {
    if (name === 'chat') lastChat = event
  },
})
try {
  await delay(2400)
  b.client = await connect(b.handlers)
  for (let i = 0; i < 80 && !b.online && child.exitCode == null; i++) await delay(500)
  assert.ok(b.online, b.error)
  const data = await b.overview()
  console.log('Gateway', data.version, b.scopes, data.errors)
  const { id } = await b.handle('create', { agent: data.defaultId, requestId: randomUUID() })
  console.log('session created')
  const result = await b.handle('send', { id, text: 'Reply DECK_OK', requestId: randomUUID() })
  console.log('send accepted', !!result.run)
  for (let i = 0; i < 35 && !['final', 'error'].includes(lastChat?.state); i++) await delay(500)
  const { messages } = await b.handle('history', { id })
  console.log(
    'chat event',
    lastChat?.state,
    lastChat?.error || '',
    messages.map((m) => [m.role, m.text.slice(0, 100)]),
  )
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
  b.client?.stop()
  child.kill('SIGTERM')
  model.close()
  model.closeAllConnections()
  setTimeout(() => {
    if (child.exitCode === null) child.kill('SIGKILL')
  }, 8000).unref()
}
