import { blockedPlugins } from '../server/codex.mjs'
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { isDeepStrictEqual } from 'node:util'

const cli = process.env.OPENCLAW_CLI || 'openclaw'
const state = process.env.OPENCLAW_STATE_DIR || join(process.env.OPENCLAW_HOME || homedir(), '.openclaw')
const configPath = process.env.OPENCLAW_CONFIG_PATH || join(state, 'openclaw.json')
const workspace = join(state, 'workspace-codex')
const model = process.env.DECK_CODEX_MODEL || 'openai/gpt-6-astra'
const entry = {
  name: 'Codex',
  identity: { name: 'Codex', theme: '代码工程师 · 代码审查、实现与测试' },
  workspace,
  model: { primary: model, fallbacks: [] },
  models: { [model]: { agentRuntime: { id: 'codex' } } },
  newSessionPermissionMode: 'guarded',
}
function read() {
  const config = JSON.parse(readFileSync(configPath, 'utf8'))
  if (
    config.gateway?.mode === 'remote' ||
    !config.agents?.entries ||
    config.agents.list ||
    JSON.stringify(config).includes('"$include"')
  )
    throw Error('需要使用本机单文件 JSON 配置和 agents.entries。请参阅 docs/codex.md 手动核对。')
  return config
}
function run(args) {
  const result = spawnSync(cli, args, {
    encoding: 'utf8',
    timeout: 90000,
    env: { ...process.env, OPENCLAW_STATE_DIR: state, OPENCLAW_CONFIG_PATH: configPath },
  })
  if (result.status !== 0) throw Error('OpenClaw 命令未确认成功。请核对 CLI 版本、配置和网关状态后重查。')
  return result.stdout
}
function check(config) {
  const agent = config.agents.entries.codex
  const blocked = blockedPlugins(config.plugins)
  if (blocked.length)
    console.log('网关插件已禁用或未列入允许列表，需由管理员单独确认启用', blocked.join(', '))
  if (!agent) return console.log('尚未配置 codex 角色。')
  const primary = agent.model?.primary || agent.model
  console.log(
    '已注册 codex。默认模型指定原生 Codex 运行时',
    agent.models?.[primary]?.agentRuntime?.id === 'codex' ? '是' : '未确认',
  )
  const auth = JSON.parse(
    run(['models', 'auth', 'list', '--agent', 'codex', '--provider', 'openai', '--json']),
  )
  console.log('OpenClaw 的 OpenAI 登录配置数量', auth.profiles?.length ?? '未知')
  console.log('配置检查不发送消息。实际运行时请在首轮对话后核对 /status。')
}
function main() {
  const action = process.argv[2] || '--check'
  if (process.argv.length > 3 || !['--check', '--dry-run', '--apply'].includes(action))
    throw Error('仅支持 --check、--dry-run、--apply。')
  const before = read()
  if (action === '--check') return check(before)
  if (!/^openai\/gpt-[a-zA-Z0-9.-]+$/.test(model)) throw Error('请指定受支持的 openai/gpt-* 模型。')
  if (
    Object.keys(before.agents.entries).some((id) => id.toLowerCase() === 'codex') ||
    existsSync(workspace) ||
    existsSync(join(state, 'agents', 'codex', 'sessions'))
  )
    throw Error('已存在 codex 角色、会话目录或工作区，保留原设置。请先核对。')
  const command = ['config', 'set', 'agents.entries.codex', JSON.stringify(entry), '--strict-json']
  run([...command, '--dry-run'])
  console.log('Codex 角色配置预检通过。')
  if (action === '--dry-run') return
  const current = read()
  if (!isDeepStrictEqual(before, current)) throw Error('配置已变化，请重新检查。')
  run(command)
  const after = read()
  const { codex, ...others } = after.agents.entries
  if (
    codex?.models?.[model]?.agentRuntime?.id !== 'codex' ||
    codex?.newSessionPermissionMode !== 'guarded' ||
    !isDeepStrictEqual(others, before.agents.entries) ||
    !isDeepStrictEqual(before.agents.defaults, after.agents.defaults) ||
    !isDeepStrictEqual(before.plugins, after.plugins)
  )
    throw Error('配置已提交，回读与预期不一致，请检查角色、默认值与插件。')
  console.log('已新增 codex，其他角色、默认配置与插件未变。')
  if (!existsSync(workspace)) {
    mkdirSync(workspace, { mode: 0o700 })
    writeFileSync(
      join(workspace, 'AGENTS.md'),
      readFileSync(new URL('../docs/codex-agent.md', import.meta.url)),
      { flag: 'wx', mode: 0o600 },
    )
  }
  check(after)
}
try {
  main()
} catch (error) {
  console.error(error instanceof SyntaxError ? '无法解析本机 JSON 配置或 CLI 响应。' : error.message)
  process.exitCode = 1
}
