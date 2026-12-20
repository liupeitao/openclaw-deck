import { Board } from '../server/board.mjs'
import { randomUUID } from 'node:crypto'
export function fixture(opts = {}) {
  const log = [],
    calls = [],
    chats = new Map(),
    now = Date.now()
  const agents = ['Nova', 'Orbit', 'Atlas', 'Pixel', 'Echo', 'Quark'].map((name, i) => ({
    name,
    id: name.toLowerCase(),
    model: { primary: ['GPT-6', 'DeepSeek V4', 'Kimi K3', 'Qwen3', 'GLM 5', 'MiniMax'][i] },
  }))
  const sessions = Array.from({ length: 109 }, (_, i) => ({
    key: 'agent:nova:deck:' + i,
    sessionId: randomUUID(),
    displayName: ['发布核对清单', '更新组件文档', '整理数据字典', '图表可访问性检查', '项目进度摘要'][i % 5],
    agentId: agents[i % 5].id,
    status: i === 0 ? 'running' : 'done',
    activeRunIds: i === 0 ? ['test-run'] : [],
    updatedAt: now - 35000 - i * 345000,
    model: 'Deck Test',
    totalTokens: 850,
    contextTokens: 128000,
  }))
  const jobs = ['构建报告', '服务健康检查', '周报汇总'].map((name, i) => ({
    id: randomUUID(),
    name,
    agentId: agents[i].id,
    enabled: true,
    schedule: { expr: '0 8 * * *', tz: 'Asia/Shanghai' },
    configRevision: randomUUID(),
    state: {
      lastRunStatus: i === 1 ? 'error' : 'ok',
      lastError: i === 1 ? '测试连接失败' : '',
      lastRunAtMs: now - 160000 - i * 315000,
      nextRunAtMs: now + 800000,
    },
  }))
  const request = async (m, p) => {
    calls.push([m, p])
    switch (m) {
      case 'agents.list':
        return { agents, defaultId: agents[0].id }
      case 'sessions.list':
        return {
          sessions: sessions.slice(p.offset, p.offset + p.limit),
          hasMore: p.offset + p.limit < sessions.length,
          totalCount: sessions.length,
        }
      case 'sessions.subscribe':
        return {}
      case 'sessions.create': {
        const k = randomUUID()
        sessions.unshift({
          key: k,
          sessionId: k,
          agentId: p.agentId,
          updatedAt: Date.now(),
          displayName: '新建会话',
        })
        return { key: k, sessionId: k }
      }
      case 'chat.history':
        return { messages: chats.get(p.sessionKey) || [{ role: 'assistant', content: '**连接正常**' }] }
      case 'chat.send': {
        const runId = p.idempotencyKey
        const messages = [{ role: 'user', content: p.message, timestamp: Date.now() }]
        chats.set(p.sessionKey, messages)
        setTimeout(() => {
          messages.push({ role: 'assistant', content: '**收到指令**', timestamp: Date.now() })
          b.handlers.onEvent({ event: 'chat', payload: { runId, sessionKey: p.sessionKey, state: 'final' } })
        }, 250)
        return { runId }
      }
      case 'chat.abort':
        return { aborted: true }
      case 'cron.list':
        return { jobs, total: jobs.length }
      case 'cron.get':
        return { job: jobs.find((j) => j.id === p.id) }
      case 'cron.runs':
        return { entries: [{ runAtMs: now - 10000, status: 'ok', durationMs: 3456, summary: '已保存' }] }
      case 'cron.update': {
        const j = jobs.find((j) => j.id === p.id)
        j.enabled = p.patch.enabled
        j.configRevision = randomUUID()
        return { ok: true }
      }
      case 'cron.run':
        return { ok: true, enqueued: true }
      default:
        throw Error('Unknown RPC')
    }
  }
  const b = new Board({ cronWrite: request, audit: (e) => log.push(e), ...opts })
  b.client = { request }
  b.handlers.onHelloOk({
    server: { version: 'test' },
    auth: { scopes: ['operator.read', 'operator.write', 'operator.cron'] },
  })
  return { b, log, calls, sessions, jobs }
}
