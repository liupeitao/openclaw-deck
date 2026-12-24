import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
const { b, calls } = fixture()
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 720, height: 540 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (event) => {
  if (event.type() === 'error' && /shader|WebGLProgram/i.test(event.text())) errors.push(event.text())
})
page.setDefaultTimeout(28000)
try {
  await page.addInitScript(() =>
    localStorage.setItem('oc.deck:preferences', JSON.stringify({ quality: 0.75 })),
  )
  await page.goto(app.url)
  await page.waitForSelector('nav')
  await page.waitForTimeout(1700)
  await page.keyboard.press('m')
  await page.waitForSelector('.atlas input:focus')
  await page.keyboard.type('Orbit')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.near')
  await page.waitForFunction(() => document.querySelector('.telemetry')?.textContent.includes('Shift'))
  assert.match(await page.textContent('.near'), /orbit/i)
  await page.keyboard.press('f')
  await page.waitForSelector('.chat textarea:focus')
  assert.equal(await page.inputValue('.chat textarea'), '')
  assert.match(await page.textContent('.chat h2'), /Orbit/)
  await page.keyboard.press('Escape')
  await page.waitForSelector('.chat', { state: 'detached' })
  assert.ok(!calls.some(([m]) => m === 'chat.send' || m === 'sessions.create'))
  // Closing a chat and continuing to press Escape must leave the pilot where they were.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(380)
  assert.ok(await page.locator('.telemetry').isVisible(), 'extra Esc must not reset the flight')
  assert.match(await page.textContent('.near'), /orbit/i)
  await page.keyboard.press('r')
  await page.waitForSelector('.telemetry', { state: 'detached' })
  await page.keyboard.press('c')
  await page.waitForFunction(() => document.querySelector('.telemetry')?.textContent.includes('巡航'))
  await page.mouse.move(308, 240)
  assert.equal(await page.evaluate(() => document.elementFromPoint(308, 240)?.tagName), 'CANVAS')
  await page.mouse.down()
  await page.mouse.move(380, 210)
  await page.mouse.up()
  await page.waitForTimeout(500)
  assert.match(await page.textContent('.telemetry'), /巡航/)
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('.telemetry')?.textContent.includes('巡航'))
  await page.keyboard.press('c')
  await page.waitForFunction(() => document.querySelector('.telemetry')?.textContent.includes('巡航'))
  await page.keyboard.down('w')
  await page.waitForFunction(() => !document.querySelector('.telemetry')?.textContent.includes('巡航'))
  await page.keyboard.up('w')
  await page.keyboard.press('r')
  await page.keyboard.press('v')
  await page.waitForSelector('.race')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  assert.ok(await page.locator('.race').isVisible(), 'Esc must not cancel the race')
  await page.keyboard.down('q')
  await page.waitForFunction(() => {
    const label = document.querySelector('.telemetry')?.textContent || ''
    return Number(label.match(/ALT (\d+)/)?.[1]) <= 31
  })
  await page.keyboard.up('q')
  await page.keyboard.down('w')
  await page.waitForFunction(() => document.querySelector('.race b')?.textContent.startsWith('1 /'))
  await page.keyboard.up('w')
  await page.keyboard.press('v')
  await page.waitForFunction(() => document.querySelector('.race b')?.textContent.includes('0.00 s'))
  await page.keyboard.press('r')
  await page.waitForSelector('.telemetry', { state: 'detached' })
  await page.setViewportSize({ width: 1152, height: 720 })
  for (const light of ['dawn', 'day', 'dusk', 'cycle', 'local', 'night']) {
    await page.click('[title="系统设置"]')
    const choice = page.locator('[aria-label="星港天色"]')
    if (light === 'dawn') assert.equal(await choice.inputValue(), 'local')
    await choice.selectOption(light)
    assert.equal(
      await page.evaluate(() => JSON.parse(localStorage.getItem('oc.deck:preferences')).light),
      light,
    )
    await page.keyboard.press('Escape')
    await choice.waitFor({ state: 'detached' })
    if (process.env.SHOTS && light !== 'local') {
      await page.waitForTimeout(780)
      await page.screenshot({ path: process.env.SHOTS + '/' + light + '.png' })
    }
  }
  await page.keyboard.press('m')
  await page.waitForSelector('.atlas input:focus')
  await page.keyboard.insertText('开发接力')
  await page.waitForSelector('.atlas [data-path="FORGE"].keyActive')
  await page.keyboard.press('Enter')
  const arrived = page.locator('.telemetry').filter({ hasText: 'F 进入开发接力' })
  await arrived.waitFor({ timeout: 65000 })
  await page.locator('.dockSignal').filter({ hasText: '开发接力' }).waitFor()
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/forge.png' })
  await page.keyboard.press('f')
  await page.waitForSelector('.chainRoom')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.chainRoom', { state: 'detached' })
  await arrived.click()
  await page.waitForSelector('.chainRoom')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.chainRoom', { state: 'detached' })
  await page.setViewportSize({ width: 720, height: 540 })
  for (const [label, room] of [
    ['角色档案', 'vault'],
    ['任务追踪', 'missions'],
    ['已发指令', 'orders'],
    ['星港驿站', 'station'],
  ]) {
    await page.keyboard.press('m')
    await page.waitForSelector('.atlas input:focus')
    await page.keyboard.insertText(label)
    await page.locator('.atlas .keyActive').filter({ hasText: label }).waitFor()
    await page.keyboard.press('Enter')
    const signal = page.locator('.dockSignal').filter({ hasText: label })
    await signal.waitFor({ timeout: 65000 })
    if (room === 'vault') await signal.click()
    else await page.keyboard.press('f')
    await page.waitForSelector('dialog.' + room)
    await page.keyboard.press('Escape')
    await page.waitForSelector('dialog.' + room, { state: 'detached' })
    await signal.waitFor()
  }
  // Fly out of the doorway without resetting. The same key must now start a fresh chat.
  await page.keyboard.down('e')
  await page.waitForSelector('.dockSignal', { state: 'detached' })
  await page.keyboard.up('e')
  await page.keyboard.press('f')
  await page.locator('.chat h2').filter({ hasText: '新建会话' }).waitFor()
  assert.equal(await page.inputValue('.chat textarea'), '')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.chat', { state: 'detached' })
  assert.ok(!calls.some(([m]) => m === 'chat.send' || m === 'sessions.create'))
  assert.deepEqual(errors, [])
  console.log(
    'Agent arrival, Esc stability, R reset, no auto-send, race gate crossing, lighting modes and all five district entries plus F after departure passed',
  )
} finally {
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/flight-test.png' })
  await browser.close()
  app.close()
}
