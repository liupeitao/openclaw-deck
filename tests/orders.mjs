import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
const { b, calls, sessions } = fixture()
// Keep an actual multi-turn transcript. The gateway may send a final without a body.
const history = new Map(),
  outgoing = []
const request = b.client.request
b.client.request = async (method, p) => {
  if (method === 'chat.history' && history.has(p.sessionKey)) return { messages: history.get(p.sessionKey) }
  if (method !== 'chat.send') return request(method, p)
  const { sessionKey, message, idempotencyKey: runId } = p
  const messages = history.get(sessionKey) || []
  history.set(sessionKey, messages)
  outgoing.push({ agent: sessions.find((s) => s.key === sessionKey)?.agentId, sessionKey, message })
  messages.push({ role: 'user', content: message, timestamp: Date.now() })
  const answer = message.includes('你好')
    ? '你好！我在星港。今天想一起做点什么？'
    : message.includes('项目')
      ? '收到，我会先读项目说明，再列出三个关键里程碑。'
      : '收到，正在等你的下一步指令。'
  b.handlers.onEvent({
    event: 'chat',
    payload: { sessionKey, runId, state: 'delta', message: { content: '正在检查' } },
  })
  setTimeout(() => {
    messages.push({ role: 'assistant', content: answer, timestamp: Date.now() })
    b.handlers.onEvent({ event: 'chat', payload: { sessionKey, runId, state: 'final' } })
  }, 230)
  return { runId }
}
// Hold the first completion snapshot until the already-read short reply is dismissed.
const released = Promise.withResolvers()
const snapshot = b.overview.bind(b)
let deferred = false
b.overview = async () => {
  const data = await snapshot()
  if (data.orders?.[0]?.endedAt && !deferred) {
    deferred = true
    await released.promise
  }
  return data
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 980, height: 660 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(28000)
const key = (k) => page.keyboard.press(k)
const shot = async (n) => {
  if (process.env.SHOTS) {
    await page.waitForTimeout(380)
    await page.screenshot({ path: process.env.SHOTS + '/' + n + '.png' })
  }
}
const resize = (width, height) => page.setViewportSize({ width, height })
const bar = '.command input'
const focus = () => page.waitForSelector(bar + ':focus')
const waitText = (sel, text) => page.locator(sel).filter({ hasText: text }).first().waitFor()
const isTop = (sel) =>
  page.locator(sel).evaluate((el) => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  })
try {
  await page.addInitScript(
    () =>
      localStorage.getItem('oc.deck:preferences') ||
      localStorage.setItem('oc.deck:preferences', JSON.stringify({ quality: 1 })),
  )
  await page.goto(app.url)
  await page.waitForSelector('.agent')
  await page.waitForTimeout(1300)
  await page.fill(bar, 'Nova 专属草稿')
  await key('Escape')
  await key(']')
  await waitText('.recipient', 'Orbit')
  assert.equal(await page.inputValue(bar), '')
  await key('[')
  assert.equal(await page.inputValue(bar), 'Nova 专属草稿')
  await page.fill(bar, '整理一下本周的项目里程碑')
  await key('Enter')
  await waitText('.floatCopy strong', '三个关键里程碑')
  await shot('home')
  await key('Escape')
  released.resolve()
  await page.waitForSelector('.lastOrder')
  await shot('after')
  await key('m')
  await page.waitForSelector('.atlas input:focus')
  await page.keyboard.type('Orbit')
  await key('ArrowDown')
  await key('Enter')
  await page.waitForSelector('.fieldBalloon.near')
  await waitText('.telemetry', 'Shift')
  await page.waitForTimeout(900)
  await shot('near')
  assert.ok(deferred)
  assert.equal(await page.locator('.fieldBalloon').getAttribute('data-agent'), 'orbit')
  assert.equal(await page.locator('.returnSignal').count(), 0)
  await key('x')
  await focus()
  await waitText('.recipient', 'Orbit')
  await page.fill(bar, '你好，Orbit！')
  await key('Enter')
  await waitText('.floatCopy strong', '我在星港')
  assert.equal(outgoing[1].agent, 'orbit')
  assert.equal(await page.locator('dialog').count(), 0)
  await shot('talk')
  await resize(1440, 900)
  await page.waitForTimeout(900)
  await shot('greeting')
  const before = calls.filter(([m]) => m === 'sessions.create').length
  await waitText('.fieldBalloon .floatActions', 'T展开')
  await waitText('.fieldBalloon .floatActions', 'F新会话')
  await key('f')
  await page.waitForSelector('dialog.chat textarea:focus')
  await waitText('dialog.chat h2', '新建会话')
  await waitText('dialog.chat h2', 'Orbit')
  assert.equal(await page.inputValue('dialog.chat textarea'), '')
  assert.ok(!(await page.textContent('dialog.chat')).includes('我在星港'))
  assert.equal(calls.filter(([m]) => m === 'sessions.create').length, before)
  await key('Escape')
  await page.waitForSelector('dialog.chat', { state: 'detached' })
  await key('t')
  await page.waitForSelector('dialog.chat textarea:focus')
  await waitText('dialog.chat', '我在星港')
  await key('Escape')
  await page.waitForSelector('dialog.chat', { state: 'detached' })
  await key('x')
  await focus()
  await page.fill(bar, '给我一个项目启动建议')
  await key('Enter')
  await waitText('.floatCopy strong', '关键里程碑')
  assert.equal(outgoing[1].sessionKey, outgoing[2].sessionKey)
  assert.equal(calls.filter(([m]) => m === 'sessions.create').length, 2)
  await key('l')
  await page.waitForSelector('.orderSearch input:focus')
  await waitText('.orderBrief', '关键里程碑')
  await shot('orders')
  await page.getByText('整理为技能', { exact: true }).click()
  const draft = page.locator('.skillDraft')
  await draft.getByLabel('用途和触发条件').fill('核对项目里程碑')
  assert.equal(await draft.locator('textarea').inputValue(), '')
  await draft.getByText('引用本轮回复作为初稿').click()
  assert.match(await draft.locator('textarea').inputValue(), /关键里程碑/)
  assert.equal(await draft.locator('.primary').isEnabled(), false)
  await draft.locator('input[type=checkbox]').check()
  const download = page.waitForEvent('download')
  await draft.locator('.primary').click()
  assert.equal((await download).suggestedFilename(), 'SKILL.md')
  await key('Escape')
  await draft.waitFor({ state: 'detached' })
  await page.selectOption('.outTop select', 'orbit')
  assert.equal(await page.locator('.orderList button').count(), 2)
  await key('Control+f')
  await key('ArrowDown')
  await waitText('.orderBrief', '我在星港')
  await page.fill('.orderSearch input', '你好')
  assert.equal(await page.locator('.orderList button').count(), 1)
  await key('Enter')
  await waitText('.turns', '1 / 2')
  await waitText('.chat', '我在星港')
  assert.equal((await page.textContent('.chat')).includes('里程碑'), false)
  await key('Escape')
  await page.waitForSelector('.orderSearch input:focus')
  assert.equal(await page.inputValue('.orderSearch input'), '你好')
  assert.equal(await page.inputValue('.outTop select'), 'orbit')
  await key('Escape')
  await page.waitForFunction(() => document.querySelector('.orderSearch input')?.value === '')
  await key('Escape')
  await page.waitForSelector('dialog', { state: 'detached' })
  await resize(390, 844)
  await shot('mobile')
  assert(await isTop('.send'))
  assert(await isTop('.outNav'))
  await page.fill(bar, '移动端确认')
  await page.click('.send')
  await waitText('.floatCopy strong', '下一步')
  await page.click('.outNav')
  await waitText('.orderBrief', '移动端确认')
  await shot('mobile-orders')
  assert(await isTop('.jumpOrder'))
  await key('Escape')
  await key('3')
  await page.waitForSelector('.optic.sessions input:focus')
  await page.fill('.optic.sessions input', '你好')
  await waitText('.opticEntry[aria-selected=true]', '移动端确认')
  await key('Escape')
  await page.waitForSelector('dialog', { state: 'detached' })
  await key('i')
  await page.click('.agentOrders')
  await page.waitForSelector('.orderSearch input:focus')
  assert.equal(await page.inputValue('.outTop select'), 'nova')
  assert.equal(await page.locator('.orderList button').count(), 1)
  await key('Escape')
  await page.waitForSelector('.vaultTabs')
  await key('Escape')
  await page.waitForSelector('dialog', { state: 'detached' })
  await page.evaluate(() =>
    localStorage.setItem('oc.deck:preferences', JSON.stringify({ quality: 0.75, privateMode: true })),
  )
  await page.reload()
  released.resolve()
  await page.waitForSelector('.lastOrder')
  assert(!(await page.textContent('.lastOrder')).includes('移动端确认'))
  await page.click('.outNav')
  await page.waitForSelector('.sealed')
  assert(!(await page.textContent('dialog.orders')).includes('移动端确认'))
  await page.click('.sealed button')
  await waitText('.orderBrief', '移动端确认')
  assert.equal(outgoing.length, 4)
  assert.deepEqual(errors, [])
  console.log(
    'Passed: drafts, recipient, overhead replies, follow-up, direct jump and return, mobile taps, session search',
  )
} finally {
  released.resolve()
  if (errors.length) console.error(errors)
  await shot('end')
  await browser.close()
  app.close()
}
