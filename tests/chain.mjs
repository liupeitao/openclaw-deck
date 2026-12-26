import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
const { b, calls } = fixture()
const request = b.client.request
const agents = ['kitty', 'ken', 'yanzhou', 'bench', 'clawdex'].map((id) => ({ id, name: id }))
let fail = true
b.client.request = async (method, p) => {
  if (method === 'agents.list') return { agents, defaultId: 'kitty' }
  if (method === 'chat.send' && fail && p.message.includes('定位代码')) {
    fail = false
    throw Error('模拟网关未确认')
  }
  return request(method, p)
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--disable-webgl'],
})
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
page.setDefaultTimeout(6200)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const key = (k) => page.keyboard.press(k)
const shot = (name) => process.env.SHOTS && page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
const stages = page.locator('.chainNode')
const select = (i) => key('Alt+' + (i + 1))
const send = async (i, retry = false) => {
  await select(i)
  if (retry) await page.getByText('重新派发', { exact: true }).click()
  else await page.locator('.chainDetail button').filter({ hasText: '派发给' }).click()
  await page.locator('.confirm .primary').click()
  if (i === 1 && !retry) {
    await page
      .getByText(/模拟网关未确认/)
      .first()
      .waitFor()
  }
  await page.locator('dialog.confirm').waitFor({ state: 'detached' })
}
const accept = async (i) => {
  await select(i)
  await stages.nth(i).filter({ hasText: '待验收' }).waitFor()
  await page.getByText('读取结果').click()
  const text = page.getByLabel('交接摘要', { exact: true })
  await text.waitFor()
  assert.match(await text.inputValue(), /收到指令/)
  await text.fill('已验证第' + i + '步')
  await page.locator('.chainDetail .primary').click()
  await stages.nth(i).filter({ hasText: '已验收' }).waitFor()
}
try {
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  await key('g')
  await page.locator('.crew .tools button').filter({ hasText: '开发接力' }).click()
  await page.getByLabel('接力目标').fill('模拟仓库 · 修复搜索框重复加载，验证回车定位')
  const creates = () => calls.filter(([m]) => m === 'sessions.create').map(([, p]) => p)
  const texts = () => calls.filter(([m]) => m === 'chat.send').map(([, p]) => p.message)
  assert.equal(creates().length, 0)
  await select(2)
  assert.equal(await page.locator('.chainDetail button').filter({ hasText: '派发给' }).count(), 0)
  await send(0)
  await key('Escape')
  // Opening from G returns to the crew first. Global shortcuts are scoped to the deck.
  await page.waitForSelector('dialog.crew[open]')
  await key('Escape')
  await page.waitForSelector('dialog[open]', { state: 'detached' })
  await key('6')
  await accept(0)
  await send(1)
  await send(1, true)
  await accept(1)
  await send(2)
  await accept(2)
  await send(3)
  await send(4)
  await select(5)
  await shot('chain')
  assert.equal(texts().length, 5)
  await accept(3)
  await accept(4)
  await send(5)
  await accept(5)
  assert.match(texts().at(-1), /已验证第3步/)
  assert.match(texts().at(-1), /已验证第4步/)
  assert.deepEqual(
    creates().map((s) => s.agentId),
    ['kitty', 'yanzhou', 'yanzhou', 'ken', 'yanzhou', 'bench', 'kitty'],
  )
  assert.deepEqual(
    creates().map((s) => s.permissionMode),
    ['read-only', 'read-only', 'read-only', 'guarded', 'read-only', 'guarded', 'read-only'],
  )
  await page.setViewportSize({ width: 390, height: 810 })
  assert.ok(await page.locator('.chainRoom').evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
  await shot('chain-small')
  assert.deepEqual(errors, [])
  console.log(
    'Six stages with manual gates, preserved state, failed-stage retry, parallel review, exact roles and edited handoffs passed',
  )
} catch (e) {
  await shot('failed')
  throw e
} finally {
  await browser.close()
  app.close()
}
