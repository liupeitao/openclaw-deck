import { createHash } from 'node:crypto'
const idOf = (key) => createHash('sha256').update(key).digest('hex').slice(0, 32)
const clean = (v, n = 240) =>
  typeof v === 'string'
    ? v
        .replace(/[\x00-\x08\x0B-\x1F]/g, '')
        .trim()
        .slice(0, n)
    : ''
const msgText = (m) =>
  typeof m?.content === 'string'
    ? m.content
    : Array.isArray(m?.content)
      ? m.content
          .filter((b) => b.type === 'text')
          .map((b) => b.text)
          .join('\n')
      : m?.text
function check(value, message = '参数无效') {
  if (!value) throw new Error(message)
}
export const safeError = (e) =>
  (e?.message || '请求失败')
    .replace(/(token|password|api[-_]?key|bearer)[\s:="']+[^\s,]+/gi, '$1 ***')
    .slice(0, 290)
export class Board {
  constructor({ cronWrite, emit = () => {}, audit = () => {}, readonly = false } = {}) {
    this.cronWrite = cronWrite
    this.emit = emit
    this.audit = audit
    this.readonly = readonly
    this.sessions = new Map()
    this.jobs = new Map()
    this.agents = new Set()
    this.version = ''
    this.online = false
    this.error = '正在连接本机网关'
    this.pending = new Map()
    this.recent = new Map()
  }
  handlers = {
    onHelloOk: (h) => {
      this.online = true
      this.error = ''
      this.version = h.server?.version || ''
      this.scopes = h.auth?.scopes || []
      this.client.request('sessions.subscribe', { includeMessageBodies: false }).catch(() => {})
      this.emit('change', {})
    },
    onClose: () => {
      this.online = false
      this.error = this.error || '网关连接已断开，正在重连'
      this.emit('change', {})
    },
    onConnectError: (e) => {
      this.online = false
      this.error = safeError(e)
      this.emit('change', {})
    },
    onEvent: ({ event, payload: p }) => {
      if (event === 'chat' && p?.sessionKey) {
        const id = idOf(p.sessionKey)
        if (this.sessions.has(id)) {
          if (['final', 'error', 'aborted'].includes(p.state)) this.sessions.get(id).run = undefined
          this.emit('chat', {
            id,
            state: p.state,
            run: p.runId,
            text: clean(msgText(p.message), 65000),
            error: clean(p.errorMessage),
          })
        }
        if (p.state !== 'delta') this.emit('change', {})
      }
      if (event === 'cron' || event === 'sessions.changed') this.emit('change', {})
    },
    onGap: () => this.emit('change', {}),
  }
  async once(k, fn) {
    if (!this.pending.has(k))
      this.pending.set(
        k,
        fn().finally(() => this.pending.delete(k)),
      )
    return this.pending.get(k)
  }
  info() {
    return {
      online: this.online,
      version: this.version,
      error: this.error,
      write: !this.readonly && !!this.scopes?.includes('operator.write'),
      schedule: !this.readonly && !!this.scopes?.includes('operator.cron'),
    }
  }
  async sessionPage(offset) {
    const data = await this.client.request('sessions.list', {
      limit: 100,
      offset,
      sortBy: 'updatedAt',
      includeDerivedTitles: true,
    })
    const sessions = data.sessions.map((s) => {
      const id = idOf(s.key)
      const row = {
        id,
        agent: s.agentId || s.key.split(':')[1],
        title:
          clean(s.displayName || s.label || s.derivedTitle || s.title, 140) ||
          (s.isMain ? '主会话' : s.model || '未命名会话'),
        updated: s.updatedAt,
        status: s.hasActiveRun ? 'running' : s.status,
        unread: !!s.unread,
        model: s.model || data.defaults?.model,
        tokens: s.totalTokens,
        budget: s.contextTokens,
        readOnly: !!s.sendDisabledReason || s.archived,
      }
      this.sessions.set(id, { key: s.key, sid: s.sessionId, row, run: s.activeRunIds?.[0] })
      return row
    })
    return {
      sessions,
      total: data.totalCount ?? data.count,
      next: data.hasMore ? (data.nextOffset ?? offset + sessions.length) : null,
    }
  }
  async overview() {
    if (!this.online) return this.info()
    return this.once('overview', async () => {
      const now = Date.now()
      const [agents, page, cron] = await Promise.allSettled([
        this.client.request('agents.list', {}),
        this.sessionPage(0),
        this.client.request('cron.list', { includeDisabled: true, limit: 200 }),
      ])
      const errors = [agents, page, cron].flatMap((res, i) =>
        res.status === 'rejected' ? [['智能体', '会话', '定时任务'][i] + ' · ' + safeError(res.reason)] : [],
      )
      const data = { ...this.info(), errors, ms: Date.now() - now }
      if (agents.value) {
        data.defaultId = agents.value.defaultId
        data.agents = agents.value.agents.map((a) => ({
          id: a.id,
          name: clean(a.name || a.identity?.name, 64) || a.id,
          model: clean(a.model?.primary || a.model, 100)
            .split('/')
            .pop(),
        }))
        this.agents = new Set(data.agents.map((a) => a.id))
      }
      if (page.value) Object.assign(data, page.value)
      if (cron.value) {
        data.jobTotal = cron.value.total
        this.jobs.clear()
        data.jobs = cron.value.jobs.map((j) => {
          const s = j.state || {},
            plan = j.schedule || {}
          this.jobs.set(j.id, j)
          return {
            id: j.id,
            name: clean(j.name),
            agent: j.effectiveAgentId || j.agentId || data.defaultId,
            enabled: j.enabled,
            rev: j.configRevision,
            schedule: plan.expr
              ? [plan.expr, plan.tz].filter(Boolean).join(' · ')
              : plan.everyMs
                ? '每 ' + (plan.everyMs / 60000).toFixed(1) + ' 分钟'
                : plan.at || plan.kind,
            last: s.lastRunAtMs,
            next: s.nextRunAtMs,
            status: s.runningAtMs ? 'running' : s.lastRunStatus || s.lastStatus,
            error: clean(s.lastError || j.lastRunError, 550),
            duration: s.lastDurationMs,
          }
        })
      }
      return data
    })
  }
  async handle(action, b) {
    if (action === 'snapshot') return this.overview()
    check(this.online, '网关离线')
    const rpc = (...args) => this.client.request(...args)
    if (action === 'page') {
      check(Number.isSafeInteger(b.offset) && b.offset >= 0 && b.offset < 100000)
      return this.once('page' + b.offset, () => this.sessionPage(b.offset))
    }
    const s = this.sessions.get(b.id),
      job = this.jobs.get(b.id)
    if (action === 'history') {
      check(s, '找不到会话，请刷新列表')
      const h = await rpc('chat.history', {
        sessionKey: s.key,
        limit: b.brief ? 14 : 100,
        maxBytes: b.brief ? 42000 : 500000,
      })
      return {
        messages: (h.messages || [])
          .filter((m) => ['user', 'assistant'].includes(m.role))
          .map((m) => ({ role: m.role, time: m.timestamp, text: clean(msgText(m), 60000) }))
          .filter((m) => m.text),
      }
    }
    if (action === 'runs') {
      check(job)
      const h = await rpc('cron.runs', { id: job.id, limit: 30 })
      return {
        runs: h.entries.map((r) => ({
          time: r.runAtMs || r.ts,
          status: r.status,
          duration: r.durationMs,
          text: clean(r.error || r.summary, 2000),
        })),
      }
    }
    check(!this.readonly && this.scopes?.includes('operator.write'), '当前为只读模式')
    check(['create', 'send', 'abort', 'toggle', 'run'].includes(action), '不支持的操作')
    check(typeof b.requestId === 'string' && /^[a-f0-9-]{36}$/.test(b.requestId))
    const k = action + b.requestId
    for (const [id, v] of this.recent) if (Date.now() - v.time > 300000) this.recent.delete(id)
    if (this.recent.has(k)) return this.recent.get(k).result
    const result = this.mutate(action, b, s, job, rpc).catch((error) => {
      if (action === 'send' || action === 'create') this.recent.delete(k)
      throw error
    })
    this.recent.set(k, { result, time: Date.now() })
    return result
  }
  async mutate(action, b, s, job, rpc) {
    const meta = { action, target: clean(b.id || b.agent, 70), requestId: b.requestId }
    this.audit({ ...meta, result: 'requested' })
    try {
      let result = { ok: true }
      if (action === 'create') {
        check(this.agents.has(b.agent), '请选择已配置的智能体')
        const r = await rpc('sessions.create', { agentId: b.agent, idempotencyKey: b.requestId })
        check(r.key, '网关未返回会话标识')
        const id = idOf(r.key)
        this.sessions.set(id, { key: r.key, sid: r.sessionId, row: { agent: b.agent } })
        result.id = id
      } else if (action === 'send') {
        check(s && !s.row.readOnly, '该会话不可写')
        check(
          typeof b.text === 'string' && b.text.trim() && b.text.length <= 32000,
          '指令长度需为 1 到 32000 字符',
        )
        const r = await rpc('chat.send', {
          sessionKey: s.key,
          expectedSessionId: s.sid,
          message: b.text.trim(),
          deliver: false,
          idempotencyKey: b.requestId,
        })
        result.run = r.runId || b.requestId
        s.run = result.run
      } else if (action === 'abort') {
        check(s && b.confirm === true, '需要确认停止')
        check(!s.run || !b.run || b.run === s.run, '运行已变更，请刷新会话后再操作')
        const runId = b.run || s.run
        check(
          typeof runId === 'string' && runId.length > 0 && runId.length < 300,
          '找不到当前运行，请刷新后重试',
        )
        const r = await rpc('chat.abort', { sessionKey: s.key, runId, userInitiated: true })
        check(r.aborted !== false, '运行可能已经结束，请刷新会话')
      } else {
        check(this.scopes.includes('operator.cron'), '未获定时任务管理授权')
        check(job && b.confirm === true && b.rev === job.configRevision, '任务已变更，请刷新后确认')
        if (action === 'toggle') {
          check(typeof b.enabled === 'boolean' && b.enabled !== job.enabled, '任务状态已改变')
          await this.cronWrite('cron.update', {
            id: job.id,
            patch: { enabled: b.enabled },
            expectedConfigRevision: job.configRevision,
          })
        } else {
          check(job.enabled, '请先启用任务')
          const latest = await rpc('cron.get', { id: job.id })
          const current = latest.job || latest
          check(current.enabled && current.configRevision === job.configRevision, '任务已变更，请刷新后确认')
          const r = await this.cronWrite('cron.run', { id: job.id, mode: 'if-enabled', waitTimeoutMs: 0 })
          check(r.ok !== false && !(r.ran === false && !r.enqueued), clean(r.reason) || '任务未启动')
        }
      }
      this.audit({ ...meta, result: 'accepted' })
      this.emit('change', {})
      return result
    } catch (error) {
      this.audit({ ...meta, result: 'failed' })
      throw error
    }
  }
}
