import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'

// Count actual GL submissions by the browser's frame timestamp. Using another
// requestAnimationFrame to reset counters can fold two consecutive frames into one.
const { b } = fixture()
const root = process.env.DECK_BUILD || import.meta.dirname + '/../dist'
const app = await serve({ board: b, port: 0, root })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (e) => {
  if (/WebGL.*(ERROR|INVALID)|shader error/i.test(e.text())) errors.push(e.text())
})
await page.addInitScript(() => {
  window.framesLog = []
  const raf = window.requestAnimationFrame.bind(window)
  let stamp = 0
  window.requestAnimationFrame = (callback) =>
    raf((t) => {
      stamp = t
      callback(t)
    })
  const p = WebGL2RenderingContext.prototype
  for (const k of ['drawElements', 'drawArrays', 'drawArraysInstanced', 'drawElementsInstanced']) {
    const draw = p[k]
    p[k] = function (...args) {
      const samples = window.framesLog
      if (samples.at(-1)?.stamp !== stamp) samples.push({ stamp, calls: 0, triangles: 0 })
      const sample = samples.at(-1)
      sample.calls++
      if (args[0] === this.TRIANGLES)
        sample.triangles +=
          ((k.includes('Elements') ? args[1] : args[2]) * (k.endsWith('Instanced') ? args.at(-1) : 1)) / 3
      return draw.apply(this, args)
    }
  }
})
try {
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  await page.waitForFunction(() => window.framesLog.length > 4)
  if (!process.env.DECK_BUILD) await page.keyboard.press('F8')
  for (const key of ['home', 'b', 'f']) {
    if (key !== 'home') await page.keyboard.press(key)
    await page.waitForTimeout(key === 'home' ? 1300 : 3200)
    await page.evaluate(() => (window.framesLog = []))
    if (key === 'f' && !process.env.DECK_BUILD) {
      await page.waitForSelector('.chat[open] .railTree')
      await page.keyboard.type('draft')
      await page.waitForTimeout(1000)
      assert.equal(await page.evaluate(() => window.framesLog.length), 0)
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/monitor-f.png' })
      console.log('Chat background held while typing, zero new WebGL draws')
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => window.framesLog.length > 1)
      await page.keyboard.press('i')
      await page.waitForSelector('.vault[open]')
      // The portrait freezes the city after 580 ms of animation time. On
      // software renderers each frame advances only 31–66 ms, even if the
      // wall-clock interval was much longer. Sample after that transition.
      await page.evaluate(() => (window.framesLog = []))
      await page.waitForFunction(() => window.framesLog.length >= 21)
      await page.evaluate(() => (window.framesLog = []))
    }
    await page.waitForFunction(() => window.framesLog.length >= 12)
    await page.waitForTimeout(1000)
    const result = await page.evaluate(() => {
      const stats = window.framesLog.slice(1, -1)
      const median = (field) => stats.map((e) => e[field]).sort((a, b) => a - b)[Math.floor(stats.length / 2)]
      return {
        sampled: stats.length,
        calls: median('calls'),
        triangles: median('triangles'),
        monitor: document.querySelector('.perfBar span:nth-child(2) b')?.textContent,
      }
    })
    const mode = key === 'f' && !process.env.DECK_BUILD ? 'profile' : key
    console.log(mode, result)
    if (!process.env.DECK_BUILD) {
      await page.waitForSelector('.perfBar')
      assert.ok(Math.abs(result.calls - Number(result.monitor)) < Math.max(14, result.calls * 0.2))
    }
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/monitor-' + mode + '.png' })
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  app.close()
}
