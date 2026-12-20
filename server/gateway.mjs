import { readFileSync, realpathSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'

export async function connect(handlers, readonly = false) {
  const bin = process.env.PATH.split(':')
    .map((dir) => join(dir, 'openclaw'))
    .find((p) => existsSync(p))
  if (!bin) throw new Error('找不到 OpenClaw 可执行文件')
  const root = dirname(realpathSync(bin))
  const { GatewayClient } = await import(pathToFileURL(join(root, 'dist/plugin-sdk/gateway-runtime.js')).href)
  const { gateway = {} } = JSON.parse(
    readFileSync(
      process.env.OPENCLAW_CONFIG_PATH ||
        join(process.env.OPENCLAW_STATE_DIR || join(homedir(), '.openclaw'), 'openclaw.json'),
      'utf8',
    ),
  )
  if (gateway.mode === 'remote' || gateway.tls?.enabled) throw new Error('仅支持本机非 TLS 回环网关')
  const port = Number(process.env.OPENCLAW_GATEWAY_PORT || gateway.port || 18789)
  const token = process.env.OPENCLAW_GATEWAY_TOKEN || gateway.auth?.token
  const password = process.env.OPENCLAW_GATEWAY_PASSWORD || gateway.auth?.password
  const client = new GatewayClient({
    url: 'ws://127.0.0.1:' + port,
    token: typeof token === 'string' ? token : undefined,
    password: typeof password === 'string' ? password : undefined,
    clientName: 'cli',
    mode: 'cli',
    clientDisplayName: 'OpenClaw Deck',
    clientVersion: '1.0.0',
    role: 'operator',
    scopes: readonly ? ['operator.read'] : ['operator.read', 'operator.write', 'operator.cron'],
    sharedStateMode: 'read-only',
    requestTimeoutMs: 16000,
    ...handlers,
  })
  client.start()
  return client
}

// Some releases reserve cron mutation for operator.admin. Never retain this scope
// on the event connection. One connection, one confirmed and allowlisted call.
export async function cronWrite(method, params) {
  if (!['cron.run', 'cron.update'].includes(method)) throw new Error('不支持的管理操作')
  let client,
    timer,
    used = false
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('定时任务授权超时，请核对任务状态')), 20000)
      connect({
        scopes: ['operator.admin'],
        onHelloOk: () => {
          if (!used) {
            used = true
            client.request(method, params).then(resolve, reject)
          }
        },
        onConnectError: reject,
      }).then((c) => {
        client = c
      }, reject)
    })
  } finally {
    clearTimeout(timer)
    client?.stop()
  }
}
