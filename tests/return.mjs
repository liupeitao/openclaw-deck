import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
const compacted = []
const { b, sessions } = fixture({
  compactSession: async (key) => {
    compacted.push(key)
    return { ok: true, compacted: true }
  },
})
sessions[0].status = 'done'
sessions[0].activeRunIds = []
const rpc = b.client.request
const transcript = new Map(),
  received = []
b.client.request = async (method, p) => {
  if (method === 'chat.history' && transcript.has(p.sessionKey))
    return { messages: transcript.get(p.sessionKey) }
  if (method !== 'chat.send') return rpc(method, p)
  const messages = transcript.get(p.sessionKey) || []
  messages.push({ role: 'user', content: p.message, timestamp: Date.now() })
  transcript.set(p.sessionKey, messages)
  const s = sessions.find((x) => x.key === p.sessionKey)
  s.status = 'running'
  s.activeRunIds = [p.idempotencyKey]
  received.push(p)
  return { runId: p.idempotencyKey }
}
function tool(n, name, phase = 'start') {
  const { sessionKey, idempotencyKey: runId } = received[n]
  b.handlers.onEvent({
    event: 'agent',
    payload: { sessionKey, runId, stream: 'tool', data: { name, toolCallId: runId + '-1', phase } },
  })
}
function delta(n, content) {
  const { sessionKey, idempotencyKey: runId } = received[n]
  b.handlers.onEvent({ event: 'chat', payload: { sessionKey, runId, state: 'delta', message: { content } } })
}
function finish(n, content, error = false) {
  const { sessionKey, idempotencyKey: runId } = received[n]
  const s = sessions.find((x) => x.key === sessionKey)
  s.status = error ? 'error' : 'done'
  s.activeRunIds = []
  if (!error) transcript.get(sessionKey).push({ role: 'assistant', content, timestamp: Date.now() })
  b.handlers.onEvent({
    event: 'chat',
    payload: {
      sessionKey,
      runId,
      state: error ? 'error' : 'final',
      errorMessage: error ? content : undefined,
    },
  })
}
// The final event and history can arrive before the first idle snapshot.
const resumeSnapshots = Promise.withResolvers()
let holdRefresh = false
const overview = b.overview.bind(b)
b.overview = async () => {
  if (holdRefresh) await resumeSnapshots.promise
  return overview()
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(19000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (/GL_INVALID|shader error|Maximum update depth/.test(m.text())) errors.push(m.text().slice(0, 200))
})
const key = (k) => page.keyboard.press(k)
const shot = async (n) => {
  if (process.env.SHOTS) {
    await page.waitForTimeout(360)
    await page.screenshot({ path: process.env.SHOTS + '/' + n + '.png' })
  }
}
const waitText = (sel, text) => page.locator(sel).filter({ hasText: text }).first().waitFor()
const esc = async () => key('Escape')
const bar = '.command input'
const submit = async (s) => {
  await page.fill(bar, s)
  await key('Enter')
}
try {
  await page.addInitScript(() => localStorage.setItem('oc.deck:preferences', JSON.stringify({ quality: 1 })))
  await page.goto(app.url)
  await page.waitForSelector('.agent')
  await page.waitForTimeout(950)
  for (const [agent, text] of [
    ['orbit', '整理项目进度，生成交付报告'],
    ['atlas', '汇总今天的构建结果'],
    ['pixel', '检查星港的移动端布局'],
  ]) {
    const { id } = await b.handle('create', { agent, requestId: randomUUID() })
    await b.handle('send', { id, text, kind: 'crew', requestId: randomUUID() })
  }
  tool(0, 'read')
  tool(1, 'build')
  delta(2, '正在汇总移动端检查结果。')
  await waitText('.questDock', '3 执行中')
  await waitText('.questDock', '工具 · build')
  await shot('tracker')
  await key('u')
  await page.waitForSelector('dialog.missions')
  assert.equal(await page.locator('.missions .missionRow').count(), 3)
  await shot('missions')
  tool(0, 'read', 'result')
  finish(0, '**项目进度已整理。** 三个里程碑均已核对，交付清单见 [项目报告](hello.md)。')
  await waitText('dialog.missions', '待查看')
  assert.equal(await page.locator('.returnSignal').count(), 0)
  await esc()
  await waitText('.returnSignal[data-landed]', 'Orbit')
  await waitText('.loot', 'hello.md')
  await page.waitForTimeout(1000)
  await shot('arrived')
  await page.click('.loot button')
  await page.getByRole('heading', { name: '本地预览成功' }).waitFor()
  finish(1, '构建完成，所有检查通过。')
  await page.waitForTimeout(1750)
  assert.equal(await page.locator('dialog.preview').count(), 1)
  await esc()
  await waitText('.returnSignal', 'Orbit')
  await key('f')
  await waitText('.chat h2', 'Orbit')
  await waitText('.chat h2', '新建会话')
  assert.equal(received.length, 3)
  await esc()
  await waitText('.returnSignal', 'Orbit')
  await key('t')
  await waitText('.chat', '三个里程碑均已核对')
  await waitText('.chat h2', 'Orbit')
  await page.click('.chat .fileLink')
  await page.getByRole('heading', { name: '本地预览成功' }).waitFor()
  await esc()
  await page.waitForSelector('dialog.preview', { state: 'detached' })
  await shot('result')
  await esc()
  await waitText('.returnSignal[data-landed]', 'Atlas')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(600)
  await shot('arrival-mobile')
  await page.waitForSelector('.returnSignal .floatActions button:has-text("追问")')
  await key('x')
  await page.waitForSelector(bar + ':focus')
  await waitText('.recipient', 'Atlas')
  await waitText('.recipient', '续聊')
  await waitText('.fieldBalloon[data-report]', '构建完成')
  await page.waitForSelector('.returnSignal', { state: 'detached' })
  await esc()
  await esc()
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.keyboard.down('w')
  await page.waitForSelector('.telemetry')
  await page.waitForTimeout(500)
  await page.keyboard.up('w')
  await key('x')
  await page.waitForSelector(bar + ':focus')
  finish(2, '移动端检查需要重新授权', true)
  await waitText('.questDock', '需关注')
  assert.equal(await page.locator('.returnSignal').count(), 0)
  await esc()
  await waitText('.returnSignal[data-landed]', '重新授权')
  await page.waitForSelector('.telemetry')
  await shot('in-flight')
  await esc()
  await page.waitForSelector('.returnSignal', { state: 'detached' })
  await key('r')
  await page.waitForSelector('.telemetry', { state: 'detached' })
  console.log('Return queue, error, delayed delivery, documents and direct result passed')
  await key('Shift+x')
  await page.waitForSelector(bar + ':focus')
  await submit('新的现场任务')
  await waitText('.floatCopy', '新的现场任务')
  await waitText('.questDock .missionRow.inflight', '新的现场任务')
  holdRefresh = true
  finish(3, '第一段记录')
  await waitText('.floatCopy strong', '第一段记录')
  await key('x')
  await page.waitForSelector(bar + ':focus')
  await page.fill(bar, '/')
  await page.waitForSelector('.slashList')
  await shot('slash')
  await key('Enter')
  await waitText('.recipient', '现场')
  await submit('/continue')
  await waitText('.recipient', '续聊')
  await submit('/compass')
  await page.waitForSelector('.confirm')
  assert.deepEqual(compacted, [])
  await page.click('.confirm .primary')
  await page.waitForSelector('.confirm', { state: 'detached' })
  assert.deepEqual(compacted, [received[3].sessionKey])
  resumeSnapshots.resolve()
  await submit('/reset')
  await waitText('.recipient', '现场')
  assert.equal(received.length, 4)
  await submit('独立问题')
  await waitText('.floatCopy', '独立问题')
  await waitText('.questDock .missionRow.inflight', '独立问题')
  assert.notEqual(received[3].sessionKey, received[4].sessionKey)
  finish(4, '第二段记录')
  await waitText('.floatCopy strong', '第二段记录')
  await key('t')
  await page.waitForSelector('.chat textarea:focus')
  await page.fill('.chat textarea', '/new 新草稿')
  await key('Enter')
  await page.waitForFunction(() => document.querySelector('.chat textarea')?.value === '新草稿')
  assert.equal(received.length, 5)
  assert.deepEqual(errors, [])
  console.log('Passed: X, Shift X, slash menu, compaction confirmation, reset and fresh draft')
} finally {
  resumeSnapshots.resolve()
  if (errors.length) console.error(errors.slice(0, 5))
  await shot('return-end')
  await browser.close()
  app.close()
}
