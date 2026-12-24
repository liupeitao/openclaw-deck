import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
const { b, calls } = fixture({ library: { projects: async () => ({ items: [] }), accepts: () => false } })
const rpc = b.client.request
b.client.request = async (method, params) => {
  const result = await rpc(method, params)
  if (method === 'agents.list')
    return {
      ...result,
      agents: [...result.agents, { id: 'yanzhou', name: '砚舟', model: { primary: 'test/Deep' } }],
    }
  return result
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 940 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const key = (k) => page.keyboard.press(k)
async function shot(name) {
  if (process.env.SHOTS)
    await page.screenshot({ animations: 'disabled', path: process.env.SHOTS + '/' + name + '.png' })
}
try {
  await page.addInitScript(() =>
    localStorage.setItem('oc.deck:preferences', JSON.stringify({ quality: 0.75 })),
  )
  await page.goto(app.url)
  await page.waitForSelector('nav')
  await key('m')
  await page.waitForSelector('.atlas input:focus')
  await page.waitForTimeout(1600)
  await shot('world-map')
  assert.equal(await page.locator('.capital').count(), 3)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)
  await shot('mobile-map')
  assert.ok(await page.locator('.scrollMap').isVisible())
  await page.setViewportSize({ width: 900, height: 620 })
  await page.keyboard.type('academy')
  await key('ArrowDown')
  await key('Enter')
  await page.waitForFunction(
    () => document.querySelector('.telemetry')?.textContent.includes('F 进入问津书院'),
    null,
    { timeout: 50000 },
  )
  await page.waitForTimeout(1400)
  await shot('approach')
  await key('f')
  await page.waitForSelector('dialog.shelf')
  await key('Escape')
  await page.waitForSelector('dialog.shelf', { state: 'detached' })
  await key('m')
  await page.waitForSelector('.atlas input:focus')
  await page.keyboard.type('yanzhou')
  await key('Enter')
  await page.waitForSelector('.fieldBalloon.near[data-agent="yanzhou"]')
  await page.waitForFunction(() => document.querySelector('.telemetry')?.textContent.includes('Shift'))
  await key('f')
  await page.locator('.chat h2').filter({ hasText: '砚舟' }).waitFor()
  await page.waitForTimeout(1000)
  await page.getByRole('button', { name: '带我寻找项目入口' }).waitFor()
  await shot('lecturer')
  await key('Escape')
  await page.waitForSelector('.chat', { state: 'detached' })
  for (const [q, label, room] of [
    ['bounty', '云阙关', '.bounties'],
    ['range', '鸣镝泽', '.archery'],
  ]) {
    await key('m')
    await page.waitForSelector('.atlas input:focus')
    await page.keyboard.type(q)
    await key('ArrowDown')
    await key('Enter')
    await page.waitForFunction(
      (name) => document.querySelector('.telemetry')?.textContent.includes('F 进入' + name),
      label,
      { timeout: 65000 },
    )
    await page.waitForTimeout(1000)
    assert.equal(
      await page.locator('.recipient.direct').count(),
      0,
      'An empty greeting must not follow to the next gate',
    )
    await shot('arrival-' + q)
    await key('f')
    await page.waitForSelector('dialog' + room)
    await key('Escape')
    await page.waitForSelector('dialog' + room, { state: 'detached' })
  }
  assert.deepEqual(errors, [])
  assert.equal(calls.filter(([m]) => m === 'chat.send').length, 0)
  console.log('World map, mobile map, keyboard navigation and 3D arrival passed')
} finally {
  await browser.close()
  app.close()
}
