import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'

const { b, calls, sessions } = fixture()
const first = sessions[0]
// Keep this turn active while exercising the two individual tool groups.
first.status = 'running'
const prose = Array.from(
  { length: 28 },
  (_, i) => '第 ' + (i + 1) + ' 条观测记录。海上风力平稳，本站水温变化正常。',
).join('\n\n')
const tools = (name, output) => [
  { role: 'assistant', content: [{ type: 'toolCall', id: name, name, arguments: { path: name + '.md' } }] },
  { role: 'toolResult', toolCallId: name, content: output },
]
const messages = [
  { role: 'user', content: '总结两次例行巡检。' },
  ...tools('read', '小雨'),
  { role: 'assistant', content: prose },
  ...tools('list', '总结文件清单'),
  ...tools('inspect', Array.from({ length: 55 }, (_, i) => String(i) + ' · 观测数据待复核').join('\n')),
  { role: 'assistant', content: prose },
]
const rpc = b.client.request
b.client.request = async (method, params) => (method === 'chat.history' ? { messages } : rpc(method, params))
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
page.setDefaultTimeout(5000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const press = (key) => page.keyboard.press(key)
const wait = (sel) => page.waitForSelector(sel)
const log = page.locator('.chat .log')
const at = (el = log) => el.evaluate((e) => e.scrollTop)
const height = (el) => el.evaluate((e) => e.clientHeight)
const shot = async (n) => {
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + '/' + n + '.png', animations: 'disabled' })
}
try {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (t, ...a) {
      return t.startsWith('webgl') ? null : orig.call(this, t, ...a)
    }
  })
  await page.goto(app.url)
  await wait('.port .agent')
  await wait('main.flat')
  await page.evaluate(() =>
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f', isComposing: true })),
  )
  assert.equal(await page.locator('dialog').count(), 0)
  await press('f')
  await wait('.chat textarea:focus')
  assert.match(await page.textContent('.chat h2'), /新建会话/)
  await press('Escape')
  await page.waitForSelector('dialog.chat', { state: 'detached' })
  await press('j')
  await page.locator('[data-record]').first().click()
  await wait('.chat textarea:focus')
  await wait('.log .trace')
  await page.waitForFunction(() => document.querySelector('.chat .log').scrollTop > 500)
  const bottom = await at()
  const draft = 'jkduTtfFzZ[]'
  await page.keyboard.type(draft)
  assert.equal(await page.inputValue('.chat textarea'), draft)
  assert.equal(await at(), bottom)
  assert.equal(await log.locator('.trace[open]').count(), 0)
  await press('Alt+l')
  await wait('.chat .log:focus')
  await wait('.logKeys')
  const half = Math.round((await height(log)) / 2)
  await press('u')
  const current = await at()
  assert.equal(bottom - current, half)
  await press('u')
  assert.equal(await at(), current - half)
  await press('d')
  assert.equal(await at(), current)
  await press('k')
  const step = current - (await at())
  assert.ok(step > 60 && step < half)
  await press('j')
  assert.equal(await at(), current)
  const ignored = await log.evaluate((el) =>
    [{ isComposing: true }, { keyCode: 229 }, { ctrlKey: true }, { metaKey: true }, { altKey: true }].map(
      (o) =>
        el.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'd', code: 'KeyD', bubbles: true, cancelable: true, ...o }),
        ),
    ),
  )
  assert.ok(ignored.every(Boolean))
  assert.equal(await at(), current)
  // Streaming updates must not steal focus or return to the bottom.
  b.handlers.onEvent({
    event: 'chat',
    payload: {
      sessionKey: first.key,
      runId: 'reading',
      state: 'delta',
      message: { content: '继续汇报巡检情况' },
    },
  })
  await wait('.typing')
  assert.equal(await at(), current)
  await press('t')
  await wait('.trace[open]>summary:focus')
  const [firstGroup, second] = [log.locator('.trace').first(), log.locator('.trace').last()]
  await second.locator('summary:focus').waitFor()
  const selected = second.locator('select')
  assert.equal(await selected.inputValue(), '1')
  await press('ArrowLeft')
  assert.equal(await selected.inputValue(), '0')
  await press('ArrowRight')
  assert.equal(await selected.inputValue(), '1')
  await second
    .locator('.traceBody > .syntax pre')
    .getByText(/观测数据待复核/)
    .waitFor()
  assert.match(await second.locator(':scope > summary').innerText(), /切换 · T 收起/)
  await shot('keyboard')
  await selected.focus()
  assert.equal(
    await selected.evaluate((el) =>
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'u', bubbles: true, cancelable: true })),
    ),
    true,
  )
  const code = second.locator('.traceBody > .syntax pre')
  await code.focus()
  const outer = await at()
  await press('d')
  assert.equal(await at(code), Math.round((await height(code)) / 2))
  assert.equal(await at(), outer)
  await press('u')
  assert.equal(await at(code), 0)
  await press('t')
  assert.equal(await second.getAttribute('open'), null)
  await press('[')
  await firstGroup.locator('summary:focus').waitFor()
  await press('t')
  await press(']')
  await second.locator('summary:focus').waitFor()
  await press('t')
  await page.waitForFunction(() => document.querySelectorAll('.trace[open]').length === 2)
  await press('Shift+t')
  assert.equal(await log.locator('.trace[open]').count(), 0)
  await press('Alt+i')
  await wait('.chat textarea:focus')
  await page.keyboard.type('dujk')
  assert.equal(await page.inputValue('.chat textarea'), draft + 'dujk')
  assert.ok(!calls.some(([method]) => method === 'chat.send' || method === 'sessions.create'))
  await page.setViewportSize({ width: 390, height: 844 })
  await press('Alt+l')
  await press('d')
  await shot('keys-mobile')
  assert.ok(await page.locator('.turns').evaluate((el) => el.scrollWidth <= el.clientWidth))
  assert.deepEqual(errors, [])
  console.log(
    'Keyboard focus, draft, half screens, live response, tool navigation, code blocks and mobile passed',
  )
} finally {
  await shot('keys-last')
  await browser.close()
  app.close()
}
