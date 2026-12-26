import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import { Library } from '../server/library.mjs'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const home = await mkdtemp(join(tmpdir(), 'deck-plaza-'))
const lib = new Library(home, '')
const project = join(home, 'Projects', '潮汐观测站')
for (const [n, name] of [
  '星舰控制台',
  '远洋数据仓库',
  '星图工作室',
  '北极光',
  '机器人实验室',
  '潮汐观测站',
].entries()) {
  const p = join(home, 'Projects', name)
  await mkdir(join(p, 'docs'), { recursive: true })
  await writeFile(
    join(p, ['project.godot', 'Cargo.toml', 'pyproject.toml', 'go.mod', 'package.json', 'package.json'][n]),
    '{}',
  )
}
await writeFile(join(project, 'docs/运行 报告.md'), '# 工作区内预览\n\n潮位传感器运行正常。')
await mkdir(join(project, 'docs/annual/charts'), { recursive: true })
await writeFile(join(project, '数据表.csv'), 'x,y\n0,1\n2,3')
await writeFile(join(project, 'README.md'), '# 潮汐观测站\n\n[打开运行报告](docs/运行 报告.md)')
const { b, calls } = fixture({ library: lib })
const rpc = b.client.request
b.client.request = async (method, p) => {
  if (method === 'node.list')
    return {
      nodes: [{ displayName: '观测站', connected: true, caps: ['display', 'camera'], platform: 'Linux' }],
    }
  if (method === 'chat.history') {
    const messages = [
      { role: 'user', content: '汇总本周观测，标注需要我复核的部分。', timestamp: Date.now() - 19000 },
    ]
    for (let i = 0; i < 16; i++) {
      messages.push(
        {
          role: 'assistant',
          content: [
            {
              type: 'toolCall',
              id: String(i),
              name: ['read', 'exec', 'write'][i % 3],
              arguments: { path: '数据表.csv' },
            },
          ],
        },
        { role: 'toolResult', toolCallId: String(i), content: '观测记录 ' + i },
      )
    }
    messages.push({
      role: 'assistant',
      content:
        '### 本周潮位观测\n\n全部 7 个站点已回传数据，**东港站**的潮峰比预计提前 18 分钟。建议先复核它的时钟同步记录。\n\n- [运行报告](file://' +
        encodeURI(project) +
        '/docs/运行%20报告.md)　[数据表](~/Projects/潮汐观测站/数据表.csv#L2)\n- 项目说明：README.md',
      timestamp: Date.now(),
    })
    return { messages }
  }
  return rpc(method, p)
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
page.setDefaultTimeout(38000)
const errors = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.on('console', (m) => {
  if (/shader error|VALIDATE_STATUS|GL_INVALID|THREE.WebGL/i.test(m.text()))
    errors.push(m.text().slice(0, 200))
})
const shot = async (n) => {
  if (process.env.SHOTS)
    await page.screenshot({ animations: 'disabled', path: process.env.SHOTS + '/third-' + n + '.png' })
}
const key = (k) => page.keyboard.press(k)
const wait = (ms) => page.waitForTimeout(ms)
const pick = async (n) => {
  await page.waitForSelector('.facility input')
  await page.fill('.facility .search input', n)
  await page.locator('.libraryList button.row.keyActive').first().waitFor()
  await key('Enter')
}
try {
  if (!process.env.HIGH)
    await page.addInitScript(() =>
      localStorage.setItem('oc.deck:preferences', JSON.stringify({ quality: 0.75 })),
    )
  await page.goto(app.url)
  await page.waitForSelector('.agent')
  await wait(1500)
  await shot('home')
  await key('b')
  await page.waitForSelector('main.walking')
  await wait(1200)
  await shot('bridge')
  await page.keyboard.down('Shift')
  await page.keyboard.down('w')
  await page.waitForFunction(() => document.querySelector('.telemetry')?.textContent.includes('项目街区'))
  await page.keyboard.up('w')
  await page.keyboard.up('Shift')
  await wait(500)
  await shot('plaza')
  await key('p')
  await page.waitForSelector('.libraryList .row')
  await wait(1300)
  await shot('lobby')
  const active = () => page.locator('.libraryList button.row.keyActive').first().textContent()
  const was = await active()
  await page.mouse.click(545, 456)
  await wait(380)
  assert.notEqual(await active(), was, '3D screen selects an adjacent floor')
  await page.mouse.click(136, 457)
  await wait(380)
  assert.equal(await active(), was)
  await page.mouse.click(353, 470)
  await page.locator('.level').waitFor()
  await key('Alt+ArrowUp')
  await page.locator('.libraryList .floorNumber').first().waitFor()
  await page.getByText('潮汐观测站', { exact: true }).waitFor()
  await pick('潮汐观测站')
  await page.getByText('README.md', { exact: true }).waitFor()
  await wait(1500)
  await shot('floor')
  const inDirectory = async (name) =>
    page.waitForFunction((n) => document.querySelector('.crumbs strong')?.textContent === n, name)
  await pick('docs')
  await inDirectory('docs')
  await page.waitForSelector('.libraryList .row')
  await key('Backspace')
  await inDirectory('潮汐观测站')
  await page.waitForSelector('.libraryList .keyActive')
  assert.match(await active(), /docs/)
  assert.equal(await page.inputValue('.facility input'), 'docs')
  await page.fill('.facility input', 'charts')
  assert.equal(await page.inputValue('.facility input'), 'charts')
  await key('Control+Enter')
  await page.locator('.libraryList .keyActive').filter({ hasText: 'charts' }).waitFor()
  await key('Enter')
  await inDirectory('charts')
  await page.fill('.facility input', 'unused')
  await key('Alt+ArrowUp')
  await inDirectory('annual')
  await page.waitForSelector('.libraryList .keyActive')
  const topSpace = () =>
    page.locator('dialog.facility').evaluate((d) => {
      const list = d.querySelector('.libraryList')
      const row = d.querySelector('.currentDir')
      const trail = d.querySelector('.dirTrail')
      return {
        height: list.getBoundingClientRect().top - d.getBoundingClientRect().top,
        overflows: d.firstElementChild.scrollWidth > d.firstElementChild.clientWidth,
        visible: row.getBoundingClientRect().right <= trail.getBoundingClientRect().right + 1,
      }
    })
  for (const [width, height] of [
    [390, 844],
    [1366, 840],
  ]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    const bar = await topSpace()
    console.log(width, 'px directory header', bar)
    assert.ok(bar.height <= 132 && !bar.overflows && bar.visible)
    await shot(width === 390 ? 'smallParent' : 'parent')
  }
  await key('Alt+d')
  await page.waitForSelector('.dirPath:focus')
  assert.equal(await page.inputValue('.dirPath'), join(project, 'docs/annual'))
  assert.ok(
    await page.locator('.dirPath').evaluate((el) => el.selectionEnd - el.selectionStart === el.value.length),
  )
  await key('Escape')
  await page.waitForSelector('.facility .search input:focus')
  await inDirectory('annual')
  await page.locator('.dirTrail button').filter({ hasText: 'docs' }).click()
  await inDirectory('docs')
  await page.waitForSelector('.libraryList .keyActive')
  await page.locator('.folderUp').click()
  await inDirectory('潮汐观测站')
  await page.waitForSelector('.libraryList .keyActive')
  await page.fill('.facility input', 'charts')
  assert.equal(await page.inputValue('.facility input'), 'charts')
  await key('Control+Enter')
  await page.locator('.libraryList .keyActive').filter({ hasText: 'charts' }).waitFor()
  await key('Enter')
  await inDirectory('charts')
  await key('Alt+ArrowLeft')
  await inDirectory('潮汐观测站')
  await page.waitForSelector('.libraryList .keyActive')
  assert.equal(await page.inputValue('.facility input'), 'charts')
  await key('Escape')
  await page.waitForSelector('.facility input:focus')
  assert.equal(await page.inputValue('.facility input'), '')
  await key('Alt+Home')
  await page.locator('.libraryList .floorNumber').first().waitFor()
  assert.match(await active(), /潮汐观测站/)
  await key('Enter')
  await inDirectory('潮汐观测站')
  console.log(
    'Backspace, real parent, clickable up, deep search history, Escape, root and selection restoration passed',
  )
  await page.fill('.facility input', '运行')
  assert.equal(await page.inputValue('.facility input'), '运行')
  await key('Control+Enter')
  await page.getByText('运行 报告.md', { exact: true }).click()
  await page.getByRole('heading', { name: '工作区内预览' }).waitFor()
  await key('Escape')
  await page.waitForSelector('dialog.preview', { state: 'detached' })
  await page.getByText('与智能体讨论').click()
  await page.waitForSelector('.chat textarea:focus')
  assert.ok((await page.inputValue('.chat textarea')).includes(project))
  assert.equal(calls.filter(([m]) => m === 'chat.send').length, 0)
  await page.fill('.chat textarea', '汇总本周观测，标注需要我复核的部分。')
  await key('Enter')
  await page.getByText('本周潮位观测').waitFor()
  await wait(1500)
  await shot('dialogue')
  await page.locator('.workGroup > summary').click()
  await page.waitForSelector('.workGroup .trace')
  assert.equal(await page.locator('.trace').count(), 1)
  assert.equal(await page.locator('.trace option').count(), 17)
  await page.locator('.trace>summary').click()
  await page.locator('.trace select').selectOption('3')
  await page.getByText('观测记录 3', { exact: true }).waitFor()
  await page.locator('.trace>summary').click()
  for (const [text, selector] of [
    ['运行报告', '工作区内预览'],
    ['数据表', '0,1'],
    ['README.md', '打开运行报告'],
  ]) {
    await page.getByText(text, { exact: true }).first().click()
    if (text === '数据表') await page.locator('.fileview mark').getByText(selector).waitFor()
    else await page.locator('.fileview').getByText(selector).waitFor()
    if (text === 'README.md') {
      await page.locator('.fileview button.fileLink').click()
      await page.getByRole('heading', { name: '工作区内预览' }).waitFor()
    }
    await key('Escape')
    await page.waitForSelector('dialog.preview', { state: 'detached' })
  }
  console.log('Walking, building, floor, deep search, draft, grouped tools and file links passed')
  await page.setViewportSize({ width: 1262, height: 1320 })
  await wait(700)
  await shot('tall')
  await page.setViewportSize({ width: 390, height: 844 })
  await wait(700)
  await shot('mobile')
  await key('Escape')
  await page.waitForSelector('.facility')
  await wait(800)
  await shot('mobileFloor')
  await page.setViewportSize({ width: 1366, height: 840 })
  await key('Alt+2')
  await page.getByText('Projects', { exact: true }).waitFor()
  await page.locator('.portals button').nth(2).click()
  await page.waitForSelector('.machineTitle')
  await wait(800)
  await shot('nodes')
  await key('Escape')
  await page.waitForSelector('.atGate')
  await key('f')
  await page.waitForSelector('.machineTitle')
  await key('Escape')
  await page.waitForSelector('.atGate')
  await key('2')
  await page.waitForSelector('.optic.sessions input:focus')
  await page.locator('.opticEntry[aria-selected=true]').click()
  await page.waitForSelector('.chat textarea')
  await page.getByText('本周潮位观测').waitFor()
  await key('Alt+w')
  await page.waitForSelector('.companion')
  await page.keyboard.down('s')
  await wait(710)
  await page.keyboard.up('s')
  await shot('companion')
  await key('t')
  await page.getByText('本周潮位观测').waitFor()
  assert.equal(calls.filter(([m]) => m === 'chat.send').length, 1)
  console.log('Projected companion and return to session passed')
  assert.deepEqual(errors, [])
  console.log('Archive, node access, mobile layouts and F re-entry passed')
} finally {
  await shot('last')
  await browser.close()
  app.close()
}
