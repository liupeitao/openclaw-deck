import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import { resolve } from 'node:path'
// Pass unpacked Deck dist directories to compare releases with one mock server implementation.
const builds = process.argv.length > 2 ? process.argv.slice(2) : ['dist']
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-webgl'] })
try {
  for (const root of builds) {
    const { b } = fixture()
    const app = await serve({ board: b, port: 0, root: resolve(root) })
    const page = await browser.newPage({ viewport: { width: 1440, height: 840 } })
    page.setDefaultTimeout(5000)
    try {
      await page.addInitScript(() => {
        const f = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'format')
        window.fm = 0
        Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', {
          ...f,
          get() {
            window.fm++
            return f.get.call(this)
          },
        })
      })
      await page.goto(app.url)
      await page.waitForSelector('.port .agent')
      await page.waitForTimeout(500)
      const data = await page.evaluate(async () => {
        // Force layout at the end of each sample. Excludes GPU presentation and the real gateway.
        const press = (key) => {
          const target = document.activeElement || document
          target.dispatchEvent(
            new KeyboardEvent('keydown', {
              key,
              bubbles: true,
              cancelable: true,
              code: key === '3' ? 'Digit3' : key,
            }),
          )
        }
        const wait = () => new Promise((r) => requestAnimationFrame(r))
        const times = [],
          updates = []
        let formats, nodes
        for (let i = 0; i < 8; i++) {
          const start = performance.now()
          press('3')
          await new Promise((r) => setTimeout(r, 0))
          const log = document.querySelector('dialog[open]')
          if (!log) throw Error('missing dialog')
          nodes = log.querySelectorAll('*').length
          log.getBoundingClientRect()
          times.push(performance.now() - start)
          await wait()
          const input = log.querySelector('input')
          input.focus()
          window.fm = 0
          for (let j = 0; j < 10; j++) {
            const t = performance.now()
            press('ArrowDown')
            await Promise.resolve()
            log.getBoundingClientRect()
            updates.push(performance.now() - t)
            await wait()
          }
          formats = window.fm
          const options = [...log.querySelectorAll('.timeRow, .row.session')]
          const selected = options.findIndex((row) => row.matches('.keyActive, [aria-selected=true]'))
          if (options.length !== 100 || selected < 9 || selected > 10)
            throw Error('Navigation did not move through 100 sessions: ' + selected + '/' + options.length)
          log.dispatchEvent(new Event('cancel', { cancelable: true }))
          await wait()
          await wait()
        }
        const median = (a) => {
          a.sort((x, y) => x - y)
          return Number(((a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2).toFixed(2))
        }
        return { nodes, formats, openMs: median(times.slice(1)), moveMs: median(updates.slice(10)) }
      })
      console.log(await page.title(), data)
    } finally {
      await page.close()
      app.close()
    }
  }
} finally {
  await browser.close()
}
