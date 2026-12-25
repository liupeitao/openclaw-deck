import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

const { b, sessions, calls } = fixture()
sessions.length = 0
const sent = [],
  history = [],
  messages = []
let rejectNext = false
let accept
const pending = new Promise((resolve) => (accept = resolve))
const rpc = b.client.request
const emit = (state, content) =>
  b.handlers.onEvent({
    event: 'chat',
    payload: { sessionKey: sessions[0].key, runId: sent[0].idempotencyKey, state, message: { content } },
  })
b.client.request = async (m, p) => {
  if (m === 'chat.history') {
    await delay(80)
    history.push(p.limit)
    return { messages: [...messages] }
  }
  if (m === 'sessions.list' && p.search) return { sessions: [], totalCount: 0, hasMore: false }
  if (m === 'chat.send') {
    if (rejectNext) {
      rejectNext = false
      return { status: 'rejected' }
    }
    sent.push(p)
    if (sent.length === 1) await pending
    Object.assign(sessions[0], {
      status: 'running',
      activeRunIds: [sent[0].idempotencyKey],
      updatedAt: Date.now(),
    })
    return { status: sent.length === 1 ? 'started' : 'accepted', runId: sent[0].idempotencyKey }
  }
  return rpc(m, p)
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-webgl'] })
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
page.setDefaultTimeout(5000)
const key = (k) => page.keyboard.press(k)
const box = page.locator('.chat textarea')
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const until = async (check) => {
  for (let i = 0; i < 200; i++) {
    if (await check()) return
    await delay(20)
  }
  throw Error('timeout')
}
const submit = async (text) => {
  await box.fill(text)
  await key('Enter')
  await until(async () => (await box.inputValue()) === '')
}
const log = page.locator('.chat .log')
const userRows = () => log.locator('.msg.user').count()
const checkHistory = async () => {
  const before = history.length
  await key('Alt+r')
  await until(() => history.length > before)
  await page.locator('.chat [aria-label="正在同步历史"]').waitFor({ state: 'detached' })
}
try {
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  await key('f')
  await box.fill('首句星标')
  await key('Enter')
  await until(() => sent.length)
  await delay(250)
  assert.match(await log.innerText(), /正在发送/)
  assert.equal(history.length, 0, 'a conversation without a first message has no history')
  accept()
  await until(async () => (await box.inputValue()) === '')
  emit('delta', '开始处理')
  await log.getByText('开始处理', { exact: true }).waitFor()
  assert.equal(await userRows(), 1)
  assert.match(await log.innerText(), /首句星标/)
  await submit('追加要求')
  await delay(200)
  assert.equal(sent[1].queueMode, 'steer')
  assert.equal(await userRows(), 2)
  assert.equal(history.length, 0, 'acceptance, a delta, overview and steering should not each fetch history')
  assert.ok(calls.some(([m]) => m === 'sessions.messages.subscribe'))
  // Simulate history replication lag, then a partial echo. Both prompts must remain.
  await checkHistory()
  assert.equal(await userRows(), 2)
  messages.push({ role: 'user', timestamp: Date.now(), content: sent[0].message })
  await checkHistory()
  assert.equal(await userRows(), 2)
  assert.match(await log.innerText(), /追加要求/)
  // A repeated instruction is not the previous occurrence in history.
  await submit('首句星标')
  await checkHistory()
  assert.equal(await userRows(), 3)
  assert.equal(await log.getByText('首句星标', { exact: true }).count(), 2)
  await key('Escape')
  await key('u')
  const stats = page.locator('.missionStats')
  await stats.filter({ hasText: '1 执行中' }).waitFor()
  await page.locator('.missionRow').filter({ hasText: '补充 2' }).waitFor()
  assert.equal(await page.locator('.missionRow').count(), 1)
  await page.locator('.missions input').fill('追加要求')
  assert.equal(await page.locator('.missionRow').count(), 1)
  await key('Escape')
  if (await stats.count()) await key('Escape')
  await key('j')
  const row = page.locator('[data-record]').first()
  await row.filter({ hasText: '首句星标' }).waitFor()
  await page.keyboard.insertText('首句星标')
  await delay(460)
  await row.filter({ hasText: '首句星标' }).waitFor()
  await row.click()
  await log.waitFor()
  await until(async () => (await userRows()) === 3)
  messages.push(
    ...sent.slice(1).map((p, i) => ({ role: 'user', timestamp: Date.now() + i, content: p.message })),
  )
  Object.assign(sessions[0], { status: 'done', activeRunIds: [], updatedAt: Date.now() })
  emit('final', '完成星标')
  await log.getByText('完成星标', { exact: true }).waitFor()
  emit('delta', '过期片段')
  await delay(180)
  assert.equal(await page.locator('.stopRun').count(), 0)
  assert.doesNotMatch(await log.innerText(), /过期片段/)
  messages.push({ role: 'assistant', content: '完成星标', timestamp: Date.now() })
  await checkHistory()
  assert.equal(await userRows(), 3)
  assert.equal(await log.getByText('完成星标', { exact: true }).count(), 1)
  await key('Escape')
  await page.locator('dialog.chat').waitFor({ state: 'detached' })
  if (await page.locator('dialog.vault').count()) await key('Escape')
  if (await page.locator('dialog.vault').count()) await key('Escape')
  await key('u')
  await stats.filter({ hasText: '1 待查看' }).waitFor()
  assert.match(await stats.innerText(), /0 执行中/)
  assert.equal(await page.locator('.missionRow').count(), 1)
  await key('Escape')
  await key('l')
  await page.waitForSelector('.orderList button')
  assert.equal(await page.locator('.orderList button').count(), 3)
  await page.fill('.orderSearch input', '首句星标')
  assert.equal(await page.locator('.orderList button').count(), 2)
  await key('Escape')
  if (await page.locator('dialog.orders').count()) await key('Escape')
  await key('3')
  await page.locator('.optic.sessions .timeRow').first().click()
  await box.fill('重置前的草稿')
  // Reuse the same opaque key with a different session identity.
  sessions[0].sessionId = 'new-test-generation'
  sessions[0].updatedAt = Date.now()
  messages.splice(0, messages.length, { role: 'assistant', content: '新的记录', timestamp: Date.now() })
  b.handlers.onEvent({ event: 'sessions.changed', payload: { sessionKey: sessions[0].key } })
  await page.getByRole('alert').filter({ hasText: '会话已重置' }).waitFor()
  assert.equal(await box.inputValue(), '重置前的草稿')
  assert.equal(await box.evaluate((e) => e.readOnly), true)
  await key('Enter')
  assert.equal(sent.length, 3)
  await key('Escape')
  await box.waitFor({ state: 'detached' })
  if (!(await page.locator('.optic.sessions .timeRow').count())) await key('3')
  const replaced = page.locator('.optic.sessions .timeRow').first()
  await replaced.waitFor()
  assert.doesNotMatch(await replaced.innerText(), /首句星标/)
  await replaced.click()
  await log.getByText('新的记录', { exact: true }).waitFor()
  assert.equal(await box.inputValue(), '')
  assert.doesNotMatch(await log.innerText(), /首句星标|完成星标|重置前的草稿/)
  await key('Escape')
  await box.waitFor({ state: 'detached' })
  if (await page.locator('.optic.sessions .timeRow').count()) await key('Escape')
  await key('f')
  messages.length = 0
  rejectNext = true
  await box.fill('拒绝后仍可编辑')
  await key('Enter')
  await page.locator('.chat .warn').filter({ hasText: '网关未接受消息' }).waitFor()
  assert.equal(await box.inputValue(), '拒绝后仍可编辑')
  assert.equal(await box.isEditable(), true)
  assert.equal(await userRows(), 0)
  assert.equal(sent.length, 3)
  assert.deepEqual(errors, [])
  console.log(
    'First send: 0 initial history reads, 3 accepted messages, 1 execution, 1 report, 3 receipts. Empty/partial history, search, reopen and late events passed.',
  )
} finally {
  accept()
  await browser.close()
  app.close()
}
