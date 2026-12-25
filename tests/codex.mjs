import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import { Library } from '../server/library.mjs'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const home = await mkdtemp(join(tmpdir(), 'deck-engineer-'))
const project = join(home, 'Projects', '星图工作室')
await mkdir(project, { recursive: true })
await writeFile(join(project, 'package.json'), '{}')
const git = (...args) =>
  execFileSync('git', ['-c', 'user.name=Deck', '-c', 'user.email=deck@example.test', ...args], {
    cwd: project,
    env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1' },
  })
git('init', '-q', '-b', 'main')
git('add', '.')
git('commit', '-qm', '基础结构')
await writeFile(join(project, 'package.json'), '{"name":"example"}')
git('commit', '-qam', '加入项目名称')
const { b, calls, sessions } = fixture({ library: new Library(home, '') })
const rpc = b.client.request
const agent = {
  id: 'clawdex',
  name: 'Clawdex',
  model: { primary: 'openai/gpt-6.3-astra' },
  thinkingDefault: 'medium',
  thinkingLevels: ['low', 'medium', 'high'],
  agentRuntime: { id: 'codex' },
}
let installed = true,
  finish
b.client.request = async (method, p) => {
  if (method === 'agents.list' && installed) {
    const data = await rpc(method, p)
    return {
      ...data,
      agents: [
        ...data.agents,
        ...Array.from({ length: 19 }, (_, i) => ({ id: 'lab' + i, name: 'Lab ' + i })),
        { id: 'ken', name: 'Ken' },
        agent,
      ],
    }
  }
  if (method === 'chat.send') {
    const session = sessions.find((x) => x.key === p.sessionKey)
    assert.equal(session.agentId, 'ken')
    session.status = 'running'
    session.activeRunIds = [p.idempotencyKey]
    const payload = { sessionKey: session.key, runId: p.idempotencyKey }
    const result = await rpc(method, p)
    finish = () => {
      session.status = 'done'
      session.activeRunIds = []
      b.handlers.onEvent({ event: 'chat', payload: { ...payload, state: 'final' } })
    }
    return result
  }
  return rpc(method, p)
}
// Keep the real fixture's tool events and history, but wait to deliver the final
// event until the operator has left the conversation.
const forward = b.handlers.onEvent
let holding = true
b.handlers.onEvent = (e) => {
  if (holding && e.event === 'chat' && e.payload.state === 'final') return
  forward(e)
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (/GL_INVALID|shader error|Maximum update depth/.test(m.text())) errors.push(m.text().slice(0, 200))
})
page.setDefaultTimeout(18000)
const key = (k) => page.keyboard.press(k)
const shot = async (n) => {
  await page.waitForTimeout(900)
  if (process.env.SHOTS)
    await page.evaluate(async () => {
      for (let i = 0; i < 15; i++) await new Promise(requestAnimationFrame)
    })
  assert.deepEqual(errors, [])
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, n + '.png') })
}
const chat = page.locator('.chat textarea')
const review = page.locator('.libraryFoot .codexCall')
const sent = () => calls.filter(([m]) => m === 'chat.send')
try {
  await page.addInitScript(() =>
    localStorage.setItem('oc.deck:preferences', JSON.stringify({ quality: 0.85 })),
  )
  await page.goto(app.url)
  await page.waitForSelector('.port .codexCall')
  assert.equal((await b.overview()).agents.at(-1).runtime, 'codex')
  await page.waitForTimeout(1200)
  await key('m')
  await page.waitForSelector('.atlas input:focus')
  await page.keyboard.type('Clawdex')
  assert.match(await page.locator('.atlas .places .list').innerText(), /待机/)
  await key('Escape')
  if (await page.locator('.atlas').count()) await key('Escape')
  await page.waitForSelector('.atlas', { state: 'detached' })
  assert.equal(await page.locator('.flat').count(), 0)
  await key('Enter')
  await page.waitForSelector('.command input:focus')
  await key('Alt+c')
  assert.equal(await chat.count(), 0)
  await key('Escape')
  await key('Alt+c')
  await page.waitForSelector('.chat textarea:focus')
  await page.locator('.chat .nameBio').filter({ hasText: 'Ken' }).waitFor()
  assert.equal(await page.locator('.chat .engineerTag').count(), 0)
  await shot('codex-call')
  await page.getByRole('button', { name: '定位故障' }).click()
  assert.match(await chat.inputValue(), /复现/)
  await chat.fill('')
  await key('Escape')
  assert.equal(await page.locator('.target b').textContent(), 'Nova')
  await key('p')
  await page.locator('.libraryList .row').filter({ hasText: '星图工作室' }).click()
  await review.waitFor()
  assert.match(await review.innerText(), /Ken 审查/)
  await key('Alt+g')
  await page.locator('.gitPoint').nth(1).click()
  await page.locator('button.gitFile').filter({ hasText: 'package.json' }).click()
  await page.locator('.gitPatch').filter({ hasText: 'example' }).waitFor()
  await shot('git')
  await page.getByText('Ken 审查', { exact: true }).first().click()
  await page.waitForSelector('.chat textarea:focus')
  const draft = await chat.inputValue()
  assert.ok(
    draft.includes(project) &&
      draft.includes('只读审查') &&
      draft.includes('package.json') &&
      draft.includes('→'),
  )
  assert.equal(calls.filter(([m]) => m === 'sessions.create').length, 0)
  await chat.fill(draft + '保留我的备注')
  await key('Escape')
  await review.click()
  assert.equal(await chat.count(), 0)
  await key('Escape')
  await page.waitForSelector('dialog.facility', { state: 'detached' })
  await key('r')
  await page.locator('.port .codexCall').click()
  assert.equal(await chat.inputValue(), draft + '保留我的备注')
  assert.equal(sent().length, 0)
  await key('Enter')
  await page.waitForSelector('.stage[data-busy=true]')
  await shot('codex-work')
  assert.equal(sent().length, 1)
  assert.equal(calls.find(([m]) => m === 'sessions.create')[1].agentId, 'ken')
  assert.equal(sent()[0][1].message, draft + '保留我的备注')
  await key('Escape')
  await page.locator('.questDock').filter({ hasText: 'Ken' }).waitFor()
  holding = false
  finish()
  await page.locator('.returnSignal[data-landed]').filter({ hasText: 'Ken' }).waitFor()
  await shot('codex-report')
  await page.locator('.loot button').filter({ hasText: 'hello.md' }).first().click()
  await page.getByRole('heading', { name: '本地预览成功' }).waitFor()
  assert.equal(sent().length, 1)
  console.log('26 agents / draft preservation / scoped send / status / return / file preview ok')
  // A pending report deliberately takes priority over the selected agent for F.
  await key('Escape')
  await page.getByRole('button', { name: '收下汇报' }).click()
  await page.waitForSelector('.returnSignal', { state: 'detached' })
  b.client.codexBlocked = ['openai']
  await page.reload()
  await page.waitForSelector('.port .codexCall')
  await key('Alt+c')
  await page.waitForSelector('.chat textarea:focus')
  assert.equal(await page.locator('.codexWarning').count(), 0)
  assert.equal(sent().length, 1)
  await key('Escape')
  await page.waitForSelector('dialog.chat', { state: 'detached' })
  await key('2')
  await page.locator('.opticSearch input').fill('clawdex')
  await page.locator('.opticEntry').filter({ hasText: 'Clawdex' }).click()
  await page.waitForSelector('dialog[open]', { state: 'detached' })
  assert.equal(await page.locator('.target b').textContent(), 'Clawdex')
  assert.equal(await page.locator('.returnSignal').count(), 0)
  await key('f')
  await page.locator('.toast').filter({ hasText: '待机' }).waitFor()
  assert.equal(await page.locator('dialog[open]').count(), 0)
  assert.equal(sent().length, 1)
  b.readonly = true
  await page.reload()
  await page.waitForSelector('.port .codexCall')
  await key('f')
  await page.locator('.toast').filter({ hasText: '只读' }).waitFor()
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await key('Alt+c')
  await page.locator('dialog.vault').filter({ hasText: 'Ken' }).waitFor()
  assert.equal(await chat.count(), 0)
  installed = false
  await page.reload()
  await page.waitForSelector('.port .agent')
  await key('Alt+c')
  assert.equal(await page.locator('.codexCall,dialog').count(), 0)
  assert.deepEqual(errors, [])
  console.log('read-only and absent-agent behavior ok')
} finally {
  await browser.close()
  app.close()
  await rm(home, { recursive: true, force: true })
}
