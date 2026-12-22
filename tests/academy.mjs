import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import { Library } from '../server/library.mjs'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const home = await mkdtemp(join(tmpdir(), 'deck-study-')),
  root = join(home, 'Projects', '潮汐观测台')
await mkdir(join(root, 'src'), { recursive: true })
for (const [file, body] of Object.entries({
  'README.md': '# 潮汐观测台',
  'package.json': '{"main":"src/main.ts"}',
  'src/main.ts': "import { tide } from './tide'\nconsole.log(tide())",
  'src/tide.ts': "import { phase } from './moon'\nexport function tide(){return phase()}",
  'src/moon.ts': 'export function phase(){return 0}',
  'src/harbor.ts': "import {tide} from './tide'",
  'tide.test.ts': "import { tide } from './src/tide'\nassert(tide()===0)",
}))
  await writeFile(join(root, file), body)
const { b, calls } = fixture({ library: new Library(home, '') })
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
const page = await browser.newPage({ viewport: { width: 1380, height: 940 } })
page.setDefaultTimeout(11000)
const key = (k) => page.keyboard.press(k)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(app.url)
  await page.waitForSelector('nav')
  await key('m')
  await page.locator('.capital').first().click()
  await page.waitForSelector('.shelf .row.keyActive')
  await key('Enter')
  await page.waitForSelector('.bookPath')
  await key('ArrowRight')
  await key('ArrowRight')
  await key('ArrowRight')
  await page.locator('.fileTile strong').filter({ hasText: 'src/tide.ts' }).waitFor()
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + '/academy.png', animations: 'disabled' })
  await page.locator('.fileTile div button').first().click()
  await page.locator('dialog.preview mark').filter({ hasText: 'function tide' }).waitFor()
  await key('Escape')
  await page.waitForSelector('dialog.preview', { state: 'detached' })
  await key('v')
  await page.waitForSelector('dialog.preview')
  await key('Escape')
  await page.waitForSelector('dialog.preview', { state: 'detached' })
  await page.locator('.scholar summary').click()
  await page.waitForSelector('.scholar input[type=checkbox]:enabled')
  await page.locator('.tutor').click()
  await page.waitForSelector('.chat textarea:focus')
  const draft = await page.inputValue('.chat textarea')
  assert.match(draft, /问津导读.*[\s\S]+src\/tide.ts/)
  assert.ok(!draft.includes('return phase'))
  assert.match(await page.textContent('.chat h2'), /砚舟/)
  await key('Escape')
  await page.locator('.fileTile strong').filter({ hasText: 'src/tide.ts' }).waitFor()
  await key('Escape')
  await page.waitForSelector('.shelf .row')
  await key('Escape')
  await page.waitForSelector('.atlas')
  assert.ok(!calls.some(([m]) => ['sessions.create', 'chat.send'].includes(m)))
  assert.deepEqual(errors, [])
  console.log('Course navigation, preview, scope, draft safety and resume passed')
} finally {
  await browser.close()
  app.close()
  await rm(home, { recursive: true, force: true })
}
