import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'

const { b, sessions } = fixture()
sessions[0].status = 'done'
sessions[0].activeRunIds = []
const rpc = b.client.request
const pages = []
const release = Promise.withResolvers()
const rows = (start, count) =>
  Array.from({ length: count }, (_, i) => ({
    role: (start + i) % 2 ? 'assistant' : 'user',
    timestamp: 1700000000000 + 1000 * (start + i),
    content: '海岸观测记录 ' + (start + i),
  }))
let short = false
b.client.request = async (method, p) => {
  if (method !== 'chat.history') return rpc(method, p)
  if (short) {
    if (!p.cursor) return { messages: rows(400, 1), olderCursor: 'touch' }
    pages.push(p.cursor)
    return { messages: rows(380, 20) }
  }
  if (!p.cursor) return { messages: rows(100, 24), olderCursor: 'middle' }
  pages.push(p.cursor)
  if (p.cursor === 'middle') {
    await release.promise
    return { messages: rows(80, 21), olderCursor: 'head' }
  }
  if (pages.length === 2) throw Error('模拟网络中断')
  return { messages: rows(60, 20) }
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage({ viewport: { width: 1366, height: 840 }, hasTouch: true })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(5000)
const log = page.locator('.chat .log')
const msg = (n) => log.getByText('海岸观测记录 ' + n, { exact: true })
const position = async (n) =>
  msg(n).evaluate((el) => el.getBoundingClientRect().top - el.closest('.log').getBoundingClientRect().top)
async function open() {
  await page.waitForSelector('.port .agent')
  await page.keyboard.press('2')
  await page.locator('.optic.sessions .timeRow').first().click()
  await page.waitForSelector('.chat textarea:focus')
}
try {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (t, ...a) {
      return t.startsWith('webgl') ? null : orig.call(this, t, ...a)
    }
  })
  await page.goto(app.url)
  await open()
  await msg(100).waitFor()
  await page.waitForFunction(() => document.querySelector('.chat .log').scrollTop > 500)
  assert.deepEqual(pages, [])
  assert.doesNotMatch(await log.innerText(), /Alt PageUp|加载更早记录/)
  await page.fill('.chat textarea', '暂存的草稿')
  await log.hover()
  await page.mouse.wheel(0, -9000)
  await log.getByRole('status').filter({ hasText: '正在加载更早记录' }).waitFor()
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -50)
  // Move away from the top before the previous page arrives.
  await log.evaluate((el) => (el.scrollTop = 186))
  await page.waitForTimeout(100)
  const before = await position(102)
  release.resolve()
  await msg(80).waitFor({ state: 'attached' })
  await page.waitForTimeout(100)
  const shift = Math.abs((await position(102)) - before)
  assert.ok(shift < 2, 'reader moved by ' + shift + 'px')
  assert.deepEqual(pages, ['middle'])
  assert.equal(await msg(100).count(), 1)
  assert.equal(await page.inputValue('.chat textarea'), '暂存的草稿')
  await page.waitForSelector('.chat textarea:focus')
  await page.keyboard.press('Alt+l')
  await page.keyboard.press('Home')
  const retry = log.getByRole('button', { name: '加载失败，点击重试' })
  await retry.waitFor()
  assert.ok(
    await retry.evaluate(
      (el) => el.getBoundingClientRect().top >= el.closest('.log').getBoundingClientRect().top,
    ),
  )
  await page.mouse.wheel(0, -250)
  await page.waitForTimeout(100)
  assert.deepEqual(pages, ['middle', 'head'])
  await retry.click()
  await msg(60).waitFor({ state: 'attached' })
  await log.evaluate((el) => (el.scrollTop = 0))
  await msg(60).waitFor()
  await page.waitForTimeout(120)
  assert.deepEqual(pages, ['middle', 'head', 'head'])
  assert.equal(await log.locator('.msg').count(), 64)
  short = true
  await page.reload()
  await open()
  await msg(400).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await log.dispatchEvent('touchstart', { touches: [{ identifier: 1, clientX: 110, clientY: 120 }] })
  await log.dispatchEvent('touchmove', { touches: [{ identifier: 1, clientX: 110, clientY: 170 }] })
  await msg(380).waitFor({ state: 'attached' })
  await log.evaluate((el) => (el.scrollTop = 0))
  await msg(380).waitFor()
  assert.deepEqual(pages, ['middle', 'head', 'head', 'touch'])
  assert.deepEqual(errors, [])
  console.log(
    'Auto paging, keyboard retry, overlap, end, touch and draft passed. Reading position shift (px)',
    shift,
  )
} catch (e) {
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/history-error.png' })
  throw e
} finally {
  release.resolve()
  await browser.close()
  app.close()
}
