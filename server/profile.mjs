import { createHash } from 'node:crypto'
import { basename, isAbsolute } from 'node:path'

const text = (v, n = 240) =>
  typeof v === 'string'
    ? v
        .replace(/[\u0000-\u001f]/g, ' ')
        .trim()
        .slice(0, n)
    : ''
const requireAgent = (board, id) => {
  if (typeof id !== 'string' || !board.agents.has(id)) throw Error('网关没有提供该智能体')
}
const guidable = (n) => typeof n === 'string' && /^[\p{L}\p{N} _-]{1,90}\.md$/iu.test(n)
async function guides(board, agent) {
  const res = await board.once('guides:' + agent, () =>
    board.client.request('agents.files.list', { agentId: agent }),
  )
  if (res.agentId && res.agentId !== agent) throw Error('档案归属不匹配')
  return (res.files || [])
    .filter((f) => guidable(f.name))
    .map((f) => ({ name: f.name, size: f.size, updated: f.updatedAtMs, missing: !!f.missing }))
}
export async function arsenal(board, agent, id, live = false) {
  const s = board.sessions.get(id)
  if (!s || s.row.agent !== agent) throw Error('请选择该智能体的会话')
  const load = () => board.client.request('tools.effective', { sessionKey: s.key })
  const r = live ? await load() : await board.once('inventory:' + id + ':' + s.sid, load)
  if (r.agentId && r.agentId !== agent) throw Error('能力归属不匹配')
  const access = new Map((r.toolAccess?.tools || []).map((t) => [t.id, t.status]))
  const tools = (r.groups || []).flatMap((g) =>
    (g.tools || []).map((t) => {
      const mcp = t.source === 'mcp' || g.source === 'mcp' || g.id === 'mcp' || !!t.mcpServer
      const source = mcp ? 'mcp' : t.source === 'plugin' || g.id === 'plugin' ? 'plugin' : 'core'
      return {
        id: text(t.id, 180),
        name: text(t.label || t.mcpToolName || t.id, 150),
        description: text(t.description, mcp ? 4000 : 440),
        source,
        provider: text((mcp && t.mcpServer) || t.pluginId || g.label, 100),
        enabled: !t.deniedBySession && !['excluded', 'unavailable'].includes(access.get(t.id)),
      }
    }),
  )
  // Only surface known discovery states, never raw server diagnostics or connection parameters.
  const signals = new Set()
  for (const n of r.notices || []) {
    if (n.id === 'mcp-not-yet-listed') signals.add('listing')
    if (n.id === 'mcp-not-yet-connected') signals.add('offline')
    if (n.id === 'mcp-stale-catalog') signals.add('stale')
    if (n.id?.startsWith('mcp-server-diagnostic:')) signals.add('partial')
  }
  const relay = !!(
    s.sid &&
    !s.row.readOnly &&
    !s.background &&
    s.comm !== 'never' &&
    tools.some((t) => t.enabled && t.id === 'sessions_send' && t.source === 'core')
  )
  // Some gateways supply separate base and session MCP groups after the local tool list.
  const local = tools.filter((t) => t.source !== 'mcp')
  const mcp = tools.filter((t) => t.source === 'mcp')
  return {
    tools: [...local.slice(0, 1500), ...mcp.slice(0, 1500)],
    relay,
    signals: [...signals],
    truncated: mcp.length > 1500,
  }
}
// Some gateway versions supply totalCount or nextOffset without hasMore.
// Advance by the raw page size, before agent/parent filtering.
export function sessionPaging(data, offset) {
  const end = offset + data.sessions.length
  const more = data.hasMore ?? (data.nextOffset > offset || data.totalCount > end)
  if (!more) return { next: null }
  const next = data.nextOffset ?? end
  return Number.isSafeInteger(next) && next > offset && next < 100000
    ? { next }
    : { next: null, incomplete: true }
}

export async function profile(board, action, b) {
  const agent = b.agent
  requireAgent(board, agent)
  // sessions.groups.list is global. For the tail of a long agent list, project only
  // group names and the next offset without reading transcripts or replacing live rows.
  if (action === 'agentgroups') {
    const offset = b.offset ?? 0
    if (!Number.isSafeInteger(offset) || offset < 0 || offset >= 100000) throw Error('页码无效')
    const archived = b.archived === true
    return board.once(JSON.stringify(['agentgroups', agent, archived, offset]), async () => {
      const data = await board.client.request('sessions.list', {
        agentId: agent,
        offset,
        limit: 500,
        ...(archived ? { archived } : {}),
        sortBy: 'updatedAt',
        includeDerivedTitles: false,
      })
      const names = new Set()
      for (const row of data.sessions) {
        if (!!row.archived !== archived || (row.agentId || row.key?.split(':')[1]) !== agent) continue
        const name = text(row.category, 256)
        if (name) names.add(name)
      }
      return { groups: [...names], ...sessionPaging(data, offset) }
    })
  }
  if (action === 'agentpage') {
    const offset = b.offset ?? 0
    if (!Number.isSafeInteger(offset) || offset < 0 || offset >= 100000) throw Error('页码无效')
    const search = text(b.search, 120)
    const filter = typeof b.filter === 'string' ? b.filter : ''
    const archived = filter === 'archived' || filter.startsWith('archived:')
    const prefix = archived ? 'archived:' : 'group:'
    return board.once(JSON.stringify([agent, offset, search, b.filter]), () =>
      board.sessionPage(offset, {
        agentId: agent,
        ...(search ? { search } : {}),
        ...(filter.startsWith(prefix) ? { group: filter.slice(prefix.length, prefix.length + 256) } : {}),
        ...(b.filter === 'active' ? { activeOnly: true } : {}),
        ...(archived ? { archived } : {}),
        ...(b.filter === 'direct' ? { excludeCron: true, excludeSubagents: true, excludeSystem: true } : {}),
      }),
    )
  }
  if (action === 'guide') {
    const names = await guides(board, agent)
    if (!names.some((n) => n.name === b.name && !n.missing)) throw Error('网关没有提供这份引导文件')
    const r = await board.client.request('agents.files.get', { agentId: agent, name: b.name })
    if ((r.agentId && r.agentId !== agent) || r.file?.name !== b.name || typeof r.file?.content !== 'string')
      throw Error('引导文件不可用')
    const content = r.file.content
    return {
      name: b.name,
      mime: 'text/plain',
      base64: false,
      size: Buffer.byteLength(content),
      content: content.slice(0, 180000),
      truncated: content.length > 180000,
    }
  }
  if (action === 'dossier') return { files: await guides(board, agent) }
  if (action === 'arsenal') {
    const current = () => board.sessions.get(b.id)?.row.generation
    if (b.generation && current() !== b.generation) throw Error('所属会话已切换，请刷新档案')
    const result = await arsenal(board, agent, b.id)
    if (b.generation && current() !== b.generation) throw Error('所属会话已切换，请刷新档案')
    if (b.countOnly === true) return { count: result.tools.filter((t) => t.source === 'mcp').length }
    return result
  }
  if (action === 'skillfile') {
    // The browser only gets an agent-scoped reference. The gateway revalidates
    // that the selected SKILL.md still belongs to this agent on every read.
    if (typeof b.ref !== 'string' || !/^[a-f0-9]{32}$/.test(b.ref)) throw Error('请选择档案中的技能')
    await profile(board, 'skills', { agent })
    const skill = board.skillCache.get(agent)?.manuals.get(b.ref)
    if (!skill) throw Error('该技能已变化，请刷新当前智能体的技能列表。')
    const content = await board.once('skillfile:' + b.ref, async () => {
      const r = await board.client
        .request('skills.files.get', { agentId: agent, path: skill.path })
        .catch(() => {
          throw Error('网关无法读取这份技能说明。请检查技能是否仍安装，或刷新列表重试。')
        })
      if (
        (r.agentId && r.agentId !== agent) ||
        r.path !== skill.path ||
        r.name !== skill.name ||
        typeof r.content !== 'string'
      )
        throw Error('技能归属已变化，请刷新列表后重试。')
      return r.content
    })
    if (b.excerpt === true) {
      const body = content.replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '').trim()
      return { excerpt: (body || content).slice(0, 620) }
    }
    return {
      name: 'SKILL.md',
      mime: 'text/plain',
      base64: false,
      size: Buffer.byteLength(content),
      content: content.slice(0, 480000),
      truncated: content.length > 480000,
    }
  }
  if (action === 'skills') {
    const cached = board.skillCache.get(agent)
    if (!b.fresh && cached && Date.now() - cached.time < 120000) return cached.data
    return board.once('skills:' + agent, async () => {
      const r = await board.client.request('skills.status', { agentId: agent })
      if (r.agentId && r.agentId !== agent) throw Error('技能归属不匹配')
      const manuals = new Map()
      const data = {
        skills: (r.skills || []).slice(0, 1600).map((s) => {
          let manual
          if (
            typeof s.filePath === 'string' &&
            isAbsolute(s.filePath) &&
            basename(s.filePath) === 'SKILL.md' &&
            s.name
          ) {
            manual = createHash('sha256')
              .update(JSON.stringify([agent, s.name, s.filePath]))
              .digest('hex')
              .slice(0, 32)
            manuals.set(manual, { name: s.name, path: s.filePath })
          }
          return {
            manual,
            id: text(s.skillKey || s.name, 140),
            name: text(s.name, 110),
            source: 'skill',
            provider: text(s.source, 100),
            description: text(s.description, 440),
            enabled:
              !!s.eligible &&
              !s.disabled &&
              !s.blockedByAllowlist &&
              !s.blockedByAgentFilter &&
              s.modelVisible !== false,
            reason: s.disabled
              ? '已禁用'
              : s.blockedByAgentFilter || s.blockedByAllowlist
                ? '策略限制'
                : s.platformIncompatible
                  ? '平台不兼容'
                  : !s.eligible
                    ? '依赖未满足'
                    : s.modelVisible === false
                      ? '模型不可见'
                      : '可用',
          }
        }),
      }
      if (board.skillCache.size >= 10) board.skillCache.delete(board.skillCache.keys().next().value)
      board.skillCache.set(agent, { data, manuals, time: Date.now() })
      return data
    })
  }
  throw Error('不支持的操作')
}
export async function prepareRelay(board, b, s) {
  requireAgent(board, b.agent)
  requireAgent(board, b.target)
  if (
    !s ||
    s.row.agent !== b.agent ||
    b.agent === b.target ||
    b.confirm !== true ||
    typeof b.text !== 'string' ||
    !b.text.trim() ||
    b.text.length > 4000
  )
    throw Error('请确认来源、收件智能体和指令')
  if (s.run || s.row.status === 'running') throw Error('来源会话正在执行，请等待或选择其他会话')
  const { relay } = await arsenal(board, b.agent, b.id, true)
  if (!relay) throw Error('此来源会话没有可用的 sessions_send 权限')
  if (board.sessions.get(b.id)?.sid !== s.sid) throw Error('来源会话已切换，请重新确认')
  return [
    '请在当前智能体权限内向以下指定智能体转达一条内部指令，并等待回复。',
    '目标智能体 ID ' + JSON.stringify(b.target),
    '只使用 sessions_send 向目标的主会话发送下方原文。先核对收件人，无法确认目标、被拒绝或超时请直接报告。禁止外部投递、转发历史或改用其他途径。请分别说明投递状态和实际收到的回复。',
    '转达原文 ' + JSON.stringify(b.text.trim()),
  ].join('\n')
}
