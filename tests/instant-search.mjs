import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

const { b, sessions } = fixture()
const records = Array.from({ length: 151 }, (_, i) => ({
  ...sessions[0],
  sessionId: randomUUID(),
  key: 'agent:nova:deck:' + i,
  displayName: i === 0 ? '查询 xiaoxi 的处理进度' : i === 132 ? 'Xiaoxi 第二页' : '归纳部署文档 ' + i,
  activeRunIds: [],
  status: i === 0 ? 'timeout' : 'done',
  updatedAt: Date.now() - i * 5000,
}))
const rpc = b.client.request
const queries = []
const late = Promise.withResolvers()
let fail = true
b.client.request = async (method, p) => {
  if (method !== 'sessions.list') return rpc(method, p)
  let data = records
  if (p.agentId && p.search) {
    const q = p.search
    queries.push(q)
    data = records.filter((r) => r.displayName.toLowerCase().includes(q.toLowerCase()))
    if (p.archived) data = []
    else if (q === 'xi') {
      // Add a metadata match, a hit beyond the first page, and a duplicate.
      data = [records[1], records[132], records[0], records[0]]
      await sleep(280)
    } else if (q === 'xia') {
      await late.promise
      data = [records[2]]
    } else if (q === 'xiao') await sleep(280)
    else if (q === '进度') data = [records[1]]
    else if (q === '部署文档 5') data = [{ ...records[5], sessionId: randomUUID() }]
    else if (q === '查询' && fail) throw Error('timeout')
    else if (q === '处理') throw Error('没有权限')
  }
  return {
    sessions: data.slice(p.offset, p.offset + p.limit),
    totalCount: data.length,
    hasMore: p.offset + p.limit < data.length,
  }
}

const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--disable-webgl'],
})
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
page.setDefaultTimeout(5500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const key = (k) => page.keyboard.press(k)
const rows = page.locator('#vault-results [data-record]')
const box = page.locator('.vaultSearch input')
const badge = page.locator('.speedRead')
const done = async () => page.waitForFunction(() => window.trace?.end != null)
const trace = () => page.evaluate(() => window.trace)
const report = async () => {
  const t = await trace()
  console.log(t)
  assert.equal(t.blank, undefined)
  assert.ok(t.first < 230 && t.first < t.end)
}

try {
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  await key('j')
  await rows.first().waitFor()
  assert.equal(await rows.count(), 100)
  const first = await rows.first().getAttribute('id')
  await page.evaluate(() => {
    document.addEventListener(
      'input',
      (e) => {
        if (e.target.matches('.vaultSearch input'))
          window.trace = { word: e.target.value, start: performance.now() }
      },
      true,
    )
    new MutationObserver(() => {
      const t = window.trace
      const pane = document.querySelector('#vault-results')
      if (!t || t.end != null || !pane) return
      const ms = Math.round(performance.now() - t.start)
      if (pane.textContent.includes('正在读取网关数据')) t.blank ??= ms
      if (pane.querySelector('[data-record] mark')?.textContent.toLowerCase() === t.word.toLowerCase())
        t.first ??= ms
      if (pane.getAttribute('aria-busy') === 'false') t.end = ms
    }).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-busy'],
    })
  })

  await box.fill('xi')
  assert.equal(await rows.count(), 1)
  assert.equal(await rows.first().locator('mark').innerText(), 'xi')
  assert.deepEqual(queries, [])
  assert.match(await badge.innerText(), /补全中/)
  await key('ArrowDown')
  assert.equal(await box.getAttribute('aria-activedescendant'), first)
  await done()
  await report()
  assert.equal(await rows.count(), 3)
  assert.match(await rows.first().innerText(), /第二页/)
  assert.equal(await rows.nth(1).getAttribute('id'), first)
  assert.equal(await box.getAttribute('aria-activedescendant'), first)
  assert.equal(await page.locator('.keyActive[data-record]').getAttribute('id'), first)
  assert.ok(parseInt(await badge.innerText(), 10) >= 490)
  await badge.click()
  assert.match(await page.locator('.speedDetails').innerText(), /搜索总计.*输入等待.*请求.*服务端/)
  await badge.click()

  // Cached second-page hits should also be available on a more specific query.
  const started = page.waitForRequest(
    (r) => r.url().endsWith('/api/agentpage') && r.postDataJSON().search === 'xia',
  )
  await box.fill('xia')
  const pending = await started
  await box.fill('xiao')
  assert.equal(await rows.count(), 2)
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/instant-local.png' })
  await done()
  await report()
  const response = pending.response()
  late.resolve()
  await (await response).finished()
  await page.waitForTimeout(60)
  assert.equal(await rows.count(), 2)
  assert.match(await rows.first().innerText(), /处理进度/)
  await box.fill('xi')
  await done()
  assert.equal(await badge.innerText(), '缓存')
  assert.equal(queries.filter((q) => q === 'xi').length, 1)
  assert.equal(await rows.count(), 3)
  await page.locator('.vaultSearch select').selectOption('archived')
  assert.equal(await rows.count(), 0)
  await page.getByText('暂无匹配会话').waitFor()
  await page.locator('.vaultSearch select').selectOption('')
  await rows.first().waitFor()
  assert.equal(await rows.count(), 3)

  await box.fill('查询')
  await page.locator('.searchNotice').waitFor()
  assert.equal(await rows.count(), 1)
  assert.equal(await badge.innerText(), '仅本地')
  await key('ArrowDown')
  fail = false
  await key('Alt+r')
  await page.locator('.searchNotice').waitFor({ state: 'detached' })
  await page.waitForSelector('#vault-results[aria-busy=false]')
  assert.equal(queries.filter((q) => q === '查询').length, 2)
  assert.equal(await box.getAttribute('aria-activedescendant'), first)
  await box.fill('进度')
  await key('ArrowDown')
  await done()
  assert.equal(await box.getAttribute('aria-activedescendant'), first)
  assert.equal(await rows.count(), 2)
  await page.locator('.localMatch').waitFor()
  // A new generation with the same id must still invalidate the keyboard selection.
  await box.fill('部署文档 5')
  await key('ArrowDown')
  await done()
  await page.getByText(/请按 ↑ ↓ 重新选择/).waitFor()
  await key('Enter')
  assert.equal(await box.count(), 1)
  assert.equal(await box.getAttribute('aria-activedescendant'), null)
  await key('ArrowDown')
  assert.equal(await box.getAttribute('aria-activedescendant'), await rows.first().getAttribute('id'))

  // Opening a local result cancels the unsent lookup. Escape restores the selected row.
  await box.fill('XiaoXi')
  await key('ArrowDown')
  await key('Enter')
  await page.waitForSelector('.chat textarea:focus')
  assert.ok(!queries.includes('XiaoXi'))
  await key('Escape')
  await page.waitForSelector('[data-record]:focus')
  assert.equal(await page.locator('[data-record]:focus').getAttribute('id'), first)
  await box.fill('处理')
  await done()
  assert.equal(await rows.count(), 0)
  assert.match(await page.locator('#vault-results').innerText(), /权限/)
  assert.deepEqual(errors, [])
  console.log('Immediate results, ordering, selection, stale response, retry, scope and access checks passed')
} finally {
  late.resolve()
  await browser.close()
  app.close()
}
