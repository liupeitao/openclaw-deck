import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
const { b, calls } = fixture()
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
  await page.locator('.stations button').nth(i).click()
  await wait('dialog.visor[open] input:focus')
}
const box = page.locator('.opticSearch input')
const picked = page.locator('.opticEntry[aria-selected=true] strong')
const compass = () => page.locator('.telemetry').textContent()
try {
  await page.addInitScript(() =>
    localStorage.setItem('oc.deck:preferences', JSON.stringify({ quality: 1, light: 'night' })),
  )
  await page.goto(app.url)
  await wait('.port .agent')
  await page.waitForTimeout(800)
  await key('c')
  await page.waitForFunction(() => document.querySelector('.telemetry')?.textContent.includes('巡航'))
  await page.waitForTimeout(1200)
  await station(0)
  const hold = await place()
  assert.match(await compass(), /巡航/)
  assert.equal(await page.locator('.opticEntry').count(), 5)
  assert.match(await page.locator('.opticTitle').innerText(), /27/)
  await key('ArrowDown')
  assert.equal(await picked.textContent(), 'Orbit')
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
  await station(1)
  await wait('.optic.feed')
  await shot('visor-feed')
  await key('Alt+4')
  await wait('.optic.jobs')
  assert.equal(await page.locator('dialog[open]').count(), 1)
  await box.fill('周报')
  await picked.waitFor()
  await key('Enter')
  await wait('.jobInfo')
  await key('Escape')
  await wait('.optic.jobs input:focus')
  assert.equal(await box.inputValue(), '周报')
  await box.fill('')
  await shot('visor-jobs')
  await key('Escape')
  await station(2)
  await wait('.optic.jobs')
  await key('Escape')
  await station(3)
  await wait('.optic.sessions')
  await shot('visor-sessions')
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
  await page.setViewportSize({ width: 844, height: 390 })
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
