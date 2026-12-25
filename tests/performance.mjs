import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'

const { b, sessions } = fixture()
const request = b.client.request
const handle = b.handle.bind(b)
const cron = Promise.withResolvers(),
  list = Promise.withResolvers(),
  tools = Promise.withResolvers()
const counters = { agentpage: 0, arsenal: 0, cron: 0 }
const messages = Array.from({ length: 100 }, (_, i) => ({
  role: i % 2 ? 'assistant' : 'user',
  timestamp: Date.now() - i * 500,
  content: '消息 ' + i,
}))
sessions[0].activeRunIds = []
sessions[0].status = 'done'
b.client.request = async (method, p) => {
  if (method === 'cron.list') {
    counters.cron++
    await cron.promise
  }
  if (method === 'chat.history') return { messages }
  return request(method, p)
}
b.handle = async (a, p) => {
  if (a === 'agentpage') {
    counters.agentpage++
    await list.promise
  }
  if (a === 'arsenal') {
    counters.arsenal++
    tools.resolve()
    return {
      tools: [
        {
          id: 'mcp.test',
          source: 'mcp',
          enabled: true,
          name: '核对清单',
          description: '测试',
          provider: '本机',
        },
      ],
      signals: [],
    }
  }
  if (a === 'skills') return { skills: [] }
  if (a === 'dossier') return { files: [] }
  return handle(a, p)
}
const emit = (i, text, state = 'delta') =>
  b.handlers.onEvent({
    event: 'chat',
    payload: {
      sessionKey: sessions[i].key,
      state,
      runId: 'run' + i,
      message: { role: 'assistant', content: text },
    },
  })
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--disable-webgl'],
})
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
page.setDefaultTimeout(6000)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
const key = (k) => page.keyboard.press(k)
try {
  await page.addInitScript(() => {
    const d = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'format')
    window.formats = 0
    Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', {
      ...d,
      get() {
        window.formats++
        return d.get.call(this)
      },
    })
  })
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  await key('i')
  await page.waitForSelector('.vaultTabs')
  await key('Alt+5')
  // A slow session list cannot block inventory fetch, or reveal an unconfirmed source.
  await Promise.race([
    tools.promise,
    new Promise((_, reject) => setTimeout(() => reject(Error('serialized inventory')), 4000).unref()),
  ])
  assert.equal(await page.locator('.skillCell.mcp').count(), 0)
  list.resolve()
  await page.waitForSelector('.skillCell.mcp')
  await key('Escape')
  await key('3')
  await page.waitForSelector('.optic.sessions input:focus')
  await page.waitForFunction(() => document.querySelectorAll('.optic.sessions .timeRow').length >= 50)
  await page.evaluate(() => (window.formats = 0))
  for (let i = 0; i < 10; i++) await key('ArrowDown')
  const navigationFormats = await page.evaluate(() => window.formats)
  assert.ok(navigationFormats < 100, 'cursor movement redrew all timestamps ' + navigationFormats)
  const last = page.locator('.optic.sessions .timeRow').last()
  await last.scrollIntoViewIfNeeded()
  await last.locator('strong').waitFor()
  await page.locator('.optic.sessions input').focus()
  await key('ArrowUp')
  await page.locator('.timeRow[aria-selected=true] strong').waitFor()
  await key('Escape')
  await key('4')
  await page.waitForSelector('.optic.jobs .timeEmpty')
  assert.match(await page.locator('.optic.jobs .timeEmpty').first().innerText(), /读取任务/)
  cron.resolve()
  await page.waitForSelector('.optic.jobs .timeRow')
  await key('Escape')
  await page.waitForTimeout(1400)
  assert.equal(counters.cron, 1)
  emit(1, '其他会话完成', 'final')
  await page.waitForTimeout(80)
  await key('j')
  await page.waitForSelector('[data-record]')
  await key('Alt+5')
  await page.waitForSelector('.skillCell.mcp')
  await page.waitForTimeout(100)
  assert.equal(counters.agentpage, 1)
  assert.equal(counters.arsenal, 1)
  await key('Alt+2')
  await page.locator('[data-record]').first().click()
  await page.waitForSelector('.chat textarea:focus')
  await page.waitForFunction(() => document.querySelectorAll('.log .msg').length >= 100)
  await key('F8')
  await page.waitForSelector('.perfBar')
  await page.waitForSelector('.chat textarea:focus')
  await page.evaluate(() => (window.formats = 0))
  await page.keyboard.type('abcdefghijklmnopqrstuvwx')
  const formats = await page.evaluate(() => window.formats)
  assert.ok(formats < 100, 'typing re-rendered timestamps ' + formats)
  const prefix = '### 工作进展\n\n核实 **第一项** 与 [结果](report.md)。\n\n'.repeat(100)
  emit(0, prefix + '开始')
  await page.waitForSelector('.typing h3')
  await page.evaluate(() => (window.firstBlock = document.querySelector('.typing h3')))
  for (let i = 1; i <= 35; i++) {
    emit(0, prefix + '进度' + i)
    emit(2, '后台任务' + i)
  }
  await page.waitForFunction(() => document.querySelector('.typing')?.innerText.includes('进度35'))
  assert.ok(await page.evaluate(() => window.firstBlock === document.querySelector('.typing h3')))
  assert.doesNotMatch(await page.locator('.typing').innerText(), /后台任务/)
  emit(0, '即将完成')
  emit(0, '**本次已完成**', 'final')
  await page.getByText('本次已完成', { exact: true }).waitFor()
  await page.waitForTimeout(120)
  assert.equal(await page.locator('.typing').count(), 0)
  assert.equal(await page.inputValue('.chat textarea'), 'abcdefghijklmnopqrstuvwx')
  await key('F8')
  await page.waitForSelector('.perfBar', { state: 'detached' })
  assert.deepEqual(errors, [])
  console.log(
    'Progressive startup, concurrent MCP, scoped refresh, typing, live Markdown, final events and F8 passed',
    { formats, navigationFormats },
  )
} finally {
  list.resolve()
  cron.resolve()
  await browser.close()
  app.close()
}
