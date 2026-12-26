import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

const { b, sessions } = fixture()
const original = b.client.request
const root = sessions[0]
const names = Array.from({ length: 19 }, (_, i) => '观测站 ' + String(i + 1).padStart(2, '0'))
const stats = { plan: 0, diff: 0, child: 0, files: 0 }
let failTail = true
let diffStarted, diffDone
const lag = 1800
sessions.splice(
  0,
  sessions.length,
  ...Array.from({ length: 137 }, (_, i) => ({
    ...root,
    key: 'agent:nova:deck:' + i,
    sessionId: 'generation-' + i,
    updatedAt: root.updatedAt - i * 1000,
    displayName: '海岸采样记录 ' + (i + 1),
    category: names[i < 100 ? i % 7 : 7 + (i % 10)],
    status: 'done',
    activeRunIds: [],
  })),
)
for (const [i, category] of [names[0], names[17], names[18], ''].entries()) {
  sessions.push({
    ...sessions[0],
    key: 'agent:nova:deck:archived-' + i,
    sessionId: 'old-' + i,
    category,
    archived: true,
    displayName: ['一号站 · 春季测量', '十八号站 · 历史报告', '十九号站 · 秋季复核', '未分组旧记录'][i],
  })
}
let archiveReads = 0
b.client.request = async (method, p) => {
  if (method === 'sessions.groups.list') return { groups: names.map((name) => ({ name })) }
  if (method === 'sessions.list') {
    if (p.spawnedBy) {
      stats.child++
      return { sessions: [] }
    }
    if (failTail && p.agentId && p.offset >= 100) throw Error('模拟后续分页失败')
    if (p.archived) archiveReads++
    const rows = sessions.filter(
      (row) =>
        !!p.archived === !!row.archived &&
        (!p.agentId || row.agentId === p.agentId) &&
        (p.group == null || row.category === p.group),
    )
    return { sessions: rows.slice(p.offset, p.offset + p.limit), totalCount: rows.length }
  }
  if (method === 'progressCard.get') {
    stats.plan++
    return { card: { sessionKey: p.sessionKey, markdown: '已汇总观测记录 · ' + stats.plan, steps: [] } }
  }
  if (method === 'sessions.diff') {
    stats.diff++
    diffStarted = performance.now()
    await delay(lag)
    diffDone = performance.now()
    return { sessionKey: p.sessionKey, files: [{ path: 'summary.md', additions: 12 }], additions: 12 }
  }
  if (method === 'artifacts.list') {
    stats.files++
    return { artifacts: [{ id: 'report', fileName: '观测日报.md' }] }
  }
  return original(method, p)
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage({ viewport: { width: 1540, height: 960 } })
page.setDefaultTimeout(6000)
await page.addInitScript(() => {
  window.measures = {}
  new MutationObserver(() => {
    for (const cls of ['contextHeader', 'contextPlan', 'contextOutputs', 'contextChanges']) {
      if (!window.measures[cls] && document.querySelector('.' + cls))
        window.measures[cls] = Math.round(performance.now())
    }
  }).observe(document, { subtree: true, childList: true })
  const orig = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (t, ...a) {
    return t.startsWith('webgl') ? null : orig.call(this, t, ...a)
  }
})
const shot = async (name) =>
  process.env.SHOTS &&
  page.screenshot({ path: process.env.SHOTS + '/rail-' + name + '.png', animations: 'disabled' })
try {
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  await page.keyboard.press('2')
  await page.locator('.optic.sessions .timeRow').first().click()
  await page.waitForSelector('.contextHeader')
  await page.waitForSelector('.contextPlan')
  const plan = performance.now()
  await page.waitForSelector('.contextOutputs')
  const files = performance.now()
  await page.getByText('正在读取文件变更…').waitFor()
  b.handlers.onEvent({ event: 'progressCard.changed', payload: { sessionKey: root.key, revision: 2 } })
  await page.getByText('已汇总观测记录 · 2').waitFor()
  assert.equal(diffDone, undefined)
  await shot('progress')
  await page.waitForSelector('.contextChanges')
  const timings = await page.evaluate(() => window.measures)
  console.log({
    fromHeaderMs: timings.contextPlan - timings.contextHeader,
    outputMs: timings.contextOutputs - timings.contextHeader,
    changesMs: timings.contextChanges - timings.contextHeader,
    planVsRpcMs: Math.round(plan - diffStarted),
    waitForDiffMs: Math.round(diffDone - diffStarted),
    stats,
  })
  assert.ok(files < diffDone && plan < diffDone, 'other sections must render while the diff is still pending')
  assert.deepEqual(stats, { plan: 2, diff: 1, child: 1, files: 1 })
  const switchTo = (title) =>
    page
      .locator('.railItem')
      .filter({ hasText: new RegExp(title + '(?![0-9])') })
      .first()
      .click()
  await switchTo('海岸采样记录 8')
  await page.getByText('已汇总观测记录 · 3').waitFor()
  await switchTo('海岸采样记录 1')
  await page.getByText('已汇总观测记录 · 2').waitFor()
  await delay(lag + 100)
  assert.equal(await page.locator('.contextPlan p').textContent(), '已汇总观测记录 · 2')
  assert.deepEqual(stats, { plan: 3, diff: 2, child: 2, files: 2 })
  await page.reload()
  await page.waitForSelector('.port .agent')
  await page.keyboard.press('j')
  const nav = page.locator('.deskGroups')
  const button = (name) => nav.locator('button').filter({ hasText: name }).first()
  await page.waitForSelector('.groupsRetry')
  await button(names[0]).waitFor()
  assert.equal(archiveReads, 0)
  assert.equal(await nav.locator('button').count(), 10)
  failTail = false
  await page.click('.groupsRetry')
  await button(names[16]).waitFor()
  assert.equal(await nav.locator('button').count(), 20)
  await button('已归档').click()
  await button(names[18]).waitFor()
  assert.match(await button(names[0]).innerText(), /另有未归档/)
  assert.match(await button(names[17]).innerText(), /仅归档/)
  assert.equal(await nav.locator('button').count(), 6)
  await page.locator('#vault-results [data-record]').nth(3).waitFor()
  await shot('archived')
  await button(names[17]).click()
  const records = page.locator('#vault-results [data-record]')
  await records.filter({ hasText: '十八号站' }).waitFor()
  assert.equal(await records.count(), 1)
  await button('未分组').click()
  await records.filter({ hasText: '未分组旧记录' }).waitFor()
  assert.equal(await records.count(), 1)
  await button('全部会话').click()
  await button(names[16]).waitFor()
  assert.doesNotMatch(await nav.innerText(), /观测站 18|观测站 19/)
  await page.setViewportSize({ width: 390, height: 844 })
  const select = page.locator('.vaultSearch select[aria-label="分类"]')
  await select.selectOption('archived')
  await select.selectOption('archived:' + names[18])
  await records.filter({ hasText: '十九号站' }).waitFor()
  assert.equal(await records.count(), 1)
  console.log(
    'Progressive context, independent plan refresh, catalog retry, desktop/mobile archive groups passed',
  )
} catch (error) {
  await shot('panels-error')
  throw error
} finally {
  await browser.close()
  app.close()
}
