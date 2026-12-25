import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

const actions = []
const messages = [
  ['user', '拟一个海上观测计划'],
  ['assistant', '第一站为灯塔东南角。'],
  ['user', '补充一下潮汐和风速的观测时间。'],
  ['assistant', '潮汐和风速按每小时一次记录。'],
].map(([role, content], i) => ({
  role,
  content,
  timestamp: Date.now() - 80000 + i * 15000,
  __openclaw: { id: 'entry-' + i, seq: i + 1 },
}))
let current = messages
const { b, sessions, calls } = fixture({
  changePath: async (action, key, agent, entry) => {
    actions.push([action, key, agent, entry])
    await delay(80)
    if (action === 'restore') {
      current = messages
      return {}
    }
    const pos = messages.findIndex((m) => m.__openclaw.id === entry)
    current = messages.slice(0, pos)
    return {
      editorText: messages[pos].content,
      editorAttachments: [{ fileName: '潮汐.md', data: 'aGVsbG8=', mimeType: 'text/markdown' }],
    }
  },
})
const first = sessions[0]
first.status = 'done'
first.activeRunIds = []
const rpc = b.client.request
b.client.request = async (method, p) => {
  if (method === 'chat.history') return { sessionId: first.sessionId, messages: current }
  if (method === 'sessions.branches.list')
    return {
      branches: [
        {
          leafEntryId: 'entry-3',
          headline: messages[3].content,
          active: current === messages,
          messageCount: 4,
          updatedAt: '2026-12-24T05:10:00Z',
        },
      ],
    }
  return rpc(method, p)
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-webgl'] })
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
page.setDefaultTimeout(5200)
const key = (k) => page.keyboard.press(k)
const box = page.locator('.chat textarea')
const modal = page.locator('dialog.pathDialog')
const gone = async () => modal.waitFor({ state: 'detached' })
const log = page.locator('.chat .log')
const focus = async () => page.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA')
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const shot = async (n) => {
  if (process.env.SHOTS) {
    await delay(240)
    await page.screenshot({ path: process.env.SHOTS + '/' + n + '.png' })
  }
}
try {
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  await key('3')
  await page.locator('.optic.sessions .timeRow').first().click()
  await log.getByText(messages[3].content).waitFor()
  assert.equal(await log.locator('.rewindKey').count(), 2)
  await log.locator('.rewindKey').first().click()
  await modal.getByText(/共 2 轮/).waitFor()
  await key('Escape')
  await gone()
  assert.equal(actions.length, 0)
  await key('Alt+ArrowUp')
  await key('Alt+z')
  await modal.getByText(/共 2 轮/).waitFor()
  await key('Escape')
  await gone()
  await key('Alt+ArrowDown')
  await key('Alt+z')
  await modal.getByText(/共 1 轮/).waitFor()
  await shot('rewind')
  await key('Tab')
  await key('Enter')
  await gone()
  await focus()
  assert.equal(await box.inputValue(), messages[2].content)
  assert.deepEqual(actions, [['rewind', first.key, first.agentId, 'entry-2']])
  await page.locator('.draftFiles').getByText('潮汐.md').waitFor()
  await log.getByText(messages[1].content).waitFor()
  assert.equal(await log.locator('.msg').count(), 2)
  await box.fill('这份草稿继续保留')
  await key('Alt+v')
  const version = modal.locator('.pathRow')
  await version.waitFor()
  await shot('versions')
  await key('Enter')
  await modal.locator('.pathCommit').click()
  await gone()
  await log.getByText(messages[3].content).waitFor()
  assert.equal(await box.inputValue(), '这份草稿继续保留')
  await log.getByText(messages[0].content).click({ button: 'right' })
  await modal.locator('.pathKeep').waitFor()
  await modal.locator('.pathCommit').click()
  await gone()
  assert.equal(await box.inputValue(), '这份草稿继续保留')
  await page.locator('.draftFiles').getByText('潮汐.md').waitFor()
  assert.equal(await log.locator('.msg').count(), 0)
  await page.getByLabel('移除 潮汐.md').click()
  await box.fill('/versions')
  await key('Enter')
  await version.click()
  await modal.locator('.pathCommit').click()
  await gone()
  await log.getByText(messages[3].content).waitFor()
  await page.setViewportSize({ width: 390, height: 803 })
  await box.fill('/rewind')
  await key('Enter')
  await modal.getByText(/共 1 轮/).waitFor()
  await shot('rewind-mobile')
  assert.ok(await modal.evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
  await key('Escape')
  await gone()
  // A branch change initiated by a different client retains our unsent draft.
  await box.fill('切换版本时也要保留')
  current = messages.slice(0, 2)
  b.handlers.onEvent({
    event: 'sessions.changed',
    payload: { sessionKey: first.key, reason: 'branch-switch' },
  })
  await log.getByText(messages[3].content).waitFor({ state: 'detached' })
  await log.getByText(messages[1].content).waitFor()
  assert.equal(await box.inputValue(), '切换版本时也要保留')
  assert.equal(await log.locator('.msg').count(), 2)
  assert.equal(calls.filter(([m]) => m === 'chat.send').length, 0)
  assert.equal(actions.length, 4)
  assert.deepEqual(errors, [])
  console.log(
    'Rewind: message, keyboard, right click, slash, mobile, cancel, attachments, first turn, restore, drafts, no auto-send passed',
  )
} catch (err) {
  await shot('rewind-failed')
  console.error(
    'Browser error',
    errors,
    'active',
    await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 100)),
  )
  throw err
} finally {
  await browser.close()
  app.close()
}
