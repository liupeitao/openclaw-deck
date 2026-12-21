import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
const { b } = fixture()
const counts = {}
const handle = b.handle.bind(b)
const delay = Number(process.env.DECK_DELAY_MS || 280)
b.handle = async (a, p) => {
  if (['dossier', 'agentpage', 'skills', 'arsenal'].includes(a)) {
    counts[a] = (counts[a] || 0) + 1
    await new Promise((r) => setTimeout(r, delay))
    if (a === 'dossier') return { files: [{ name: 'SOUL.md', size: 50 }] }
    if (a === 'skills')
      return {
        skills: Array.from({ length: 350 }, (_, i) => ({
          id: String(i),
          source: 'skill',
          name: '翻译 ' + i,
          enabled: true,
          provider: '附加',
          description: '测试'.repeat(160),
        })),
      }
    if (a === 'arsenal')
      return {
        tools: [
          {
            id: 'mcp.demo',
            source: 'mcp',
            enabled: true,
            name: '核对清单',
            description: '测试',
            provider: '本机',
          },
        ],
        signals: ['partial'],
      }
  }
  return handle(a, p)
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({ executablePath: process.env.CHROME })
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
  page.setDefaultTimeout(5000)
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (t, ...a) {
      return t.startsWith('webgl') ? null : orig.call(this, t, ...a)
    }
  })
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  await page.waitForTimeout(1400)
  async function measure(k, selector) {
    const start = Date.now()
    await page.keyboard.press(k)
    await page.waitForFunction((sel) => !!document.querySelector(sel), selector)
    console.log(k, Date.now() - start, 'ms')
  }
  const visit = async () => {
    await measure('i', '.guides button')
    await measure('Alt+2', '[data-record]')
    await measure('Alt+4', '.skillCell')
    await measure('Alt+5', '.skillCell.mcp')
    await page.waitForTimeout(delay + 120)
    await page.keyboard.press('Escape')
    await page.waitForSelector('dialog.vault', { state: 'detached' })
  }
  await visit()
  await visit()
  console.log('requests', counts)
  if (!process.env.BASELINE) {
    assert.equal(counts.dossier, 1)
    assert.equal(counts.arsenal, 1)
    assert.equal(counts.skills, 1)
    assert.equal(counts.agentpage, 1)
  }
} finally {
  await browser.close()
  app.close()
}
