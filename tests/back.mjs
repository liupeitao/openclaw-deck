import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'

const { b, calls } = fixture()
const request = b.client.request
b.client.request = async (method, params) => {
  if (method === 'chat.history')
    return {
      messages: [
        { role: 'user', content: '星港计划' },
        { role: 'assistant', content: '核对任务报告和航行日志。\n\n'.repeat(70) },
      ],
    }
  return request(method, params)
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-webgl'] })
const page = await browser.newPage({ viewport: { width: 1366, height: 850 } })
page.setDefaultTimeout(5600)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const key = (k) => page.keyboard.press(k)
const wait = (s) => page.waitForSelector(s)
const esc = async (selector) => {
  await key('Escape')
  if (selector) await wait(selector)
}
const chat = 'dialog.chat[open]'
const input = chat + ' textarea'
const search = '.vault [data-search]'
const list = 'dialog[open] input[data-search]:focus'
const station = '.port .agent'
const none = () => page.waitForFunction(() => !document.querySelector('dialog[open]'))
const text = '保留这段草稿'
const log = page.locator(chat + ' .log')
const current = () => log.evaluate((el) => el.scrollTop)
async function checkDraft() {
  await wait(input)
  assert.equal(await page.inputValue(input), text)
  await page.locator(chat).getByText('plan.txt', { exact: false }).first().waitFor()
  assert.ok(Math.abs((await current()) - 300) < 4, 'scroll position changed to ' + (await current()))
}
try {
  await page.goto(app.url)
  await wait(station)
  await key('j')
  await wait(search)
  await page.keyboard.type('n')
  assert.equal(await page.inputValue(search), 'n')
  await page.fill(search, '清单')
  await wait('[data-record]')
  await page.waitForTimeout(330)
  await key('ArrowDown')
  await key('Enter')
  await wait(input + ':focus')
  await page.fill(input, text)
  await page.setInputFiles(chat + ' input[type=file]', {
    name: 'plan.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('fixture'),
  })
  await key('Alt+l')
  await log.getByText('核对任务报告和航行日志。', { exact: true }).first().waitFor()
  await log.evaluate((el) => {
    el.scrollTop = 300
    el.dispatchEvent(new Event('scroll'))
  })
  await checkDraft()
  await page.click(chat + ' .ordersLink')
  await wait('.orderSearch input:focus')
  await esc(input)
  await checkDraft()
  await page.click(chat + ' button[title="该智能体的会话"]')
  await wait(search)
  await page.fill(search, '发布')
  await wait('[data-record]')
  await key('Alt+n')
  await wait(input + ':focus')
  assert.match(await page.textContent(chat + ' h2'), /新建会话/)
  assert.equal(await page.inputValue(input), '')
  await esc(search)
  assert.equal(await page.inputValue(search), '发布')
  await esc(search)
  await esc(input)
  await checkDraft()
  await esc(search)
  assert.equal(await page.inputValue(search), '清单')
  await key('Alt+n')
  await wait(input + ':focus')
  await esc(search)
  assert.equal(await page.inputValue(search), '清单')
  await esc(search)
  await esc()
  await none()
  await key('3')
  await wait(list)
  await page.fill(list, '清单')
  await key('ArrowDown')
  const original = await page.locator('.timeRow[aria-selected=true]').getAttribute('title')
  assert.ok(original)
  await key('Enter')
  await wait(input)
  await esc(list)
  assert.equal(await page.inputValue(list), '清单')
  assert.equal(await page.locator('.timeRow[aria-selected=true]').getAttribute('title'), original)
  await key('Alt+n')
  await wait(input)
  await esc(list)
  await esc()
  await none()
  await key('4')
  await wait(list)
  await page.fill(list, '周报')
  await key('Enter')
  await wait('.jobInfo')
  await esc(list)
  assert.equal(await page.inputValue(list), '周报')
  await esc()
  await none()
  await key('Control+k')
  await wait(list)
  await page.fill(list, 'settings')
  await key('Enter')
  await page.locator('dialog[open] button.option').filter({ hasText: '操作指南' }).click()
  await wait('.keyGuide[open]')
  await esc('dialog[open] button.option')
  await esc(list)
  assert.equal(await page.inputValue(list), 'settings')
  await esc()
  await none()
  await key('l')
  await wait('.orderSearch input:focus')
  await esc()
  await none()
  assert.ok(!calls.some(([m]) => ['chat.send', 'sessions.create', 'cron.run'].includes(m)))
  assert.deepEqual(errors, [])
  console.log(
    'Back: sent instructions, chat, drafts, attachments, reading position, nested sessions, Alt+N, schedule detail and no automatic sends passed.',
  )
} catch (e) {
  console.log(
    'UI',
    await page.evaluate(() => [
      document.activeElement?.outerHTML.slice(0, 125),
      ...Array.from(document.querySelectorAll('dialog[open]'), (el) => el.className),
    ]),
    errors,
  )
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/back-error.png' })
  throw e
} finally {
  await browser.close()
  app.close()
}
