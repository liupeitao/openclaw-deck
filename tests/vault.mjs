import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { Library } from '../server/library.mjs'
import { fixture } from './fixture.mjs'
import { mkdtemp, mkdir, writeFile, copyFile, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const home = await mkdtemp(join(tmpdir(), 'deck-vault-'))
const dir = join(home, 'mytasks', 'tide-1220')
await mkdir(join(dir, 'records', 'images'), { recursive: true })
const report =
  '# 星港潮汐 · 观测报告\n\n> 观测窗口 12 月 14 日至 20 日。七座站点已回传数据，六座站点通过自动校验。\n\n## 数据概览\n\n东侧监测站比预测时间提前 18 分钟到达峰值。请对照相邻观测点的时间记录，核实仪器校准状态。\n\n| 站点 | 峰值 | 时间偏差 | 状态 |\n|:---|---:|---:|:---|\n| 东港 | 3.12 m | +18 min | 待复核 |\n| 北岬 | 2.76 m | +1 min | 正常 |\n| 西屿 | 2.52 m | 0 min | 正常 |\n\n## 复核清单\n\n- [x] 核对采样仪与授时台记录。\n- [x] 汇总相邻站点潮峰。\n- [ ] 校准后重新计算本周数据。\n\n## 观测图像\n\n[查看全景](records/images/bg.webp)\n\n## 附录\n\n所有时间均采用本地时区。'
await writeFile(join(dir, 'REPORT.md'), report)
await copyFile(import.meta.dirname + '/../public/horizon.webp', join(dir, 'records/images/bg.webp'))
const gitInstall = join(home, '.openclaw/git-install')
const active = join(gitInstall, 'releases', 'current-test', 'openclaw')
const scriptPath = join(gitInstall, 'openclaw/dist/measure-tides-H7jq.mjs')
await mkdir(join(active, 'dist'), { recursive: true })
await symlink(active, join(gitInstall, 'openclaw'))
const sampleCode = [
  '// 星港潮汐观测 · 东区站点',
  'const tolerance = 0.15',
  '',
  'export function compare(readings) {',
  '  const peak = Math.max(...readings)',
  '  const low = Math.min(...readings)',
  '  const delta = peak - low',
  '  return { peak, low, delta, review: delta > tolerance }',
  '}',
  '',
  'globalThis.deckSampleWasExecuted = true',
].join('\n')
await writeFile(scriptPath, sampleCode)
const { b, calls, sessions } = fixture({ library: new Library(home, '') })
const rpc = b.client.request
sessions.forEach((s, i) => {
  s.isMain = i === 5
  s.displayName = [
    '星港传感器 · 数据校验',
    '归档今日观测报告',
    '设计周报模板',
    '重新生成趋势图',
    '汇总航道观测',
    '星港主会话',
    '核对授时误差',
  ][i % 7]
})
const names = [
  'AGENTS.md',
  'SOUL.md',
  'USER.md',
  'MEMORY.md',
  'IDENTITY.md',
  'TOOLS.md',
  'HEARTBEAT.md',
  'BOOTSTRAP.md',
]
b.client.request = async (m, p) => {
  if (m === 'agents.list') {
    const d = await rpc(m, p)
    d.agents[0].identity = { theme: '负责星港的观测计划、数据核验和多站点协作。' }
    d.agents[0].thinkingDefault = 'medium'
    return d
  }
  if (m === 'agents.files.list')
    return { agentId: p.agentId, files: names.map((name, i) => ({ name, size: 4100 + i * 1180 })) }
  if (m === 'agents.files.get')
    return {
      agentId: p.agentId,
      file: {
        name: p.name,
        content: '# 测试引导文件\n\n仅用于回归测试。' + (p.name === 'AGENTS.md' ? ' 参考 SOUL.md' : ''),
      },
    }
  if (m === 'skills.files.get') {
    const n = Number(p.path.split('/')[2])
    if (n === 1)
      return {
        path: p.path,
        name: '卫星图像',
        content:
          '# 多时相影像对照\n\n选择同一区域的两次过境影像，按拍摄时间对齐海岸线。\n\n## 观测要点\n\n- 标记云层覆盖的区域。\n- 比较岸线和潮位变化。\n- 保存有明显差异的图像。',
      }
    return {
      path: p.path,
      name: n === 0 ? '潮汐观测' : '卫星图像',
      content:
        '---\nname: ocean\n---\n# 站点观测手册\n\n按时间和站点核对潮汐读数。\n\n## 使用方式\n\n1. 选择沿岸观测站。\n2. 比较最近两个观测周期的水位差。\n\n## 输出\n\n列出站点、峰值和需要复核的时间段。',
    }
  }
  if (m === 'skills.status')
    return {
      agentId: p.agentId,
      skills: [
        '潮汐观测',
        '卫星图像',
        '浏览器控制',
        '报告排版',
        '日志分析',
        '数据建模',
        '任务规划',
        '语音转写',
        '图像生成',
        '代码审阅',
        '自动测试',
        '版本管理',
        '本地搜索',
        '文档对比',
        '飞行遥测',
        '通知与提醒',
        '事件查询',
        '多语言翻译',
        '设备监控',
        '日程整理',
        '会议笔记',
        '资源预算',
        '云层监测',
        '文件整理',
        '轨道计算',
      ].map((name, i) => ({
        name,
        skillKey: 'station-' + i,
        filePath: '/manuals/' + i + '/SKILL.md',
        description: '整理观测窗口内的数据，比较相邻站点的偏差并生成核对清单。',
        eligible: i % 8 !== 7,
        source: '星港工作区',
      })),
    }
  if (m === 'tools.effective')
    return {
      agentId: 'nova',
      groups: [
        { id: 'core', tools: [{ id: 'sessions_send', label: '会话转达' }] },
        {
          id: 'mcp',
          tools: [
            {
              id: 'observatory.list',
              label: '站点列表',
              description: '列出已连接的观测站。',
              pluginId: 'observatory',
            },
          ],
        },
      ],
    }
  if (m === 'sessions.list' && p.agentId) {
    const rows = sessions.filter(
      (s) =>
        s.agentId === p.agentId &&
        (!p.activeOnly || s.status === 'running') &&
        (!p.search || s.displayName.includes(p.search)),
    )
    return { sessions: rows.slice(p.offset, p.offset + 100), totalCount: rows.length }
  }
  if (m === 'chat.history')
    return {
      messages: [
        {
          role: 'assistant',
          content:
            '本周 7 个站点已回传数据，复核结果附在 `bg.webp` 中。\n\n报告见 `mytasks/tide-1220/REPORT.md` § 2。\n\n[查看测量脚本](file://' +
            scriptPath +
            ':7:3)',
          timestamp: Date.now(),
        },
      ],
    }
  return rpc(m, p)
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1500, height: 960 } })
page.setDefaultTimeout(22000)
const errors = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
const press = (k) => page.keyboard.press(k)
const wait = (t) => page.waitForTimeout(t)
const shot = async (n) => {
  if (process.env.SHOTS)
    await page.screenshot({ animations: 'disabled', path: process.env.SHOTS + '/v4-' + n + '.png' })
}
const tab = (n) => page.locator('.vaultTabs button').nth(n).click()
const esc = async () => {
  await press('Escape')
  await wait(200)
}
try {
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  await wait(1600)
  await press('i')
  await page.waitForSelector('.guides button')
  await wait(2650)
  await shot('bio')
  await press('Alt+m')
  await page.waitForSelector('.memoryMap .refArc')
  await shot('star')
  const positions = await page.locator('.guidePoint').evaluateAll((nodes) =>
    nodes.map((el) => {
      const r = el.getBoundingClientRect()
      return [
        Math.round(r.x),
        Math.round(r.y),
        el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)),
      ]
    }),
  )
  assert.equal(new Set(positions.map((p) => p.slice(0, 2).join(','))).size, 8)
  assert.ok(positions.every((p) => p[2]))
  await page.locator('.memoryMap input').fill('仅用于回归测试')
  await press('ArrowDown')
  await press('Enter')
  await page.getByRole('heading', { name: '测试引导文件' }).waitFor()
  await esc()
  await page.waitForSelector('.memoryMap')
  await esc()
  await page.locator('.guides button').first().click()
  await page.getByRole('heading', { name: '测试引导文件' }).waitFor()
  await esc()
  await tab(3)
  await page.locator('.skillCell').first().waitFor()
  await wait(500)
  await shot('skills')
  await page.getByRole('button', { name: '卫星图像', exact: true }).hover()
  await page
    .locator('.skillPopover')
    .filter({ hasText: /选择同一区域/ })
    .waitFor()
  assert.equal(await page.locator('.itemTip').count(), 0)
  await shot('popover')
  await page.getByRole('button', { name: '卫星图像', exact: true }).click()
  await page.locator('dialog.preview h1').waitFor()
  await esc()
  await page.locator('.skillCell:focus').waitFor()
  await page.fill('.vaultSearch input', '潮汐')
  assert.equal(await page.locator('.skillCell').count(), 1)
  await press('ArrowDown')
  await page.locator('.skillExcerpt').waitFor()
  await page.waitForSelector('.vaultSearch input:focus')
  assert.equal(await page.locator('.skillCell.keyActive').count(), 1)
  await shot('hover')
  await press('Enter')
  await page.locator('dialog.preview h1').waitFor()
  await page.keyboard.type('doNotSearch')
  assert.equal(await page.inputValue('.vaultSearch input'), '潮汐')
  await wait(350)
  await shot('manual')
  await page.getByText('查看源码').click()
  assert.match(await page.locator('.fileview pre').innerText(), /name: ocean/)
  await esc()
  assert.equal(await page.inputValue('.vaultSearch input'), '潮汐')
  await tab(4)
  await page.locator('.skillCell.mcp').first().hover()
  await page.locator('.mcpPeek').filter({ hasText: '列出已连接的观测站' }).waitFor()
  await shot('mcp')
  await page.locator('.skillCell.mcp').first().click()
  await page.locator('.toolProfile code').filter({ hasText: 'observatory.list' }).waitFor()
  await esc()
  await page.locator('.skillCell.mcp:focus').waitFor()
  assert.equal(await page.locator('.itemTip').count(), 0)
  await page.keyboard.type('obser')
  await page.waitForSelector('.vaultSearch input:focus')
  assert.equal(await page.inputValue('.vaultSearch input'), 'obser')
  await press('ArrowDown')
  await page.keyboard.type('vatory')
  assert.equal(await page.inputValue('.vaultSearch input'), 'observatory')
  await press('Alt+3')
  await page.waitForSelector('.entryRow .working')
  await tab(1)
  await page.waitForSelector('.vaultSearch input:focus')
  await page.waitForSelector('.entryRow')
  await shot('sessions')
  await page.fill('.vaultSearch input', '星港主会话')
  await wait(600)
  assert.ok((await page.locator('.entryRow').count()) > 0)
  await press('Enter')
  await page.waitForSelector('.chat .fileLink')
  await page.getByText('mytasks/tide-1220/REPORT.md', { exact: true }).click()
  await page.locator('.fileview h1').waitFor()
  await wait(450)
  await shot('document')
  await page.locator('.outline button').last().click()
  await page.getByText('查看源码').click()
  await page.locator('.fileview pre').waitFor()
  await page.getByText('阅读视图').click()
  await page.getByText('查看全景').click()
  await page.waitForFunction(() => document.querySelector('.fileview img')?.naturalWidth > 0)
  await press('Alt+ArrowLeft')
  await page.locator('.fileview h1').waitFor()
  await esc()
  await page.getByText('查看测量脚本', { exact: true }).click()
  const script = page.locator('.preview .scriptSource')
  await script.waitFor()
  assert.equal(await script.textContent(), sampleCode)
  assert.equal(await script.locator('mark').textContent(), sampleCode.split('\n')[6])
  assert.equal(await page.evaluate(() => globalThis.deckSampleWasExecuted), undefined)
  await wait(340)
  await shot('script')
  await esc()
  await page.getByText('bg.webp', { exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.fileview img')?.naturalWidth > 0)
  await page.locator('button[title="放大"]').click()
  await page.getByText('110%').waitFor()
  await shot('image')
  await esc()
  await esc()
  await page.waitForSelector('.vaultTabs')
  await page.waitForSelector('[data-record]:focus')
  assert.equal(await page.inputValue('.vaultSearch input'), '星港主会话')
  await tab(5)
  await page.waitForSelector('.relayReady')
  await page.fill('.relayForm textarea', '请复核东港站本周潮位记录，并返回校验结果。')
  await page.keyboard.type(' l123[]')
  const draft = await page.inputValue('.relayForm textarea')
  await press('Alt+1')
  await page.waitForSelector('.bioCard')
  await press('Alt+6')
  await page.waitForSelector('.relayForm textarea:focus')
  assert.equal(await page.inputValue('.relayForm textarea'), draft)
  await press('Shift+Tab')
  await page.waitForSelector('.relayForm select:focus')
  await press('Alt+2')
  await page.waitForSelector('.vaultSearch input:focus')
  await press('Alt+5')
  await page.waitForSelector('.skillCell.mcp')
  await press('Alt+s')
  await page.waitForSelector('.sourceList:focus')
  await press('Alt+6')
  await page.waitForSelector('.relayForm textarea:focus')
  await page.waitForSelector('.relayReady')
  assert.equal(await page.inputValue('.relayForm textarea'), draft)
  await press('Control+Enter')
  await page.waitForSelector('.checkOrder')
  await press('Control+Enter')
  await esc()
  await page.waitForSelector('.relayForm textarea:focus')
  await press('Control+Enter')
  await page.waitForSelector('.checkOrder')
  console.log('Relay textarea, dropdown Alt+1…6, draft, review cancel and return passed')
  assert.equal(calls.filter(([m]) => m === 'chat.send').length, 0)
  await wait(600)
  await shot('relay')
  await page.waitForSelector('.relayForm .hot:focus')
  await press('Enter')
  await page.waitForSelector('.chat')
  const sent = calls.filter(([m]) => m === 'chat.send')
  assert.equal(sent.length, 1)
  assert.equal(sent[0][1].sessionKey, sessions[5].key)
  assert.equal(sent[0][1].deliver, false)
  assert.match(sent[0][1].message, /orbit/)
  await esc()
  await tab(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await wait(650)
  await shot('mobile')
  assert.equal(
    await page.evaluate(
      () =>
        document.querySelector('.vaultPane').scrollWidth <= document.querySelector('.vaultPane').clientWidth,
    ),
    true,
  )
  await page.setViewportSize({ width: 1262, height: 1320 })
  await wait(720)
  await shot('tall')
  assert.deepEqual(errors, [])
  console.log(
    'Profile, guides, per-agent sessions, MCP, skills, roles, nested links, inferred image, zoom and confirmed relay passed',
  )
} finally {
  await shot('last')
  await browser.close()
  app.close()
}
