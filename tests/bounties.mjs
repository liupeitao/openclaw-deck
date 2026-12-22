import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import { Bounties } from '../server/bounties.mjs'
import assert from 'node:assert/strict'
const sources = [
  { id: 'reef', kind: 'gitee', name: '近月仓库', recent: true },
  { id: 'star', kind: 'json', name: '星港工坊', endpoint: 'https://example.test/tickets' },
]
let release,
  notify,
  delayed = false
const refreshing = new Promise((resolve) => {
  notify = resolve
})
const pause = new Promise((resolve) => {
  release = resolve
})
const bounties = new Bounties({
  sources,
  request: async (url) => {
    if (url.host === 'example.test')
      return Response.json([{ number: 77, title: '整理观测站的维护手册', state: 'open' }])
    if (url.pathname.endsWith('repos'))
      return Response.json([{ pushed_at: new Date().toISOString(), full_name: 'studio/tides' }])
    if (delayed) {
      notify()
      await pause
    }
    return Response.json(
      url.pathname.endsWith('/issues')
        ? [
            {
              number: 'I852',
              title: '修复潮位曲线在午夜的断点',
              assignee: { name: 'Nova' },
              body: '## 复现步骤\n\n1. 打开潮汐观测台\n2. 切换到午夜\n\n|站点|水位|\n|---|---|\n|东港|3.8 m|\n\n<script>alert(1)</script>',
              labels: [{ name: '图表' }],
              updated_at: '2026-01-19',
            },
          ]
        : [{ number: 61, title: '接入东海站实时观测流', body: '请确认采样率。' }],
    )
  },
})
const { b, calls } = fixture({ bounties })
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1380, height: 910 } })
page.setDefaultTimeout(11000)
const key = (k) => page.keyboard.press(k)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(app.url)
  await page.waitForSelector('nav')
  await key('m')
  await page.locator('.capital').nth(1).click()
  await page.waitForFunction(() => document.querySelectorAll('.bounties .list .row').length === 3)
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + '/bounties.png', animations: 'disabled' })
  delayed = true
  await page.locator('button[title="刷新当前来源"]').click()
  await Promise.race([
    refreshing,
    page.waitForTimeout(10000).then(() => {
      throw Error('Missing refresh request')
    }),
  ])
  await page.waitForSelector('.bounties .spin')
  assert.equal(await page.locator('.bounties .list .row').count(), 3)
  release()
  await page.waitForSelector('.bounties .spin', { state: 'detached' })
  assert.equal(await page.locator('.bounties .list .row').count(), 3)
  await page.keyboard.type('I852')
  await key('Enter')
  await page.waitForSelector('.warrant article table')
  assert.equal(await page.locator('.warrant script').count(), 0)
  await page.locator('.warrant .primary').click()
  await page.waitForSelector('.chat textarea:focus')
  const draft = await page.inputValue('.chat textarea')
  assert.ok(draft.includes('I852') && !draft.includes('复现步骤'))
  await key('Escape')
  await page.waitForSelector('.warrant article table')
  await key('Escape')
  await page.waitForSelector('.warrant', { state: 'detached' })
  assert.equal(await page.inputValue('.bounties input[data-search]'), 'I852')
  await page.locator('.posters input').setInputFiles({
    name: 'feed.json',
    mimeType: 'application/json',
    buffer: Buffer.from('[{"编号":12,"标题":"记录灯塔坐标"}]'),
  })
  await page.locator('.bounties .row').filter({ hasText: '灯塔坐标' }).waitFor()
  assert.ok(!calls.some(([m]) => ['sessions.create', 'chat.send'].includes(m)))
  assert.deepEqual(errors, [])
  console.log('Recent projects, Markdown details, draft scope, restoration and JSON import passed')
} finally {
  release()
  await browser.close()
  app.close()
}
