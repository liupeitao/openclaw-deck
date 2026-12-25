import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
const { b, calls, jobs, sessions } = fixture()
const now = Date.now()
const minute = 60000
const plan = (title, agent, minutesAgo, inMinutes, status) => ({
  ...jobs[0],
  id: 'demo-' + title,
  name: title,
  agentId: agent,
  schedule: { everyMs: (minutesAgo + inMinutes) * minute },
  state: {
    lastRunStatus: status,
    lastRunAtMs: now - minutesAgo * minute,
    nextRunAtMs: now + inMinutes * minute,
  },
})
jobs.push(
  plan('仓库变更摘要', 'atlas', 7, 23, 'ok'),
  plan('更新项目索引', 'pixel', 20, 40, 'ok'),
  plan('归档构建日志', 'echo', 74, 46, 'skipped'),
  plan('收集告警样本', 'nova', 28, 2, 'ok'),
  { ...plan('备份工作区', 'quark', 130, 50, 'ok'), enabled: false },
  { ...plan('界面回归检查', 'orbit', 5, 15, 'ok'), state: { nextRunAtMs: now + 480 * minute } },
  { ...plan('离线资源校验', 'echo', 15, 45, 'ok'), state: { nextRunAtMs: now - 180 * minute } },
)
Object.assign(jobs[0].state, { runningAtMs: now - minute, nextRunAtMs: now + 59 * minute })
jobs[0].schedule = { everyMs: 60 * minute }
jobs[1].state.nextRunAtMs = now + 7 * minute
jobs[1].schedule = { everyMs: 15 * minute }
const weekly = new Date(now - 14 * minute)
weekly.setSeconds(0, 0)
jobs[2].state.lastRunAtMs = weekly.getTime()
jobs[2].state.nextRunAtMs = weekly.getTime() + 7 * 24 * 60 * minute
jobs[2].schedule = { expr: [weekly.getMinutes(), weekly.getHours(), '*', '*', weekly.getDay()].join(' ') }
sessions[2].status = 'error'
sessions[3].status = 'timeout'
;[
  '追踪发布流水线',
  '梳理依赖更新范围',
  '排查服务超时',
  '汇总待审批的变更',
  '核对测试清单',
  '设计文档预览交互',
].forEach((title, i) => {
  sessions[i + 5].displayName = title
})
const request = b.client.request
b.client.request = async (method, params) => {
  const result = await request(method, params)
  if (method !== 'agents.list') return result
  return {
    ...result,
    agents: [
      ...result.agents,
      ...Array.from({ length: 21 }, (_, n) => ({
        id: 'guide-' + n,
        name: '向导 ' + n,
        model: { primary: 'test/local' },
      })),
    ],
  }
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1480, height: 840 } })
page.setDefaultTimeout(16000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const key = (k) => page.keyboard.press(k)
const wait = (s) => page.waitForSelector(s)
const place = () => page.locator('.telemetry svg.lucide-navigation').getAttribute('style')
const shot = async (n) => {
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + '/' + n + '.png', animations: 'disabled' })
}
const station = async (i) => {
  assert.equal(await page.locator('.stations button').count(), 1)
  await page.locator('header nav button[aria-keyshortcuts="' + [2, 5, 4, 3][i] + '"]').click()
  await wait('dialog.visor[open] input:focus')
}
const box = page.locator('.opticSearch input')
const picked = page.locator('.opticEntry[aria-selected=true] strong')
const compass = () => page.locator('.telemetry').textContent()
try {
  await page.addInitScript(() =>
    localStorage.setItem('oc.deck:preferences', JSON.stringify({ quality: 1, light: 'night' })),
  )
  await page.addInitScript(() => {
    window.draws = 0
    const proto = WebGL2RenderingContext.prototype
    for (const key of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const draw = proto[key]
      proto[key] = function (...args) {
        window.draws++
        return draw.apply(this, args)
      }
    }
  })
  await page.goto(app.url)
  await wait('.port .agent')
  await page.waitForTimeout(800)
  await shot('nav-deck')
  assert.deepEqual(await page.locator('header nav kbd').allTextContents(), ['1', '2', '3', '4', '5', 'L'])
  assert.match(await page.locator('.controls.right').textContent(), /系统快捷键\?/)
  await key('?')
  await wait('.keyGuide[open]')
  await key('Escape')
  for (const [k, scope] of [
    [2, 'agents'],
    [3, 'sessions'],
    [4, 'jobs'],
    [5, 'feed'],
  ]) {
    await page.locator('header nav button[aria-keyshortcuts="' + k + '"]').click()
    await wait('.optic.' + scope + ' input:focus')
    assert.match(await page.locator('.opticTop').innerText(), /指挥甲板/)
    assert.equal(await page.locator('.telemetry:visible').count(), 0)
    if (scope === 'sessions') {
      await page.waitForTimeout(500)
      const held = await page.evaluate(() => window.draws)
      assert.ok(held > 0)
      await key('ArrowDown')
      await page.waitForTimeout(440)
      assert.equal(await page.evaluate(() => window.draws), held)
    }
    await key('Alt+2')
    await key('Escape')
    await page.waitForSelector('dialog.visor', { state: 'detached' })
  }
  await key('c')
  await page.waitForFunction(() => document.querySelector('.telemetry')?.textContent.includes('巡航'))
  await page.waitForTimeout(1200)
  await shot('nav-flight')
  assert.equal(await page.locator('.stations kbd').innerText(), 'R')
  await station(0)
  const hold = await place()
  assert.match(await compass(), /巡航/)
  assert.equal(await page.locator('.opticEntry').count(), 5)
  assert.match(await page.locator('.opticTitle').innerText(), /27/)
  await page.waitForTimeout(500)
  const draws = await page.evaluate(() => window.draws)
  assert.ok(draws > 0)
  assert.match(await page.locator('main > canvas').evaluate((e) => getComputedStyle(e).filter), /blur/)
  await key('ArrowDown')
  assert.equal(await picked.textContent(), 'Orbit')
  await page.waitForTimeout(440)
  assert.equal(await page.evaluate(() => window.draws), draws)
  await shot('visor-agents')
  await page.keyboard.type('guide-20')
  assert.equal(await picked.textContent(), '向导 20')
  await box.fill('definitely-empty')
  assert.equal(await picked.count(), 0)
  await key('Enter')
  await wait('.opticEmpty')
  await box.fill('orb')
  await key('Alt+i')
  await wait('.vaultTabs')
  await key('Escape')
  await wait('.opticSearch input:focus')
  assert.equal(await box.inputValue(), 'orb')
  assert.equal(await place(), hold)
  await key('Enter')
  await page.waitForSelector('dialog.visor', { state: 'detached' })
  assert.match(await compass(), /巡航/)
  await page.waitForFunction(
    (v) => document.querySelector('.telemetry svg.lucide-navigation')?.getAttribute('style') !== v,
    hold,
  )
  assert.ok((await page.evaluate(() => window.draws)) > draws)
  await station(1)
  await wait('.optic.feed')
  await page.locator('dialog.visor .toast').waitFor({ state: 'hidden' })
  await shot('visor-feed')
  assert.ok((await page.locator('.timeRow').getByText('运行中', { exact: true }).count()) >= 1)
  await page.locator('.opticFilters').getByText('定时任务').click()
  assert.equal(await page.locator('.timeRow .timeKind:not(.cron)').count(), 0)
  assert.equal(await picked.textContent(), '构建报告')
  await key('Alt+4')
  await wait('.optic.jobs')
  assert.equal(await page.locator('dialog[open]').count(), 1)
  await box.fill(jobs[2].schedule.expr)
  assert.equal(await picked.textContent(), '周报汇总')
  await box.fill('周报')
  await picked.waitFor()
  await key('Enter')
  await wait('.jobInfo')
  await key('Escape')
  await wait('.optic.jobs input:focus')
  assert.equal(await box.inputValue(), '周报')
  await box.fill('')
  await shot('visor-jobs')
  const history = page.locator('.timeLane:not(.planned)')
  const future = page.locator('.timeLane.planned')
  assert.equal(await history.locator('strong').first().textContent(), '构建报告')
  assert.equal(await future.locator('strong').first().textContent(), '收集告警样本')
  assert.equal(await future.locator('.laneHead span').first().textContent(), '8')
  assert.equal(await future.locator('.timeStale').textContent(), '待同步 1')
  assert.equal(await future.locator('.timeRow').filter({ hasText: '备份工作区' }).count(), 0)
  assert.equal(await future.getByText('待同步', { exact: true }).count(), 1)
  const height = async (lane) => (await lane.locator('.timeRow').first().boundingBox()).height
  assert.equal(await height(history), await height(future))
  await key('ArrowRight')
  await wait('.planned [aria-selected=true]')
  assert.equal(await picked.textContent(), '构建报告')
  await key('Enter')
  await wait('.jobInfo')
  await key('Escape')
  await wait('.planned [aria-selected=true]')
  await key('ArrowLeft')
  assert.equal(await history.locator('[aria-selected=true]').count(), 1)
  await box.fill('周报')
  await key('ArrowRight')
  assert.equal(await history.locator('[aria-selected=true]').count(), 1)
  await key('Alt+ArrowRight')
  await wait('.planned [aria-selected=true]')
  await page.locator('.opticFilters').getByText('已暂停').click()
  await box.fill('')
  assert.equal(await picked.textContent(), '备份工作区')
  assert.equal(await future.locator('.timeRow').count(), 0)
  await key('Escape')
  await station(2)
  await wait('.optic.jobs')
  await key('Escape')
  await station(3)
  await wait('.optic.sessions')
  await shot('visor-sessions')
  assert.ok(await page.locator('.timeScroll').evaluate((e) => e.scrollWidth <= e.clientWidth))
  await page.locator('.opticFilters').getByText('异常').click()
  assert.deepEqual(await page.locator('.timeState').allTextContents(), ['失败', '超时'])
  await page.locator('.opticFilters').getByText('全部').click()
  const visibleRows = () =>
    page.locator('.timeScroll').evaluate((scroller) => {
      const { top, bottom } = scroller.getBoundingClientRect()
      return [...scroller.querySelectorAll('.timeRow')]
        .filter((row) => {
          const r = row.getBoundingClientRect()
          return r.top >= top && r.bottom <= bottom
        })
        .map((r) => r.id)
    })
  const density = (await visibleRows()).length
  console.log('Fully visible session rows', density)
  assert.ok(density >= 9)
  await key('PageDown')
  await key('PageDown')
  const deep = await box.getAttribute('aria-activedescendant')
  await key('Enter')
  await wait('dialog.chat[open] textarea:focus')
  await key('Escape')
  await wait('.optic.sessions input:focus')
  await page.waitForTimeout(300)
  assert.equal(await box.getAttribute('aria-activedescendant'), deep)
  assert.ok((await visibleRows()).includes(deep))
  await box.fill('清单')
  await key('ArrowDown')
  const before = await picked.textContent()
  await key('Enter')
  await wait('dialog.chat[open] textarea:focus')
  await key('Escape')
  await wait('.optic.sessions input:focus')
  assert.equal(await box.inputValue(), '清单')
  assert.equal(await picked.textContent(), before)
  await key('Alt+n')
  await wait('.chat[open] textarea:focus')
  assert.match(await page.locator('.chat h2').textContent(), /新建会话/)
  await key('Escape')
  await wait('.optic.sessions input:focus')
  await key('Alt+2')
  await wait('.optic.agents')
  assert.equal(await picked.textContent(), 'Orbit')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(420)
  await shot('visor-phone')
  for (const selector of [
    '.opticSearch input',
    '.opticAccept',
    '.opticFoot button:first-child',
    '.opticTop button:last-child',
  ]) {
    const rect = await page.locator(selector).first().boundingBox()
    assert.ok(
      rect && rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 391 && rect.y + rect.height <= 845,
      selector,
    )
  }
  await key('Alt+4')
  await wait('.optic.jobs .laneSwitch')
  await page.locator('.laneSwitch button').last().click()
  await wait('.planned [aria-selected=true]')
  await shot('visor-jobs-mobile')
  assert.ok(await page.locator('.timeScroll:visible').evaluate((e) => e.scrollWidth <= e.clientWidth))
  await key('Alt+3')
  await wait('.optic.sessions')
  await shot('visor-sessions-mobile')
  assert.ok(await page.locator('.timeScroll').evaluate((e) => e.scrollWidth <= e.clientWidth))
  await page.setViewportSize({ width: 844, height: 390 })
  await shot('visor-sessions-landscape')
  const more = await page.locator('.timeActions > button').boundingBox()
  const viewport = await page.locator('.timeScroll').boundingBox()
  assert.ok(more.y >= viewport.y + viewport.height || more.y + more.height <= viewport.y)
  await key('Alt+4')
  await wait('.optic.jobs .laneSwitch')
  await shot('visor-jobs-landscape')
  await key('Alt+2')
  await wait('.optic.agents')
  await page.waitForTimeout(300)
  await shot('visor-landscape')
  await page.getByRole('button', { name: '收起目镜' }).click()
  assert.match(await compass(), /巡航/)
  await page.setViewportSize({ width: 1366, height: 850 })
  await key('3')
  await wait('.optic.sessions input:focus')
  const other = page.locator('.opticEntry[aria-selected=false]').first()
  const name = await other.locator('strong').textContent()
  await other.click()
  await wait('dialog.chat[open] textarea:focus')
  await key('Escape')
  await wait('.optic.sessions input:focus')
  assert.equal(await picked.textContent(), name)
  await key('Enter')
  await wait('dialog.chat[open] textarea:focus')
  await key('Alt+w')
  await wait('.bubbleCopy')
  assert.match(await compass(), /巡航/)
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await key('t')
  await wait('dialog.chat[open] textarea:focus')
  await key('Escape')
  await wait('.bubbleCopy')
  await key('Escape')
  await page.waitForFunction(() => !document.querySelector('.telemetry')?.textContent.includes('巡航'))
  await key('2')
  await wait('.optic.agents')
  await key('Escape')
  assert.doesNotMatch(await compass(), /巡航/)
  assert.ok(!calls.some(([m]) => ['chat.send', 'sessions.create', 'cron.run'].includes(m)))
  assert.deepEqual(errors, [])
  console.log(
    'Visor: 27 agents, flight hold/resume, four scopes, filtering, Enter, profile, jobs, session, Alt+N, mobile, pointer return, companion, brake passed.',
  )
} catch (e) {
  console.log(
    'UI',
    await page.locator('dialog[open]').evaluateAll((nodes) => nodes.map((el) => el.className)),
    errors,
  )
  await shot('visor-error')
  throw e
} finally {
  await browser.close()
  app.close()
}
