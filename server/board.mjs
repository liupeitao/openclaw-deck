import { usageOf } from './metrics.mjs'
import { questions } from './questions.mjs'
import { ChatStreams } from './chat-stream.mjs'
import { inspectProject } from './project.mjs'
import { Approvals } from './approvals.mjs'
import { Bounties } from './bounties.mjs'
import { fileURLToPath } from 'node:url'
import { GraphJobs } from './codegraph.mjs'
import { inspectRepo } from './academy.mjs'
import { isEngineer } from './codex.mjs'
import { prepareUploads, artifacts, readMedia, mediaLink } from './media.mjs'
import { profile, prepareRelay, sessionPaging } from './profile.mjs'
import { TranscriptPaths } from './rewind.mjs'
import { Orders } from './orders.mjs'
import { Library } from './library.mjs'
import { messagesOf, eventTool, displayNote, levelInfo, modelList } from './conversation.mjs'
import { resolvePreview } from './resolve.mjs'
import { createHash } from 'node:crypto'
const idOf = (key) => createHash('sha256').update(key).digest('hex').slice(0, 32)
const clean = (v, n = 240) =>
  typeof v === 'string'
    ? v
        .replace(/[\x00-\x08\x0B-\x1F]/g, '')
        .trim()
        .slice(0, n)
    : ''
function check(value, message = '参数无效') {
  if (!value) throw new Error(message)
}
function permission(value) {
  check([null, 'read-only', 'guarded', 'workspace', 'full'].includes(value), '不支持的权限')
  return value
}
export const safeError = (e) =>
  (e?.message || '请求失败')
    .replace(/(token|password|api[-_]?key|bearer)[\s:="']+[^\s,]+/gi, '$1 ***')
    .slice(0, 290)
export class Board {
  constructor({
    bounties = new Bounties(),
    library = new Library(),
    cronWrite,
    emit = () => {},
    audit = () => {},
    receipts = [],
    compactSession,
    changePath,
    fullAccess,
    readonly = false,
  } = {}) {
    this.approvals = new Approvals()
    this.cronWrite = cronWrite
    this.compactSession = compactSession
    this.fullAccess = fullAccess
    this.changePath = changePath
    this.paths = new TranscriptPaths()
    this.editingHistory = new Set()
    this.sending = new Map()
    this.bounties = bounties
    this.library = library
    this.graphs = new GraphJobs()
    this.emit = emit
    this.audit = audit
    this.orders = new Orders(receipts)
    this.readonly = readonly
    this.sessions = new Map()
    this.jobs = new Map()
    this.agents = new Set()
    this.profiles = new Map()
    this.skillCache = new Map()
    this.catalogs = new Map()
    // Only keep page locators. Opening a file still requires a fresh, session-scoped history read.
    this.mediaPages = new Map()
    this.messageSources = new Map()
    this.watches = new Map()
    this.runs = new Map()
    this.steered = new Map()
    this.streams = new ChatStreams()
    this.version = ''
    this.online = false
    this.error = '正在连接本机网关'
    this.pending = new Map()
    this.recent = new Map()
  }
  // Some gateways acknowledge steering with a second run id. Keep one UI turn
  // for streaming, receipts and the FIFO, but use the current gateway id to stop.
  turn(id, run) {
    const chain = this.steered.get(id)
    return chain && chain.sid === this.sessions.get(id)?.sid && chain.ids.has(run) ? chain : undefined
  }
  questionRevision = 0
  handlers = {
    onHelloOk: (h) => {
      this.streams.clear()
      this.mediaPages.clear()
      this.messageSources.clear()
      this.watches.clear()
      this.catalogs.clear()
      this.skillCache.clear()
      this.online = true
      this.error = ''
      this.version = h.server?.version || ''
      this.scopes = h.auth?.scopes || []
      this.client.request('sessions.subscribe', { includeMessageBodies: false }).catch(() => {})
      this.emit('change', { reconnected: true })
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
      if (event === 'question.requested' || event === 'question.resolved') {
        this.questionRevision++
        this.emit('change', {
          questions: true,
          ...(typeof p?.sessionKey === 'string' ? { id: idOf(p.sessionKey) } : {}),
        })
        return
      }
      if (event === 'progressCard.changed' && typeof p?.sessionKey === 'string') {
        const id = idOf(p.sessionKey)
        if (this.sessions.has(id)) this.emit('change', { id, progress: true })
        return
      }
      if (event === 'skills.changed') {
        this.skillCache.clear()
        this.emit('change', { skills: true })
      }
      // Steering aliases runs for display, but each wire stream has its own cursor.
      const wireRun = p?.runId
      if ((event === 'agent' || event === 'chat') && p?.runId && this.steered.size) {
        const id = p.sessionKey ? idOf(p.sessionKey) : this.runs.get(p.runId)
        const chain = this.turn(id, p.runId)
        if (chain) {
          if (event === 'chat' && ['final', 'error', 'aborted'].includes(p.state)) {
            if (chain.current !== p.runId) return
            for (const run of chain.ids) this.runs.delete(run)
            this.steered.delete(id)
            const s = this.sessions.get(id)
            if (s && chain.ids.has(s.run)) s.run = chain.primary
          }
          p = { ...p, runId: chain.primary }
        }
      }
      if (event === 'agent' && p?.stream === 'reasoning') {
        const id = p.sessionKey ? idOf(p.sessionKey) : this.runs.get(p.runId)
        const note = displayNote(p.data)
        if (note && id && this.sessions.has(id) && this.sessions.get(id).reasoning !== 'off')
          this.emit('chat', { id, state: 'note', run: p.runId, note })
      }
      if (event === 'agent' && p?.stream === 'tool') {
        const id = p.sessionKey ? idOf(p.sessionKey) : this.runs.get(p.runId)
        const tool = eventTool(p)
        if (tool && id) this.orders.tool(id, p.runId, tool)
        if (tool && id && this.sessions.has(id)) this.emit('chat', { id, state: 'tool', run: p.runId, tool })
      }
      if (event === 'chat' && p?.sessionKey) {
        if (!['delta', 'error', 'final', 'aborted'].includes(p.state)) return
        const id = idOf(p.sessionKey)
        const session = this.sessions.get(id)
        if (!session && p.state === 'delta') return
        const update = this.streams.read(id, session?.sid, wireRun, p)
        if (update === undefined) return
        this.orders.event(id, p.runId, p.state, update, clean(p.errorMessage))
        if (session) {
          if (['final', 'error', 'aborted'].includes(p.state)) {
            this.runs.delete(p.runId)
            if (p.runId && session.run === p.runId) {
              session.run = undefined
              session.finished = p.state === 'final'
            }
          }
          this.emit('chat', {
            id,
            state: p.state,
            run: p.runId,
            text: update,
            error: clean(p.errorMessage),
          })
        }
        if (p.state !== 'delta') this.sessionChange(id)
      }
      if (event === 'cron') this.emit('change', { jobs: true })
      if (event === 'sessions.changed') {
        const key = p?.sessionKey || p?.key
        const id = typeof key === 'string' ? idOf(key) : undefined
        if (id && ['rewind', 'branch-switch'].includes(p.reason)) {
          this.streams.clear(id)
          this.emit('change', { id, pathChanged: true, agent: this.sessions.get(id)?.row.agent })
        } else this.sessionChange(id)
      }
    },
    onGap: () => {
      this.streams.clear()
      this.emit('change', {})
    },
  }
  sessionChange(id, agent) {
    // Don't expose raw gateway keys. Unknown changes still invalidate all session lists.
    this.emit('change', { agent: this.sessions.get(id)?.row.agent || agent, id })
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
  async models(agent, s) {
    if (!this.agents.has(agent)) throw Error('智能体不可用')
    const k = s?.key || 'profile:' + agent
    if (Date.now() - (this.catalogs.get(k)?.time || 0) < 60000) return this.catalogs.get(k).list
    return this.once('catalog:' + k, async () => {
      const res = await this.client.request('models.list', {
        ...(s ? { sessionKey: s.key } : { agentId: agent, view: 'configured' }),
        includeDetails: true,
      })
      const list = modelList(res)
      if (this.catalogs.size > 40) this.catalogs.delete(this.catalogs.keys().next().value)
      this.catalogs.set(k, { list, time: Date.now() })
      return list
    })
  }
  async preference(b, s) {
    const id = s?.row.agent || b.agent
    if (!b.model && !b.thinking) return {}
    const profile = s?.row || this.profiles.get(id)
    let target = profile
    if (b.model) {
      target = (await this.models(id, s)).find((m) => m.id === b.model && m.available)
      if (!target || profile?.locked) throw Error('模型不可用或运行时已锁定')
    }
    if (b.thinking && !target?.levels?.includes(b.thinking)) throw Error('当前模型不支持该思考等级')
    return { ...(b.model ? { model: b.model } : {}), ...(b.thinking ? { thinkingLevel: b.thinking } : {}) }
  }
  async watch(s) {
    if (this.watches.has(s.key)) return
    if (this.watches.size >= 12) {
      const key = this.watches.keys().next().value
      this.watches.delete(key)
      this.client.request('sessions.messages.unsubscribe', { key }).catch(() => {})
    }
    this.watches.set(s.key, true)
    await this.client
      .request('sessions.messages.subscribe', { key: s.key, includeLiveToolOutput: true })
      .catch(() => this.watches.delete(s.key))
  }
  async sessionPage(offset, filters = {}) {
    const data = await this.client.request('sessions.list', {
      limit: 100,
      offset,
      sortBy: 'updatedAt',
      includeDerivedTitles: true,
      ...filters,
    })
    const titles = this.orders.titles()
    const sessions = data.sessions
      .filter(
        (r) =>
          !filters.spawnedBy ||
          ((r.spawnedBy || r.parentSessionKey) === filters.spawnedBy &&
            r.key !== filters.spawnedBy &&
            (!r.parentSessionId || r.parentSessionId === this.sessions.get(idOf(filters.spawnedBy))?.sid) &&
            !r.archived),
      )
      .filter((s) => !filters.agentId || (s.agentId || s.key.split(':')[1]) === filters.agentId)
      .filter((s) => !filters.agentId || !!s.archived === !!filters.archived)
      .filter((s) => filters.group == null || clean(s.category, 256) === filters.group)
      .map((s) => {
        const id = idOf(s.key)
        const main = !!s.isMain || /^agent:[^:]+:main$/i.test(s.key)
        const parent = s.sidebarRoot
          ? ''
          : clean(s.sidebarParentKey || s.parentSessionKey || s.spawnedBy, 2048)
        const category = s.archived
          ? '归档'
          : main
            ? '主会话'
            : s.isBackground
              ? '后台'
              : s.key.includes(':cron:')
                ? '定时'
                : parent || s.key.includes(':subagent:')
                  ? '子任务'
                  : s.kind === 'group'
                    ? '群组'
                    : '对话'
        const row = {
          category,
          archived: !!s.archived,
          group: clean(s.category, 256),
          generation: s.sessionId ? idOf(s.sessionId) : undefined,
          main,
          ...(parent && parent !== s.key ? { parent: idOf(parent) } : {}),
          ...(s.parentSessionId && parent === s.parentSessionKey
            ? { parentGeneration: idOf(s.parentSessionId) }
            : {}),
          permission: s.permissionMode ?? null,
          permissionPending: !!s.permissionModePending,
          background: !!s.isBackground,
          runtime: s.runtimeMs,
          started:
            s.hasActiveRun || s.status === 'running'
              ? Number.isFinite(s.startedAt)
                ? s.startedAt
                : Number.isFinite(s.runtimeMs)
                  ? Date.now() - s.runtimeMs
                  : undefined
              : undefined,
          id,
          agent: s.agentId || s.key.split(':')[1],
          title:
            clean(s.label || s.title || s.derivedTitle || s.displayName, 140) ||
            (main ? '主会话' : category + ' · ' + id.slice(0, 6)),
          updated: s.updatedAt,
          status: s.hasActiveRun ? 'running' : s.status,
          unread: !!s.unread,
          model: s.model || data.defaults?.model,
          modelId: s.modelProvider && s.model ? s.modelProvider + '/' + s.model : '',
          locked: !!s.runtimeSelectionLocked,
          ...levelInfo(s),
          tokens: s.totalTokensFresh === false ? undefined : s.totalTokens,
          billing: usageOf(s, true),
          budget: s.contextTokens,
          readOnly: isEngineer(s.agentId || s.key.split(':')[1]) || !!s.sendDisabledReason || !!s.archived,
        }
        this.sessions.set(id, {
          key: s.key,
          sid: s.sessionId,
          reasoning: s.reasoningLevel ?? s.reasoningDefault,
          row,
          blocked: !!s.workspaceReadDisabledReason,
          immutable: !!s.sendDisabledReason && !s.archived,
          background: s.isBackground,
          comm: s.effectiveCommunication?.send,
          run: s.activeRunIds?.[0],
        })
        // Display aliases belong only in the session list. A first prompt should
        // not match every other receipt in a search of the order log.
        if (
          row.generation &&
          !main &&
          (!row.title || row.title === '新建会话' || row.title === '对话 · ' + id.slice(0, 6))
        ) {
          const title = titles.get(id + ':' + row.generation + ':' + row.agent)?.text
          if (title) return { ...row, title: clean(title.replace(/\s+/g, ' '), 100) }
        }
        return row
      })
    return {
      sessions,
      total: data.totalCount ?? data.count,
      ...sessionPaging(data, offset),
    }
  }
  async overview(part = 'all') {
    if (!this.online) return this.info()
    return this.once('overview:' + part, async () => {
      const now = Date.now()
      const [agents, page, cron] = await Promise.allSettled([
        part === 'jobs' ? null : this.client.request('agents.list', {}),
        part === 'jobs' ? null : this.sessionPage(0),
        part === 'core' ? null : this.client.request('cron.list', { includeDisabled: true, limit: 200 }),
      ])
      const errors = [agents, page, cron].flatMap((res, i) =>
        res.status === 'rejected' ? [['智能体', '会话', '定时任务'][i] + ' · ' + safeError(res.reason)] : [],
      )
      const data = { ...this.info(), errors, ms: Date.now() - now }
      if (agents.value) {
        data.defaultId = agents.value.defaultId
        this.profiles = new Map(
          agents.value.agents.map((a) => [a.id, { ...levelInfo(a), workspace: a.workspace }]),
        )
        data.agents = agents.value.agents.map((a) => ({
          id: a.id,
          modelId: clean(a.model?.primary || a.model, 180),
          ...levelInfo(a),
          name: clean(a.name || a.identity?.name, 64) || a.id,
          theme: clean(a.identity?.theme, 180),
          emoji: clean(a.identity?.emoji, 10),
          runtime: clean(a.agentRuntime?.id || a.agentRuntime, 40),
          ...(isEngineer(a.id) && this.client.codexBlocked?.length
            ? { codexBlocked: this.client.codexBlocked }
            : {}),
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
            running: s.runningAtMs,
            last: s.lastRunAtMs,
            next: s.nextRunAtMs,
            status: s.runningAtMs ? 'running' : s.lastRunStatus || s.lastStatus,
            error: clean(s.lastError || j.lastRunError, 550),
            duration: s.lastDurationMs,
          }
        })
      }
      if (part !== 'jobs') data.orders = this.orders.list(this)
      return data
    })
  }
  async handle(action, b, onContext) {
    if (action === 'snapshot') return this.overview(['core', 'jobs'].includes(b?.part) ? b.part : 'all')
    if (action === 'sources') return this.bounties.catalog()
    if (action === 'discover') return this.bounties.discover(b)
    if (action === 'bounties') return this.bounties.list(b)
    if (action === 'bounty') return this.bounties.detail(b)
    if (action === 'academy') {
      if (b.graphId) return this.graphs.take(b.path, b.graphId)
      const jobs = b.enrich === true ? this.graphs : undefined
      return this.once((jobs ? 'graph:' : 'academy:') + b.path, () => inspectRepo(this.library, b.path, jobs))
    }
    if (action === 'project') return inspectProject(this.library, b)
    if (action === 'local') return this.library.read(b.path)
    if (action === 'browse') return this.library.list(b)
    if (action === 'books') {
      const data = await this.once('projects', () => this.library.projects())
      // Include Deck itself even in a deeply nested checkout, only when already within Library roots.
      const here = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '')
      if (data.items.some((row) => row.path === here) || !this.library.accepts(here)) return data
      const root = await this.library.entry(here, 'dir').catch(() => null)
      if (!root) return data
      return { ...data, items: [{ name: 'OpenClaw Deck', path: here, sub: '当前项目' }, ...data.items] }
    }
    if (action === 'projects') return this.once('projects', () => this.library.projects())
    if (action === 'locate') {
      check(b.confirm === true, '需要确认')
      return this.library.reveal(b.path, b.dir === true)
    }
    if (action === 'resources') {
      const host = await this.library.metrics()
      if (!this.online) return { host, nodes: [], warning: '网关离线' }
      try {
        const data = await this.once('nodes', () => this.client.request('node.list', {}))
        return {
          host,
          nodes: (data.nodes || []).slice(0, 200).map((n, i) => ({
            name: clean(n.displayName || n.name || '节点 ' + (i + 1), 100),
            platform: clean(n.platform),
            connected: !!n.connected,
            caps: (n.caps || [])
              .filter((s) => typeof s === 'string')
              .slice(0, 25)
              .map((s) => clean(s, 60)),
          })),
        }
      } catch {
        return { host, nodes: [], warning: '网关未开放节点列表或缺少读取权限' }
      }
    }
    check(this.online, '网关离线')
    const rpc = (...args) => this.client.request(...args)
    if (action === 'groups') {
      const data = await this.once('groups', () => rpc('sessions.groups.list', {}))
      return { groups: (data?.groups || []).map((g) => clean(g.name, 256)).filter(Boolean) }
    }
    if (action === 'ordermatches') return this.orders.search(b.query)
    if (action === 'order') return this.orders.detail(this, b.ref)
    if (['agentpage', 'agentgroups', 'guide', 'dossier', 'arsenal', 'skills', 'skillfile'].includes(action))
      return profile(this, action, b)
    if (action === 'page') {
      check(Number.isSafeInteger(b.offset) && b.offset >= 0 && b.offset < 100000)
      return this.once('page' + b.offset, () => this.sessionPage(b.offset))
    }
    const s = this.sessions.get(b.id),
      job = this.jobs.get(b.id)
    if (action === 'questions' || action === 'answer') return questions(this, b, s, action === 'answer')
    if (action === 'mcpnames') {
      check(s?.sid && !s.blocked && s.row.generation === b.generation, '会话已切换或不可用')
      const data = await profile(this, 'arsenal', { id: b.id, agent: s.row.agent, generation: b.generation })
      return {
        names: data.tools.filter((t) => t.source === 'mcp').map((t) => [t.id, t.provider]),
        partial: data.truncated || data.signals.length > 0,
      }
    }
    if (action === 'commands') {
      const agent = b.agent
      check(this.agents.has(agent), '请选择智能体')
      if (b.id)
        check(
          s && s.row.agent === agent && (!b.generation || (s.sid && b.generation === idOf(s.sid))),
          '会话已切换',
        )
      const result = await this.once('commands:' + JSON.stringify([agent, s?.key, s?.sid]), () =>
        rpc('commands.list', {
          agentId: agent,
          ...(s ? { sessionKey: s.key } : {}),
          scope: 'text',
        }),
      )
      if (s) check(this.sessions.get(b.id)?.sid === s.sid, '会话已切换')
      const commands = []
      const seen = new Set()
      for (const c of (result.commands || []).slice(0, 500)) {
        const aliases = Array.isArray(c.textAliases) ? c.textAliases.slice(0, 20) : []
        for (const alias of aliases.length ? aliases : [c.name]) {
          const id = clean(alias, 201).replace(/^\//, '').toLowerCase()
          if (!/^[\p{L}\p{N}_][\p{L}\p{N}_.:-]{0,199}$/u.test(id) || seen.has(id)) continue
          seen.add(id)
          commands.push({
            id,
            skill: c.source === 'skill',
            label: clean(c.skillDisplayName, 150),
            description: clean(c.description, 180),
          })
        }
      }
      return { commands }
    }
    if (action === 'sessioncontext') {
      const current = () => {
        const now = this.sessions.get(b.id)
        check(
          s?.sid &&
            now?.sid === s.sid &&
            now.row.agent === s.row.agent &&
            b.generation === idOf(s.sid) &&
            !now.blocked,
          '会话已切换或不可用',
        )
      }
      current()
      const target = { sessionKey: s.key, agentId: s.row.agent }
      // Share work per section, so a slow request can't hold up another reader
      // or force a fresh plan to wait for an unrelated workspace diff.
      const read = {
        plan: async () => {
          const { card } = await rpc('progressCard.get', target)
          if (card?.sessionKey !== s.key) return {}
          return {
            plan: {
              note: clean(card.markdown, 4000),
              steps: (card.steps || [])
                .slice(0, 50)
                .map((r) => ({ step: clean(r.step, 500), status: r.status }))
                .filter((r) => r.step),
            },
          }
        },
        changes: async () => {
          const diff = await rpc('sessions.diff', { ...target, scope: 'all', summaryOnly: true })
          if (diff?.sessionKey !== s.key || diff.unavailableReason) return {}
          if (diff.computing || !diff.files?.length) return { computing: !!diff.computing }
          const count = (n) => (Number.isSafeInteger(n) && n > 0 ? n : 0)
          return {
            summary: {
              additions: count(diff.additions),
              deletions: count(diff.deletions),
              total: diff.files.length,
              files: diff.files.slice(0, 200).map((f) => ({
                path: clean(f.path, 512),
                additions: count(f.additions),
                deletions: count(f.deletions),
              })),
            },
          }
        },
        children: async () => ({
          children: (await this.sessionPage(0, { spawnedBy: s.key, limit: 50, includeDerivedTitles: false }))
            .sessions,
        }),
        outputs: async () => ({ outputs: await artifacts(this.client, s, true) }),
      }
      const parts = b.parts ?? Object.keys(read)
      check(
        Array.isArray(parts) &&
          parts.length > 0 &&
          parts.length <= 4 &&
          new Set(parts).size === parts.length &&
          parts.every((part) => typeof part === 'string' && Object.hasOwn(read, part)),
      )
      const result = { children: [], outputs: [], computing: false, unavailable: true }
      await Promise.all(
        parts.map(async (part) => {
          let data
          try {
            data = await this.once('context:' + b.id + ':' + b.generation + ':' + part, read[part])
          } catch {
            // Optional or unsupported capability. Never forward a gateway error body.
          }
          current()
          if (data) Object.assign(result, data, { unavailable: false })
          onContext?.({ part, data })
        }),
      )
      current()
      return result
    }
    if (action === 'sessionid') {
      check(s?.sid && idOf(s.sid) === b.generation && !s.blocked, '会话已切换或不可用')
      return { sessionId: s.sid }
    }
    if (action === 'models') {
      if (b.id && !s) throw Error('请先刷新会话')
      return { models: await this.models(s?.row.agent || b.agent, s) }
    }
    if (action === 'preview' || action === 'artifacts') {
      check(s, '请选择已有会话')
      if (b.generation) check(s.sid && b.generation === idOf(s.sid), '会话已切换，请重新打开')
      // The client can select a displayed message, never supply a gateway entry id.
      const source = b.source && this.messageSources.get(JSON.stringify([b.id, s.sid, b.source]))
      if (b.source) check(source, '这条消息的位置已过期，请刷新会话后再打开')
      // A native attachment on this exact message identifies a specific version.
      // readMedia still verifies the selected opaque handle against the live session.
      const attached = source?.media?.filter((file) => file.name === b.path)
      const link = attached?.length === 1 ? attached[0].path : mediaLink(b.path) || b.path
      const edge = this.mediaPages.get(JSON.stringify([b.id, s.sid, link]))
      const result =
        action === 'artifacts'
          ? { files: await artifacts(this.client, s) }
          : /^deck-(media|artifact):[a-f0-9]{32}$/.test(link)
            ? await readMedia(
                this.client,
                s,
                link,
                () =>
                  this.once('attachment:' + JSON.stringify([s.key, s.sid, edge]), async () => {
                    const page = await rpc('chat.history', {
                      sessionKey: s.key,
                      agentId: s.row.agent,
                      ...edge,
                      limit: 100,
                      toolResultMaxChars: 24000,
                      maxBytes: 500000,
                    })
                    const sid = page.sessionInfo?.sessionId || page.sessionId
                    check(!s.sid || !sid || sid === s.sid, '会话已切换，请重新打开')
                    return page
                  }),
                b.thumbnail === true,
              )
            : await resolvePreview(
                this.library,
                this.client,
                s,
                this.profiles.get(s.row.agent)?.workspace,
                b,
                source,
              )
      check(this.sessions.get(b.id)?.sid === s.sid, '会话已切换，请重新打开')
      return attached?.length === 1 ? { ...result, attachment: true } : result
    }
    if (action === 'versions') {
      check(s?.sid && b.generation === idOf(s.sid) && b.agent === s.row.agent, '会话已切换，请重新打开')
      const versions = await this.paths.versions(s, rpc)
      check(this.sessions.get(b.id)?.sid === s.sid, '会话已切换，请重新打开')
      return { versions: versions.map(({ leaf, ...v }) => v) }
    }
    if (action === 'history') {
      check(s, '找不到会话，请刷新列表')
      if (b.generation) check(s.sid && b.generation === idOf(s.sid), '会话已切换，请重新打开')
      if (b.export || b.metrics)
        check(!s.blocked && s.sid && b.generation === idOf(s.sid), '会话已切换或不可用')
      if (!b.brief && !b.export && !b.metrics) void this.watch(s)
      if (b.cursor !== undefined)
        check(typeof b.cursor === 'string' && b.cursor.length > 0 && b.cursor.length <= 8192, '翻页位置无效')
      if (b.offset !== undefined)
        check(Number.isSafeInteger(b.offset) && b.offset > 0 && b.offset <= 10000000, '翻页位置无效')
      const edge = b.cursor ? { cursor: b.cursor } : b.offset ? { offset: b.offset } : undefined
      const h = await rpc('chat.history', {
        sessionKey: s.key,
        ...(s.row.agent ? { agentId: s.row.agent } : {}),
        ...edge,
        limit: b.brief ? 14 : 100,
        toolResultMaxChars: b.brief || b.metrics ? 1 : 24000,
        maxBytes: b.brief ? 42000 : 500000,
      })
      check(this.sessions.get(b.id)?.sid === s.sid, '会话已切换，请重新打开')
      const responseId = h.sessionInfo?.sessionId || h.sessionId
      check(!s.sid || !responseId || s.sid === responseId, '会话已切换，请重新打开')
      const older =
        b.brief || (!h.olderCursor && !h.hasMore)
          ? undefined
          : h.olderCursor && h.olderCursor !== b.cursor
            ? { cursor: h.olderCursor }
            : h.olderCursor
              ? undefined
              : Number.isSafeInteger(h.nextOffset) && h.nextOffset > (b.offset || 0)
                ? { offset: h.nextOffset }
                : !b.cursor && h.nextOffset == null && h.messages?.length
                  ? { offset: (b.offset || 0) + h.messages.length }
                  : undefined
      check(h.kind !== 'reset' && !(edge && h.windowReset), '会话历史已变化，请重新打开')
      if (b.metrics) {
        const messages = messagesOf(h.messages || [], false, false)
          .filter((m) => m.usage !== undefined || m.tool)
          .map(({ usage, tool, seq }) => ({
            usage,
            seq,
            ...(tool
              ? {
                  tool: { name: tool.name, id: tool.id, phase: tool.phase, skill: tool.skill, mcp: tool.mcp },
                }
              : {}),
          }))
        return { messages, older }
      }
      const level =
        h.sessionInfo?.reasoningLevel ?? h.reasoningLevel ?? s.reasoning ?? h.sessionInfo?.reasoningDefault
      const link =
        this.changePath &&
        s.sid &&
        !b.brief &&
        !b.export &&
        !this.readonly &&
        !s.row.readOnly &&
        !s.background
          ? this.paths.link(s, h, edge)
          : undefined
      const locate = (message, files) => {
        const entryId = message.__openclaw?.id
        if (!s.sid || b.brief || typeof entryId !== 'string' || !entryId || entryId.length > 512) return
        const ref = idOf(JSON.stringify([s.key, s.sid, entryId]))
        const key = JSON.stringify([b.id, s.sid, ref])
        this.messageSources.delete(key)
        const media = files
          .filter((f) => /^deck-(media|artifact):/.test(f.path))
          .map(({ name, path }) => ({ name, path }))
        this.messageSources.set(key, {
          entryId,
          edge,
          seq: message.__openclaw.seq,
          ...(media.length ? { media } : {}),
        })
        if (this.messageSources.size > 8192)
          this.messageSources.delete(this.messageSources.keys().next().value)
        return ref
      }
      if (b.export) {
        check(!(h.hasMore || h.olderCursor) || older, '历史翻页位置无效，未导出')
        const messages = messagesOf(h.messages || [], false, false)
          .filter((m) => !m.tool && ['assistant', 'user'].includes(m.role))
          .map(({ role, time, text, files }) => ({ role, time, text, names: files?.map((f) => f.name) }))
        return { messages, older }
      }
      const messages = messagesOf(h.messages || [], b.brief, level !== 'off', link, locate)
      if (s.sid && !b.brief)
        for (const m of messages) {
          for (const f of m.files || m.tool?.files || []) {
            if (!/^deck-(media|artifact):/.test(f.path)) continue
            const key = JSON.stringify([b.id, s.sid, f.path])
            this.mediaPages.delete(key)
            if (edge) this.mediaPages.set(key, edge)
            if (this.mediaPages.size > 512) this.mediaPages.delete(this.mediaPages.keys().next().value)
          }
        }
      return { messages, ...(older ? { older } : {}) }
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
    if (action === 'approvals') return this.approvals.handle(this, b)
    check(
      [
        'create',
        'send',
        'relay',
        'abort',
        'toggle',
        'run',
        'compact',
        'permission',
        'group',
        'rename',
        'archive',
        'delete',
        'rewind',
        'restore',
      ].includes(action),
      '不支持的操作',
    )
    check(typeof b.requestId === 'string' && /^[a-f0-9-]{36}$/.test(b.requestId))
    const resting =
      action === 'create'
        ? isEngineer(b.agent)
        : action === 'run' || action === 'toggle'
          ? isEngineer(job?.effectiveAgentId || job?.agentId)
          : action !== 'abort' &&
            (isEngineer(s?.row.agent) ||
              (action === 'relay' && (isEngineer(b.target) || isEngineer(b.agent))))
    check(!resting, 'Clawdex 待机中，请选择 Ken 执行开发任务')
    const k = action + b.requestId
    for (const [id, v] of this.recent) if (Date.now() - v.time > 300000) this.recent.delete(id)
    const previous = this.recent.get(k)
    if (previous?.replayed) throw Error('回退已执行，请核对会话版本')
    if (previous) return previous.result
    const result = this.mutate(action, b, s, job, rpc).catch((error) => {
      if (action === 'send' || action === 'create') this.recent.delete(k)
      throw error
    })
    this.recent.set(k, { result, time: Date.now() })
    if (action === 'rewind') {
      // A rewind response may contain the whole editor and base64 files.
      // Keep concurrent request deduplication without retaining those bytes.
      result.then(
        () => {
          if (this.recent.get(k)?.result === result) this.recent.set(k, { time: Date.now(), replayed: true })
        },
        () => {},
      )
    }
    return result
  }
  async manageSession(action, b, s, rpc) {
    check(
      s?.sid && idOf(s.sid) === b.generation && !s.blocked && !s.immutable && b.confirm === true,
      '请确认当前可操作的会话',
    )
    const current = () => {
      const latest = this.sessions.get(b.id)
      check(latest?.sid === s.sid && !latest.blocked && !latest.immutable, '会话已切换，请重新打开')
      check(
        !latest.run &&
          latest.row.status !== 'running' &&
          !latest.row.permissionPending &&
          !Array.from(this.sending.values()).includes(b.id),
        '请等当前操作结束',
      )
    }
    current()
    check(!this.editingHistory.has(b.id), '正在调整会话记录，请稍后再试')
    this.editingHistory.add(b.id)
    try {
      const target = { key: s.key, expectedSessionId: s.sid }
      if (action === 'rename') {
        check(
          !s.row.readOnly &&
            typeof b.name === 'string' &&
            b.name &&
            b.name === clean(b.name, 140) &&
            !/[\r\n\t]/.test(b.name),
          '无效会话名',
        )
        const changed = await rpc('sessions.patch', { ...target, label: b.name })
        check(changed?.ok === true && (!changed?.entry || changed.entry.label === b.name), '网关未确认重命名')
        current()
        if (this.sessions.get(b.id) === s) s.row.title = b.name
      } else {
        check(!s.row.main && !s.background && (!s.row.readOnly || s.row.archived), '无法操作此会话')
        const archived = action === 'delete' ? true : b.archived
        check(typeof archived === 'boolean' && b.previous === !!s.row.archived, '归档状态已变更，请刷新')
        // Deletion is restricted to the gateway’s archived-only write scope.
        if (archived !== b.previous) {
          const changed = await rpc('sessions.patch', { ...target, archived, expectedArchived: b.previous })
          check(
            changed?.ok === true &&
              (!Object.hasOwn(changed?.entry || {}, 'archived') || !!changed.entry.archived === archived),
            '网关未确认归档状态',
          )
          current()
          if (this.sessions.get(b.id) === s) {
            s.row.archived = archived
            s.row.readOnly = archived
          }
        }
        if (action === 'delete') {
          try {
            current()
            const removed = await rpc('sessions.delete', {
              ...target,
              archivedOnly: true,
              deleteTranscript: true,
            })
            check(removed?.deleted === true, '网关未确认删除')

            if (this.sessions.get(b.id)?.sid === s.sid) this.sessions.delete(b.id)
          } catch {
            this.sessionChange(b.id, s.row.agent)
            throw Error('删除未确认，请刷新并检查已归档会话')
          }
        }
      }
    } finally {
      this.editingHistory.delete(b.id)
    }
  }
  async mutate(action, b, s, job, rpc) {
    let order
    const meta = {
      action,
      target: clean(action === 'relay' ? b.agent + ' → ' + b.target : b.id || b.agent, 70),
      requestId: b.requestId,
    }
    this.audit({ ...meta, result: 'requested' })
    try {
      let result = { ok: true }
      if (action === 'rewind' || action === 'restore') {
        check(s?.sid && idOf(s.sid) === b.generation, '会话已切换，请重新打开')
        result = { ...result, ...(await this.paths.apply(this, action, s, b, rpc)) }
      } else if (['rename', 'archive', 'delete'].includes(action)) {
        await this.manageSession(action, b, s, rpc)
        result.agent = s.row.agent
      } else if (action === 'group') {
        check(
          s?.sid &&
            idOf(s.sid) === b.generation &&
            !s.row.readOnly &&
            !s.blocked &&
            !this.editingHistory.has(b.id) &&
            b.confirm === true,
          '请确认当前可写会话',
        )
        check(
          typeof b.group === 'string' && b.group === clean(b.group, 256) && !/[\r\n\t]/.test(b.group),
          '无效分组名',
        )
        check(b.previous === (s.row.group || ''), '分组有变化，请刷新后再试')
        const updated = await rpc('sessions.patch', {
          key: s.key,
          expectedSessionId: s.sid,
          expectedCategory: b.previous || null,
          category: b.group || null,
        })
        check(
          updated?.ok !== false && (!updated?.entry || (updated.entry.category ?? '') === b.group),
          '网关未确认分组',
        )
        check(this.sessions.get(b.id)?.sid === s.sid, '会话已切换，请重新打开')
        s.row.group = b.group
      } else if (action === 'permission') {
        check(
          s?.sid && idOf(s.sid) === b.generation && !s.row.readOnly && b.confirm === true,
          '请确认可写会话和所属角色',
        )
        check(
          !s.run &&
            s.row.status !== 'running' &&
            !s.row.permissionPending &&
            !this.editingHistory.has(b.id) &&
            !Array.from(this.sending.values()).includes(b.id),
          '请等当前操作结束',
        )
        const mode = permission(b.permission)
        check((s.row.permission ?? null) === b.previous, '权限已变更，请刷新后重试')
        const change = mode === 'full' && this.fullAccess ? this.fullAccess : rpc
        const changed = await change('sessions.patch', {
          key: s.key,
          expectedSessionId: s.sid,
          expectedPermissionMode: b.previous,
          permissionMode: mode,
        })
        check(this.sessions.get(b.id)?.sid === s.sid, '会话已切换，请重新打开')
        check(
          changed?.ok !== false && (!changed?.entry || (changed.entry.permissionMode ?? null) === mode),
          '网关未确认权限变更，请刷新',
        )
        s.row.permission = mode
        result.permission = mode
      } else if (action === 'create') {
        check(this.agents.has(b.agent), '请选择已配置的智能体')
        const chosen = await this.preference(b)
        const sibling = b.sibling && this.sessions.get(b.sibling)
        if (b.sibling)
          check(
            !b.parent &&
              b.confirm === true &&
              sibling?.sid &&
              idOf(sibling.sid) === b.siblingGeneration &&
              !this.editingHistory.has(b.sibling) &&
              sibling.row.agent === b.agent &&
              !sibling.blocked &&
              !sibling.row.readOnly &&
              b.group === (sibling.row.group || ''),
            '来源会话或分组已变更',
          )
        const parent = b.parent && this.sessions.get(b.parent)
        if (b.parent)
          check(
            parent?.sid &&
              idOf(parent.sid) === b.parentGeneration &&
              !this.editingHistory.has(b.parent) &&
              parent.row.agent === b.agent &&
              !parent.row.readOnly &&
              !parent.blocked,
            '父会话已变更或不可用',
          )
        if (b.permission != null) check(b.confirm === true, '请确认新会话权限')
        const mode = parent ? permission(parent.row.permission ?? null) : permission(b.permission ?? null)
        if (parent)
          check(
            b.confirm === true && b.parentPermission === mode && !parent.row.permissionPending,
            '请核对父会话权限',
          )
        const create = mode === 'full' && this.fullAccess ? this.fullAccess : rpc
        const r = await create('sessions.create', {
          agentId: b.agent,
          idempotencyKey: b.requestId,
          ...chosen,
          ...(sibling?.row.group ? { category: sibling.row.group } : {}),
          ...(parent
            ? { parentSessionKey: parent.key, ...(parent.row.group ? { category: parent.row.group } : {}) }
            : {}),
          ...(mode ? { permissionMode: mode } : {}),
        })
        result.permission = mode
        check(r.key, '网关未返回会话标识')
        const id = idOf(r.key)
        this.sessions.set(id, {
          key: r.key,
          sid: r.sessionId,
          row: {
            id,
            agent: b.agent,
            group: parent?.row.group || sibling?.row.group || '',
            permission: mode,
            ...(r.entry ? levelInfo(r.entry) : this.profiles.get(b.agent)),
          },
        })
        result.id = id
        if (r.sessionId) result.generation = idOf(r.sessionId)
      } else if (action === 'send' || action === 'relay') {
        check(!this.editingHistory.has(b.id), '正在调整会话记录，请稍后再发送')
        this.sending.set(b.requestId, b.id)
        if (b.queueMode !== undefined) check(action === 'send' && b.queueMode === 'steer', '不支持的发送方式')
        const uploads = action === 'send' ? prepareUploads(b.attachments) : undefined
        if (b.generation) check(s?.sid && idOf(s.sid) === b.generation, '会话已切换，请重新打开')
        const original = b
        if (action === 'relay') b = { ...b, model: '', thinking: '', text: await prepareRelay(this, b, s) }
        check(s && !s.row.readOnly, '该会话不可写')
        check(
          typeof b.text === 'string' && b.text.trim() && b.text.length <= 32000,
          '指令长度需为 1 到 32000 字符',
        )
        const chosen = await this.preference(b, s)
        if (chosen.model) {
          check(!s.run && s.row.status !== 'running', '请在运行结束后切换模型')
          await rpc('sessions.patch', {
            key: s.key,
            expectedSessionId: s.sid,
            model: chosen.model,
            thinkingLevel: chosen.thinkingLevel || null,
          })
          this.catalogs.delete(s.key)
          this.sessionChange(b.id)
        }
        await this.watch(s)
        check(!this.editingHistory.has(b.id), '正在调整会话记录，请稍后再发送')
        if (b.generation) check(this.sessions.get(b.id)?.sid === s.sid, '会话已切换，请重新打开')
        const previous = s.run || (this.runs.get(b.activeRun) === b.id ? b.activeRun : undefined)
        const steering = !!b.queueMode && !!(previous || s.row.status === 'running' || b.busy)
        order = this.orders.begin(action, original, s)
        this.runs.set(b.requestId, b.id)
        if (this.runs.size > 200) this.runs.delete(this.runs.keys().next().value)
        const r = await rpc('chat.send', {
          ...(chosen.thinkingLevel ? { thinking: chosen.thinkingLevel } : {}),
          sessionKey: s.key,
          expectedSessionId: s.sid,
          message: b.text.trim(),
          ...(b.queueMode ? { queueMode: b.queueMode } : {}),
          ...(uploads?.length ? { attachments: uploads } : {}),
          deliver: false,
          idempotencyKey: b.requestId,
        })
        check(!['rejected', 'error', 'failed'].includes(r.status), '网关未接受消息，请核对后重试')
        result.queued = r.status === 'queued'
        const actual = r.runId || b.requestId
        result.followUp = steering && (r.status !== 'started' || !!previous)
        result.run = actual
        if (steering && previous && !result.queued && !order.endedAt) {
          const chain = this.turn(b.id, previous) || {
            primary: previous,
            sid: s.sid,
            current: previous,
            ids: new Set([previous]),
          }
          if (actual !== previous || chain.ids.size > 1) {
            if (r.status === 'started' || r.status === 'in_flight') chain.current = actual
            chain.ids.add(actual)
            if (chain.ids.size > 128)
              for (const run of chain.ids)
                if (run !== chain.primary && run !== chain.current) {
                  chain.ids.delete(run)
                  break
                }
            this.steered.set(b.id, chain)
            if (this.steered.size > 100) this.steered.delete(this.steered.keys().next().value)
            result.run = chain.primary
          }
        }
        Object.assign(meta, this.orders.accepted(order, result.run, b.text))
        result.ref = order.ref
        if (result.run !== b.requestId) this.runs.delete(b.requestId)
        if (['accepted', 'active'].includes(order.state)) {
          if (!result.followUp) {
            s.finished = false
            s.run = result.run
          }
          this.runs.set(actual, b.id)
          this.runs.set(result.run, b.id)
        }
      } else if (action === 'compact') {
        check(
          this.compactSession &&
            s?.sid &&
            s.row.agent === b.agent &&
            !s.row.readOnly &&
            !s.background &&
            b.confirm === true,
          '请确认可写会话和所属角色',
        )
        check(
          !Array.from(this.sending.values()).includes(b.id) &&
            !s.run &&
            // The matching final can arrive before the list refresh. Still verify idle below.
            (s.row.status !== 'running' || s.finished) &&
            !this.editingHistory.has(b.id),
          '会话忙碌，请等待当前任务结束',
        )
        this.editingHistory.add(b.id)
        try {
          // Check a fresh gateway entry before calling the management method.
          const page = await rpc('sessions.list', {
            agentId: s.row.agent,
            limit: 100,
            offset: 0,
            sortBy: 'updatedAt',
          })
          const fresh = page.sessions.find((row) => row.key === s.key)
          check(
            fresh?.sessionId === s.sid &&
              this.sessions.get(b.id)?.sid === s.sid &&
              !fresh.archived &&
              !fresh.sendDisabledReason &&
              !fresh.isBackground,
            '会话已切换或不在近期列表，请刷新后核对',
          )
          check(
            !fresh.hasActiveRun &&
              !fresh.activeRunIds?.length &&
              fresh.status !== 'running' &&
              !this.sessions.get(b.id)?.run,
            '会话忙碌，请等待当前任务结束',
          )
          const r = await this.compactSession(s.key)
          result.compacted = r.compacted === true
          result.pending = r.result?.details?.pending === true
          if (!result.compacted && !result.pending)
            result.reason = clean(r.reason, 160) || '当前上下文无需压缩'
          if (r.ok === false && !result.pending) throw Error(result.reason || '网关未完成压缩')
        } finally {
          this.editingHistory.delete(b.id)
        }
      } else if (action === 'abort') {
        check(s && b.confirm === true, '需要确认停止')
        const chain = this.turn(b.id, b.run || s.run)
        check(!s.run || !b.run || b.run === s.run || chain?.ids.has(s.run), '运行已变更，请刷新会话后再操作')
        const runId = chain?.current || b.run || s.run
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
      if (action === 'run' || action === 'toggle') this.emit('change', { jobs: true })
      else {
        const id = result.id || b.id
        result.agent = result.agent || this.sessions.get(id)?.row.agent || b.agent
        this.sessionChange(id, result.agent)
      }
      return result
    } catch (error) {
      if (order && order.state === 'sending') {
        order.state = 'unknown'
        order.error = safeError(error)
        this.sessionChange(b.id)
      }
      this.audit({ ...meta, result: 'failed' })
      throw error
    } finally {
      if (action === 'send' || action === 'relay') this.sending.delete(b.requestId)
    }
  }
}
