import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
const { b, calls, sessions } = fixture()
sessions[5].isMain = true
sessions[5].displayName = '控制室'
sessions[0].displayName = '观测站'
const request = b.client.request
let mode = 'offline'
let checks = 0
b.client.request = async (method, p) => {
  if (method !== 'tools.effective') return request(method, p)
  if (p.sessionKey === sessions[5].key) {
    checks++
    if (mode === 'offline') return { groups: [], notices: [{ id: 'mcp-not-yet-connected' }] }
    if (mode === 'discover') {
      mode = 'ready'
      return { groups: [], notices: [{ id: 'mcp-not-yet-listed' }] }
    }
    return { groups: [{ id: 'mcp', tools: [{ id: 'control.open', label: '控制室日志' }] }] }
  }
  return {
    groups: [
      {
        id: 'extension',
        tools: Array.from({ length: 76 }, (_, n) => ({
          id: 'station.' + n,
          source: 'mcp',
          label: '观测记录 ' + (n + 1),
          description: '读取传感器状态 ' + n,
          mcpServer: n < 50 ? 'station' : 'weather',
          deniedBySession: n === 75,
        })),
      },
    ],
  }
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined })
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
const key = (k) => page.keyboard.press(k)
try {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (t, ...a) {
      return t.startsWith('webgl') ? null : get.call(this, t, ...a)
    }
  })
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  await key('i')
  await page.waitForSelector('.vaultPane')
  await key('Alt+5')
  const choice = page.locator('.catalogChoice')
  await choice.waitFor()
  assert.match(await choice.innerText(), /76 项/)
  const source = page.locator('.sourceList')
  const selected = () => source.locator('option:checked').innerText()
  assert.match(await selected(), /主会话/)
  assert.equal(await page.locator('.skillCell').count(), 0)
  await key('Alt+s')
  await page.waitForSelector('.sourceList:focus')
  await key('Control+f')
  await page.waitForSelector('.vaultSearch input:focus')
  for (let i = 0; i < 8 && !(await choice.evaluate((el) => el === document.activeElement)); i++)
    await key('Tab')
  assert.ok(await choice.evaluate((el) => el === document.activeElement))
  await key('Enter')
  await page.waitForSelector('.skillCell.mcp')
  assert.match(await selected(), /观测站/)
  await key('ArrowDown')
  await page.locator('.mcpPeek').filter({ hasText: '读取传感器状态 0' }).waitFor()
  await key('Enter')
  await page.locator('.toolProfile code').filter({ hasText: 'station.0' }).waitFor()
  await key('Escape')
  await page.waitForSelector('.skillCell.mcp:focus')
  for (let n = 0; n < 9; n++) {
    await key('PageDown')
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  }
  await page.waitForSelector('#gear-75.keyActive')
  assert.equal(await page.locator('.itemTip').count(), 0)
  assert.match(await page.locator('.mcpPeek').innerText(), /受限/)
  await page.keyboard.type('missing')
  await page.locator('.clearInventory button').click()
  await page.waitForSelector('.vaultSearch input:focus')
  assert.equal(await page.inputValue('.vaultSearch input'), '')
  console.log('Empty MCP, explicit source change, grid paging, restricted detail and clear filters passed')
  mode = 'discover'
  const before = checks
  await key('Alt+s')
  await key('ArrowDown')
  await page.locator('.catalogState').filter({ hasText: '仍在获取' }).waitFor()
  await page.getByRole('button', { name: '控制室日志' }).waitFor()
  assert.equal(checks - before, 2)
  assert.equal(await page.locator('.skillCell').count(), 1)
  assert.equal(calls.filter(([m]) => m === 'chat.send').length, 0)
  assert.deepEqual(errors, [])
  console.log('Delayed discovery refresh, session isolation and read-only browsing passed')
} finally {
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/catalog.png' })
  await browser.close()
  app.close()
}
