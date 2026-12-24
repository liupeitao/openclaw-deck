import { approvalChannel } from './approvals.mjs'
import { connect, cronWrite, compactSession, changePath, fullAccess } from './gateway.mjs'
import { Board, safeError } from './board.mjs'
import { serve } from './http.mjs'
import { spawn } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, existsSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
const root = join(import.meta.dirname, '../dist')
const state = join(import.meta.dirname, '../.local')
const auditFile = join(state, 'audit.jsonl')
const auto = process.argv.includes('--open')
const readonly = process.argv.includes('--read-only')
if (!existsSync(join(root, 'index.html'))) throw new Error('缺少前端文件，请执行 npm run build')
mkdirSync(state, { recursive: true, mode: 0o700 })
const audit = (data) => {
  if (existsSync(auditFile) && statSync(auditFile).size > 5000000) renameSync(auditFile, auditFile + '.prev')
  appendFileSync(auditFile, JSON.stringify({ time: Date.now(), ...data }) + '\n', { mode: 0o600 })
}
function logReader() {
  if (!existsSync(auditFile)) return []
  return readFileSync(auditFile, 'utf8')
    .trim()
    .split('\n')
    .slice(-200)
    .reverse()
    .flatMap((line) => {
      try {
        return [JSON.parse(line)]
      } catch {
        return []
      }
    })
}
const board = new Board({
  cronWrite,
  compactSession,
  changePath,
  fullAccess,
  audit,
  readonly,
  receipts: logReader(),
})
if (!readonly) board.approval = approvalChannel(connect, () => board.emit('change', { approvals: true }))
const options = {
  board,
  root,
  port: Number(process.env.DECK_PORT || 19247),
  logReader,
  idle: auto ? 180000 : 0,
}
const app = await serve(options).catch((e) => {
  if (e.code === 'EADDRINUSE' && !process.env.DECK_PORT) return serve({ ...options, port: 0 })
  throw e
})
if (auto) {
  const chrome = process.env.DECK_BROWSER
  const opener = spawn(chrome || 'xdg-open', [chrome ? '--app=' + app.url : app.url], {
    stdio: 'ignore',
    detached: true,
  })
  opener.unref()
  opener.on('error', () => console.error('请在浏览器打开', app.url))
  opener.on('exit', (code) => {
    if (code) console.error('请在浏览器打开', app.url)
  })
} else console.log('OpenClaw Deck · 仅限本机，一次性入口\n' + app.url)
async function start() {
  try {
    board.client = await connect(board.handlers, readonly)
  } catch (e) {
    board.error = safeError(e)
    board.emit('change', {})
    setTimeout(start, 15000)
  }
}
start()
for (const sig of ['SIGINT', 'SIGTERM'])
  process.on(sig, () => {
    board.approval?.stop()
    board.client?.stop()
    app.close()
    process.exit()
  })
