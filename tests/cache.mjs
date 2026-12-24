import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
const { b, sessions } = fixture()
const original = b.client.request
const first = sessions[0]
first.status = 'done'
first.activeRunIds = []
let called = 0,
  answer = '首次回复',
  failure = false,
  hold
b.client.request = async (method, p) => {
  if (method !== 'chat.history') return original(method, p)
  called++
  const text = p.sessionKey === first.key ? answer : '来自另一会话'
  const gate = hold
  hold = undefined
  if (gate) await gate.promise
  if (failure) throw Error('暂时离线')
  return {
    messages: Array.from({ length: 100 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      timestamp: first.updatedAt - 100000 + i * 1000,
      content: i === 99 ? text : '记录 ' + i,
    })),
  }
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({ executablePath: process.env.CHROME })
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (t, ...a) {
      return t.startsWith('webgl') ? null : orig.call(this, t, ...a)
    }
  })
  const press = (k) => page.keyboard.press(k)
  const log = page.locator('dialog.chat .log')
  const visible = (text) => log.getByText(text, { exact: true }).first().waitFor()
  const records = page.locator('[data-record]')
  const open = async (i = 0) => {
    await records.nth(i).click()
    await page.waitForSelector('dialog.chat textarea:focus')
  }
  const back = async () => {
    await press('Escape')
    await records.first().waitFor()
  }
  const settings = async () => {
    await press('Escape')
    await page.locator('button[title="系统设置"]').click()
  }
  const list = async () => {
    await press('Escape')
    await press('j')
    await records.first().waitFor()
  }
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  await press('j')
  await open()
  await visible('首次回复')
  // Offscreen rows use content-visibility:auto. Check the initial scroll first,
  // then actually navigate to the oldest rendered row to verify it is readable.
  await log.getByText('记录 0', { exact: true }).waitFor({ state: 'attached' })
  await page.waitForFunction(() => {
    const el = document.querySelector('.chat .log')
    return el.scrollHeight - el.scrollTop - el.clientHeight < 5
  })
  await press('Alt+l')
  await press('Home')
  await visible('记录 0')
  await press('End')
  await page.waitForFunction(() => {
    const el = document.querySelector('.chat .log')
    return el.scrollHeight - el.scrollTop - el.clientHeight < 5
  })
  await back()
  await open()
  await visible('首次回复')
  assert.equal(called, 1)
  await back()
  answer = '更新后的回复'
  const update = (hold = Promise.withResolvers())
  b.handlers.onEvent({ event: 'chat', payload: { sessionKey: first.key, runId: 'new-run', state: 'final' } })
  await page.waitForTimeout(160)
  await open()
  await visible('首次回复')
  await page.waitForSelector('.chat [aria-label="正在同步历史"]')
  assert.doesNotMatch(await log.innerText(), /读取最近/)
  update.resolve()
  await visible(answer)
  assert.equal(called, 2)
  failure = true
  await press('Alt+r')
  await page.getByText(/更新失败，显示上次记录/).waitFor()
  await visible(answer)
  failure = false
  const late = (hold = Promise.withResolvers())
  answer = '落后的回复'
  await press('Alt+r')
  await page.waitForSelector('.chat [aria-label="正在同步历史"]')
  await page.waitForTimeout(100)
  await back()
  await open()
  await visible('更新后的回复')
  assert.equal(called, 4)
  answer = '最终回复'
  await press('Alt+r')
  await visible(answer)
  late.resolve()
  await page.waitForTimeout(120)
  await back()
  await open(1)
  await visible('来自另一会话')
  assert.doesNotMatch(await log.innerText(), /最终回复|落后的回复/)
  await back()
  await open()
  await visible(answer)
  assert.equal(called, 6)
  assert.doesNotMatch(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])),
    /最终回复|首次回复|来自另一会话/,
  )
  await back()
  await settings()
  await page.getByText('清空对话与列表缓存').click()
  await list()
  await open()
  await visible(answer)
  assert.equal(called, 7)
  await back()
  await settings()
  await page.getByText('隐藏列表中的会话标题和动态摘要').click()
  await list()
  for (let n = 8; n <= 9; n++) {
    await open()
    await visible(answer)
    assert.equal(called, n)
    await back()
  }
  await settings()
  await page.getByText('隐藏列表中的会话标题和动态摘要').click()
  await list()
  await open()
  await visible(answer)
  const previous = answer
  const newest = '比历史先到的流式回复'
  b.handlers.onEvent({
    event: 'chat',
    payload: { sessionKey: first.key, runId: 'late-history', state: 'final', message: { content: newest } },
  })
  await page.waitForTimeout(200)
  await visible(newest)
  await visible(previous)
  answer = newest
  await log.getByText(previous, { exact: true }).waitFor({ state: 'detached' })
  assert.equal(await log.getByText(newest, { exact: true }).count(), 1)
  assert.deepEqual(errors, [])
  console.log(
    'PASS cache: reopen, scroll position, event refresh, retry, late replies, session isolation, explicit clear and privacy',
  )
} finally {
  await browser.close()
  app.close()
}
