import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { blockedPlugins, findEngineer, isEngineer } from '../server/codex.mjs'

test('coding uses Ken exclusively while the Codex rig stays recognizable', () => {
  const old = { id: 'codex' },
    current = { id: 'clawdex' },
    other = { id: 'pilot', name: 'Clawdex' }
  const ken = { id: 'ken' }
  assert.equal(findEngineer([other, old, current, ken]), ken)
  assert.equal(findEngineer([other, old, current]), undefined)
  assert.equal(findEngineer([other]), undefined)
  assert.equal(isEngineer(current.id), true)
  assert.equal(isEngineer(other.id), false)
})

test('Clawdex setup uses only an additive CLI operation, preserves the fleet and redacts login metadata', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'deck-codex-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cli = join(root, 'fake.mjs'),
    config = join(root, 'openclaw.json')
  const original = {
    agents: { entries: { pilot: { name: 'Pilot' } }, defaults: { model: 'test/stable' } },
    plugins: { entries: { openai: { enabled: false } } },
  }
  writeFileSync(config, JSON.stringify(original))
  writeFileSync(
    cli,
    `#!/usr/bin/env node
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const args=process.argv.slice(2)
if(args[0]==='config'){
  assert.deepEqual(args.slice(0,3),['config','set','agents.entries.clawdex'])
  assert.equal(args[4],'--strict-json')
  if(!args.includes('--dry-run')){
    const target=process.env.OPENCLAW_CONFIG_PATH
    const config=JSON.parse(readFileSync(target))
    config.agents.entries.clawdex=JSON.parse(args[3])
    writeFileSync(target,JSON.stringify(config))
  }
}else{
  assert.deepEqual(args,['models','auth','list','--agent','clawdex','--provider','openai','--json'])
  console.log(JSON.stringify({profiles:[{label:'PRIVATE_FIXTURE'}]}))
}
`,
    { mode: 0o700 },
  )
  const run = (action, ...rest) =>
    spawnSync(process.execPath, ['scripts/codex.mjs', action, ...rest], {
      cwd: join(import.meta.dirname, '..'),
      encoding: 'utf8',
      env: {
        HOME: root,
        PATH: process.env.PATH,
        OPENCLAW_CLI: cli,
        OPENCLAW_CONFIG_PATH: config,
        OPENCLAW_STATE_DIR: root,
      },
    })
  assert.equal(run('--dry-run').status, 0)
  assert.deepEqual(JSON.parse(readFileSync(config)), original)
  const result = run('--apply')
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /openai/)
  assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE_FIXTURE/)
  const after = JSON.parse(readFileSync(config))
  const role = after.agents.entries.clawdex
  assert.equal(role.name, 'Clawdex')
  assert.equal(role.identity.name, 'Clawdex')
  assert.equal(role.model.primary, 'openai/gpt-6.3-astra')
  assert.equal(role.thinkingDefault, 'medium')
  assert.equal(role.newSessionPermissionMode, 'guarded')
  assert.equal(role.models[role.model.primary].agentRuntime.id, 'codex')
  assert.deepEqual(role.model.fallbacks, [])
  assert.equal(role.workspace, join(root, 'workspace-clawdex'))
  assert.ok(existsSync(join(role.workspace, 'AGENTS.md')))
  assert.match(readFileSync(join(role.workspace, 'IDENTITY.md'), 'utf8'), /Clawdex/)
  delete after.agents.entries.clawdex
  assert.deepEqual(after, original)
  const previous = readFileSync(config)
  assert.notEqual(run('--apply').status, 0)
  assert.notEqual(run('--apply', '--replace').status, 0)
  assert.deepEqual(readFileSync(config), previous)
})
test('Codex plugin hints identify only explicit blocks and never report authentication', () => {
  assert.deepEqual(blockedPlugins(), [])
  assert.deepEqual(blockedPlugins({ allow: ['openai'] }), ['codex'])
  assert.deepEqual(blockedPlugins({ deny: ['openai'] }), ['openai'])
  assert.deepEqual(blockedPlugins({ enabled: false }), ['codex', 'openai'])
  assert.deepEqual(blockedPlugins({ entries: { codex: { enabled: false } } }), ['codex'])
})
