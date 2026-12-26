import { blockedPlugins } from './codex.mjs'
import { readFileSync, realpathSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'

// Accept only gateway-issued loopback paths. Outgoing media tickets are
// scoped to a session and must never be taken from chat text or a click URL.
export function isArtifactGrant(path, sessionKey) {
  if (typeof path !== 'string' || path.length > 4096 || /[\x00-\x20\\]/.test(path)) return false
  if (/^\/api\/artifacts\/download\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/.test(path)) return true
  if (!sessionKey || sessionKey === '.' || sessionKey === '..') return false
  const prefix = '/api/chat/media/outgoing/' + encodeURIComponent(sessionKey) + '/'
  return (
    path.startsWith(prefix) &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\/(?:full|thumbnail)\?mediaTicket=[A-Za-z0-9_-]+%2F[A-Za-z0-9_-]+$/i.test(
      path.slice(prefix.length),
    )
  )
}

export async function connect(handlers, readonly = false) {
  const bin = process.env.PATH.split(':')
    .map((dir) => join(dir, 'openclaw'))
    .find((p) => existsSync(p))
  if (!bin) throw new Error('找不到 OpenClaw 可执行文件')
  const root = dirname(realpathSync(bin))
  const { GatewayClient } = await import(pathToFileURL(join(root, 'dist/plugin-sdk/gateway-runtime.js')).href)
  const { gateway = {}, plugins } = JSON.parse(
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
    clientVersion: '6.7.0',
    caps: ['tool-events', 'question-form-message'],
    role: 'operator',
    scopes: readonly ? ['operator.read'] : ['operator.read', 'operator.write', 'operator.cron', 'operator.questions'],
    sharedStateMode: 'read-only',
    requestTimeoutMs: 16000,
    ...handlers,
  })
  client.codexBlocked = blockedPlugins(plugins)
  // Resolve only the short-lived artifact grant bound to this loopback connection.
  client.readArtifact = async (path, max, sessionKey) => {
    if (!isArtifactGrant(path, sessionKey)) throw Error('网关返回的文件地址无效')
    const response = await fetch('http://127.0.0.1:' + port + path, {
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    })
    if (!response.ok || !response.body) throw Error('该文件暂时无法预览')
    const chunks = []
    let bytes = 0
    for await (const chunk of response.body) {
      bytes += chunk.length
      if (bytes > max) throw Error('文件超过预览限制')
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  }
  client.start()
  return client
}

// Some releases reserve cron mutation and compaction for operator.admin. Never retain this scope
// on the event connection. One connection, one confirmed and allowlisted call.
export async function cronWrite(method, params) {
  if (!['cron.run', 'cron.update'].includes(method)) throw new Error('不支持的管理操作')
  return adminCall(method, params)
}
// Only an explicitly confirmed full-mode creation or guarded patch can use this short-lived client.
export function fullAccess(method, params) {
  const allowed =
    method === 'sessions.patch'
      ? ['key', 'expectedSessionId', 'expectedPermissionMode', 'permissionMode']
      : method === 'sessions.create'
        ? [
            'agentId',
            'idempotencyKey',
            'model',
            'thinkingLevel',
            'permissionMode',
            'parentSessionKey',
            'category',
          ]
        : []
  if (
    params.permissionMode !== 'full' ||
    Object.keys(params).some((k) => !allowed.includes(k)) ||
    (method === 'sessions.patch' &&
      (!params.expectedSessionId || !params.key || !Object.hasOwn(params, 'expectedPermissionMode'))) ||
    (method === 'sessions.create' && (!params.agentId || !params.idempotencyKey))
  )
    throw Error('不支持的管理操作')
  return adminCall(method, params)
}
export function changePath(action, sessionKey, agentId, entry) {
  if (!sessionKey || !agentId || !entry) throw Error('需要指定会话和目标消息')
  if (action === 'rewind') return adminCall('sessions.rewind', { sessionKey, agentId, entryId: entry })
  if (action === 'restore')
    return adminCall('sessions.branches.switch', { sessionKey, agentId, leafEntryId: entry })
  throw Error('不支持的会话操作')
}
export function compactSession(key) {
  return adminCall('sessions.compact', { key }, 120000)
}
async function adminCall(method, params, timeout = 20000) {
  let client,
    timer,
    closed = false,
    used = false
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new Error(
              method === 'sessions.rewind' || method === 'sessions.branches.switch'
                ? '操作未确认，请核对会话版本'
                : method === 'sessions.compact'
                  ? '压缩未确认，请核对会话后再操作'
                  : method.startsWith('sessions.')
                    ? '权限变更未确认，请核对会话设置'
                    : '定时任务授权超时，请核对任务状态',
            ),
          ),
        timeout,
      )
      connect({
        scopes: ['operator.admin'],
        requestTimeoutMs: timeout,
        onHelloOk: () => {
          if (!used && !closed) {
            used = true
            client.request(method, params).then(resolve, reject)
          }
        },
        onConnectError: reject,
      }).then((c) => {
        if (closed) c.stop()
        else client = c
      }, reject)
    })
  } finally {
    closed = true
    clearTimeout(timer)
    client?.stop()
  }
}
