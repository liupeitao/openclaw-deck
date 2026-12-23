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
for (const dir of ['src', 'ocean', 'station', 'tests']) await mkdir(join(root, dir), { recursive: true })
for (const [file, body] of Object.entries({
  'README.md': '# 潮汐观测台',
  'package.json': '{"main":"src/main.ts"}',
  'src/main.ts': "import { tide } from './tide'\nexport function forecast(){return tide()}\nforecast()",
  'src/tide.ts':
    "import { phase } from './moon'\nexport function tide(){\n  const angle = phase()\n  return smooth(angle) + correction(angle)\n}\nfunction smooth(angle:number){return angle}\nfunction correction(angle:number){return angle*0.02}",
  'src/moon.ts': 'export function phase(){return 0}',
  'src/harbor.ts': "import {tide} from './tide'\nexport function harborLevel(){return tide()}",
  'tests/tide.test.ts': "import { tide } from '../src/tide'\nassert(tide()===0)",
  'tests/wave.test.ts': "import '../ocean/wave'",
  'ocean/wave.ts': "import {phase} from '../src/moon'",
  'station/sensor.ts': "import {tide} from '../src/tide'\nexport function sampleSensor(){return tide()}",
  'station/decoder.ts': 'export const offset=0',
  'station/runtime-recovery.mjs': [
    ...Array.from({ length: 10 }, (_, i) => "import '../ocean/station-" + (i + 1) + ".mjs'"),
    ...Array.from({ length: 12 }, (_, i) => 'export function recoverFrame' + (i + 1) + '(){}'),
  ].join('\n'),
  ...Object.fromEntries(
    Array.from({ length: 10 }, (_, i) => ['ocean/station-' + (i + 1) + '.mjs', 'export const x=0']),
  ),
  ...Object.fromEntries(
    Array.from({ length: 4 }, (_, i) => [
      'station/relay-' + (i + 1) + '.mjs',
      "import './runtime-recovery.mjs'",
    ]),
  ),
}))
  await writeFile(join(root, file), body)
if (process.env.DECK_ACADEMY_LARGE) {
  const nested = join(root, 'station', 'observations')
  await mkdir(nested)
  for (let i = 0; i < 590; i++)
    await writeFile(
      join(nested, 'depth-recovery-' + String(i).padStart(4, '0') + '.mts'),
      'export function sampleDepth' + i + '(){}',
    )
}
const { b, calls } = fixture({ library: new Library(home, '') })
const rpc = b.client.request
b.client.request = async (method, params) => {
  const result = await rpc(method, params)
  if (
    method === 'chat.history' &&
    result.messages.length > 2 &&
    result.messages.at(-1)?.role === 'assistant'
  ) {
    return {
      messages: [
        ...result.messages.slice(0, -1),
        {
          role: 'assistant',
          content:
            '[潮位入口](src/tide.ts#L2) — 读潮位函数。\n\n[计算](src/moon.ts#L1) — 核对返回值。\n\n[无效](../bad.ts#L1)',
        },
      ],
    }
  }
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
  async function shot(name) {
    if (process.env.SHOTS)
      await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png', animations: 'disabled' })
  }
  async function centered(path) {
    await page.locator('.lessonText .activeFile').filter({ hasText: path }).waitFor()
  }
  await page.waitForSelector('.graphWorld')
  await page.waitForSelector('.graphStatus[data-state=ready]', { timeout: 50000 })
  await page.waitForTimeout(320)
  await shot('panorama')
  await key('Alt+q')
  await page.waitForSelector('.labSteps')
  await page.locator('.lab .sheetRow').first().click()
  if (!(await page.locator('.lab [data-result=yes]').count()))
    await page.locator('.lab .sheetRow').nth(1).click()
  if (!(await page.locator('.lab [data-result=yes]').count()))
    await page.locator('.lab .sheetRow').last().click()
  await page.waitForSelector('.lab [data-result=yes]')
  await shot('practice')
  await key('Escape')
  await page.locator('.labKey').click()
  await page.waitForSelector('.labSteps button[data-ok=true]')
  await page.getByText('运行证据', { exact: true }).click()
  await page
    .locator('.lab input[type=file]')
    .setInputFiles({
      name: 'coverage.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          result: [{ url: 'file://' + root + '/src/tide.ts', functions: [{ ranges: [{ count: 1 }] }] }],
        }),
      ),
    })
  await page.locator('.lab .sheetRow').filter({ hasText: 'src/tide.ts' }).waitFor()
  await key('Escape')
  await page.locator('.graphStatus').click()
  assert.match(await page.innerText('.graphSummary'), /静态调用/)
  await page.locator('.hubRow').filter({ hasText: 'src/tide.ts' }).first().click()
  await page.waitForSelector('.callSelect')
  await key('Escape')
  await page.waitForSelector('.mapFork')
  await page.keyboard.type('harborLevel')
  await key('Enter')
  await page.locator('.rootSeal strong').filter({ hasText: 'harborLevel' }).waitFor()
  await key('Escape')
  await page.waitForSelector('.mapFork')
  if (process.env.DECK_ACADEMY_LARGE) {
    assert.match(await page.innerText('.mindRepo'), /616 个文件/)
    await page.keyboard.type('depth-recovery')
    await page.waitForFunction(() => document.querySelectorAll('.mindMatches [role=option]').length === 590)
    await key('ArrowDown')
    await key('Enter')
    await centered('depth-recovery-0001.mts')
    await key('Escape')
    await page.waitForSelector('.mapFork')
  }
  await page.getByRole('button', { name: '放大', exact: true }).click()
  assert.match(await page.textContent('.graphZoom'), /120%/)
  const plane = await page.locator('.graphPlane').boundingBox()
  await page.mouse.move(plane.x + 4, plane.y + 16)
  await page.mouse.down()
  await page.mouse.move(plane.x + 54, plane.y + 36, { steps: 4 })
  await page.mouse.up()
  assert.match(await page.locator('.graphWorld').getAttribute('style'), /50px, 20px/)
  await key('0')
  await page.locator('.mapFork[title="展开 src"]').click()
  await page.locator('[data-file="src/moon.ts"]').waitFor()
  await key('Escape')
  await page.waitForSelector('.mapFork')
  await page.mouse.move(4, 4)
  await key('ArrowRight')
  await key('ArrowRight')
  await key('ArrowRight')
  await centered('src/tide.ts')
  await shot('academy')
  await page.locator('.east.linked .twig').first().hover()
  await page.waitForSelector('.east.linked .sourceHint:visible')
  assert.match(await page.locator('.east.linked .sourceHint').first().innerText(), /phase/)
  await page.mouse.move(4, 4)
  await page.locator('.routeBtn').click()
  assert.match(await page.innerText('.hop'), /src\/main.ts/)
  await key('Escape')
  await page.locator('.mapTip.east .edgeLine').first().click()
  await page.locator('dialog.preview mark').filter({ hasText: 'import { phase }' }).waitFor()
  await key('Escape')
  await page.waitForSelector('dialog.preview', { state: 'detached' })
  await key('Alt+3')
  await page.locator('.mapTip .twig').filter({ hasText: 'tide' }).first().click()
  await page.locator('dialog.preview mark').filter({ hasText: 'function tide' }).waitFor()
  await key('Escape')
  await page.locator('.callJump[aria-label="追踪调用 tide"]').click()
  assert.match(await page.innerText('.rootSeal'), /tide/)
  assert.equal(await page.locator('.east.linked').count(), 3)
  assert.equal(await page.locator('.west.linked').count(), 4)
  const frame = page.locator('dialog.mind')
  const normal = await frame.boundingBox()
  await page.getByRole('button', { name: '放大窗口' }).click()
  await page.waitForSelector('dialog.wideMap')
  assert.ok((await frame.boundingBox()).width > normal.width)
  await page.mouse.move(4, 4)
  await shot('calls')
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.waitForTimeout(300)
  await shot('wide')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(250)
  await shot('phone-calls')
  assert.equal(
    await page.locator('.mind>.inner').evaluate((el) => el.scrollWidth > el.clientWidth + 1),
    false,
  )
  await page.setViewportSize({ width: 1380, height: 940 })
  await page.locator('.east .twig[data-file="src/moon.ts"]').click()
  await centered('src/moon.ts')
  await page.locator('.west .edgeLine').first().click()
  await page.locator('.preview mark').filter({ hasText: 'const angle = phase()' }).waitFor()
  await key('Escape')
  await page.waitForSelector('dialog.preview', { state: 'detached' })
  assert.equal(await page.locator('.wideMap').count(), 1)
  await key('Escape')
  await page.waitForSelector('.wideMap', { state: 'detached' })
  await centered('src/moon.ts')
  await key('Escape')
  await centered('src/tide.ts')
  await page.selectOption('.callSelect', { label: 'smooth · L6' })
  assert.match(await page.innerText('.rootSeal'), /smooth/)
  await key('v')
  await page.locator('.preview mark').filter({ hasText: 'function smooth' }).waitFor()
  await key('Escape')
  await key('Alt+Enter')
  await page.waitForSelector('.wideMap')
  await key('Alt+Enter')
  await page.waitForSelector('.wideMap', { state: 'detached' })
  await key('Alt+2')
  await key('Alt+4')
  await page.locator('.callSelect').waitFor()
  await key('Alt+2')
  await page.locator('[data-file="src/moon.ts"]').click()
  await centered('src/moon.ts')
  await key('Escape')
  await centered('src/tide.ts')
  await key('v')
  await page.waitForSelector('dialog.preview')
  await key('Escape')
  await page.waitForSelector('dialog.preview', { state: 'detached' })
  await page.keyboard.type('runtime-recovery')
  assert.equal(await page.inputValue('.mindSearch input'), 'runtime-recovery')
  await key('Enter')
  await centered('runtime-recovery.mjs')
  await shot('dense')
  assert.equal(await page.locator('.east.linked').count(), 10)
  await page.setViewportSize({ width: 1100, height: 670 })
  await page.locator('button[aria-label="下一组分支"]').click()
  await page.locator('[data-file="ocean/station-10.mjs"]').waitFor()
  await page.locator('[title="居中 · 0"]').click()
  await page.setViewportSize({ width: 1380, height: 940 })
  await key('Alt+3')
  await shot('symbols')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(260)
  await shot('phone-symbols')
  await key('Alt+1')
  await shot('phone-tree')
  assert.equal(
    await page.locator('dialog.mind>.inner').evaluate((el) => el.scrollWidth > el.clientWidth + 1),
    false,
  )
  await page.setViewportSize({ width: 1280, height: 800 })
  await key('ArrowLeft')
  await key('ArrowRight')
  await centered('src/tide.ts')
  await key('Alt+4')
  await page.locator('.callSelect').waitFor()
  await page.locator('.passageBtn').click()
  await page.waitForSelector('.scholar input[type=checkbox]:enabled')
  await page.locator('.sheetOk').click()
  await page.locator('.tutor').click()
  await page.waitForSelector('.chat textarea:focus')
  const draft = await page.inputValue('.chat textarea')
  assert.match(draft, /问津导读.*[\s\S]+src\/tide.ts/)
  assert.match(draft, /入口到这里.*src\/main.ts/)
  assert.match(draft, /CodeGraph.*forecast.*phase/)
  assert.ok(!draft.includes('const angle = phase()'))
  assert.match(await page.textContent('.chat h2'), /砚舟/)
  await key('Escape')
  await centered('src/tide.ts')
  assert.ok(!calls.some(([m]) => ['sessions.create', 'chat.send'].includes(m)))
  await key('Escape')
  await key('Escape')
  await page.waitForSelector('.shelf .row')
  await key('Enter')
  await centered('src/tide.ts')
  await key('Alt+4')
  await page.waitForSelector('.callSelect')
  await key('t')
  await page.waitForSelector('.chat textarea:focus')
  await key('Enter')
  await page.locator('.bringMap').first().click()
  await page.waitForSelector('.pinnedLine')
  assert.match(await page.innerText('.lessonText'), /1 \/ 2/)
  await shot('notes')
  await page.getByRole('button', { name: '下一处标注' }).click()
  await page.locator('.lessonText').filter({ hasText: '核对返回值' }).waitFor()
  await key('v')
  await page.locator('.preview mark').filter({ hasText: 'function phase' }).waitFor()
  await key('Escape')
  await page.waitForSelector('dialog.preview', { state: 'detached' })
  await key('Escape')
  await centered('src/moon.ts')
  await key('Escape')
  await centered('src/tide.ts')
  await key('Escape')
  await page.waitForSelector('.callSelect')
  await key('Escape')
  await page.waitForSelector('.callSelect', { state: 'detached' })
  await centered('src/tide.ts')
  await key('Escape')
  await page.waitForSelector('.shelf .row')
  await key('Escape')
  await page.waitForSelector('.atlas')
  assert.equal(calls.filter(([m]) => m === 'chat.send').length, 1)
  assert.deepEqual(errors, [])
  console.log('Mind map, references, symbols, paging, mobile, draft safety and resume passed')
} catch (e) {
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/failed.png' })
  console.log(errors)
  throw e
} finally {
  await browser.close()
  app.close()
  await rm(home, { recursive: true, force: true })
}
