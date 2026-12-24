import { createHash } from 'node:crypto'
import { messagesOf } from './conversation.mjs'

const stamp = (value) => createHash('sha256').update(value).digest('hex').slice(0, 32)
const kinds = ['chat', 'field', 'crew', 'deck']
const done = new Set(['final', 'error', 'aborted'])
const valid = /^[0-9a-f]{32}$/
const limit = 100
// Only the index goes to the existing audit log. Text and results stay in RAM.
// After a restart a receipt can be rejoined to its actual user turn on demand.
export class Orders {
  constructor(audit = []) {
    this.rows = new Map()
    for (const entry of audit) {
      if (this.rows.size >= limit) break
      if (
        !['send', 'relay'].includes(entry.action) ||
        entry.result !== 'accepted' ||
        this.rows.has(entry.requestId)
      )
        continue
      const id = entry.session || entry.target
      if (!valid.test(id) || !entry.requestId) continue
      this.rows.set(entry.requestId, {
        ref: entry.requestId,
        id,
        at: entry.started || entry.time,
        agent: entry.sender || '',
        to: entry.to,
        kind: entry.kind || 'chat',
        state: 'accepted',
        signature: entry.signature,
        sessionMark: entry.sessionMark,
      })
    }
  }
  begin(action, b, s) {
    const row = {
      ref: b.requestId,
      id: b.id,
      run: b.requestId,
      at: Date.now(),
      agent: s.row.agent,
      kind: action === 'relay' ? 'relay' : kinds.includes(b.kind) ? b.kind : 'chat',
      to: action === 'relay' ? b.target : undefined,
      text: b.text.trim(),
      state: 'sending',
      sessionMark: s.sid ? stamp(s.sid) : undefined,
    }
    this.rows.delete(row.ref)
    this.rows = new Map([[row.ref, row], ...Array.from(this.rows).slice(0, limit - 1)])
    return row
  }
  accepted(row, run, message) {
    row.run = run
    if (row.state === 'sending') {
      // The final event can precede chat.send's response. Until now this
      // receipt was indexed by request id, not the shared run id.
      const prior = Array.from(this.rows.values()).find(
        (r) =>
          r !== row &&
          r.endedAt &&
          r.run === run &&
          r.id === row.id &&
          r.agent === row.agent &&
          r.sessionMark === row.sessionMark,
      )
      if (prior) {
        row.state = prior.state
        row.endedAt = prior.endedAt
        row.answer = prior.answer
        row.error = prior.error
      } else row.state = 'accepted'
    }
    row.signature = stamp(row.ref + '\n' + message.trim())
    return {
      session: row.id,
      sender: row.agent,
      to: row.to,
      started: row.at,
      kind: row.kind,
      sessionMark: row.sessionMark,
      signature: row.signature,
    }
  }
  byRun(id, run) {
    if (!run) return
    const row = this.rows.get(run) || Array.from(this.rows.values()).find((r) => r.run === run)
    return row?.id === id ? row : undefined
  }
  tool(id, run, tool) {
    const row = this.byRun(id, run)
    if (!row || done.has(row.state) || row.endedAt) return
    row.state = 'active'
    row.tools ??= new Map()
    row.tools.set(tool.id, { name: tool.name, phase: tool.phase })
    if (row.tools.size > 200) row.tools.delete(row.tools.keys().next().value)
  }
  event(id, run, state, answer, error) {
    if (!run) return
    // A steer can return the original run id. Settle every receipt for that run.
    if (!done.has(state)) {
      const row = this.byRun(id, run)
      if (row && state === 'delta' && !row.endedAt && !done.has(row.state)) row.state = 'active'
      return
    }
    for (const row of this.rows.values()) {
      if (row.id !== id || row.run !== run || done.has(row.state)) continue
      row.endedAt ??= Date.now()
      row.state = state
      if (answer) row.answer = answer.slice(0, 60000)
      if (error) row.error = error
    }
  }
  search(query) {
    if (typeof query !== 'string' || !query.trim() || query.length > 32000) return []
    const needle = query.trim().toLowerCase()
    return Array.from(this.rows.values())
      .filter((r) => r.text?.length > 360 && r.text.toLowerCase().includes(needle))
      .map((r) => r.ref)
  }
  // Use the original prompt of the newest run, not a short steering note.
  // Never reuse a receipt for a different incarnation of a session key.
  titles() {
    const titles = new Map()
    for (const row of this.rows.values()) {
      if (!row.signature || !row.sessionMark || !row.text || !row.agent || !row.run) continue
      const key = row.id + ':' + row.sessionMark + ':' + row.agent
      const latest = titles.get(key)
      if (!latest || latest.run === row.run) titles.set(key, { run: row.run, text: row.text.slice(0, 100) })
    }
    return titles
  }
  list(board) {
    return Array.from(this.rows.values(), (row) => {
      const { id, ref, at, to, kind, run, state, text } = row
      const s = board.sessions.get(id)
      let label = state
      if (state === 'final' && row.answer) label = 'replied'
      if (['accepted', 'active'].includes(state) && run) {
        if (s?.run === run && s.row.status === 'running') label = 'active'
        else if (s?.row.status !== 'running' && Date.now() - at > 60000) label = 'unknown'
      }
      return {
        id,
        ref,
        at,
        kind,
        to,
        run,
        agent: row.agent || s?.row.agent || '',
        generation: row.sessionMark,
        state: label,
        endedAt: row.endedAt,
        toolCount: row.tools?.size,
        currentTool:
          !row.endedAt && row.tools
            ? Array.from(row.tools.values())
                .reverse()
                .find((t) => t.phase === 'running')?.name
            : undefined,
        text: text?.slice(0, 360),
        long: text?.length > 360,
        title: s?.row.title,
      }
    })
  }
  async find(board, row) {
    let s = board.sessions.get(row.id)
    if (!s) {
      const params = row.agent ? { agentId: row.agent } : {}
      for (let offset = 0, i = 0; i < 10; i++) {
        const page = await board.once('ordersPage:' + row.agent + ':' + offset, () =>
          board.sessionPage(offset, params),
        )
        s = board.sessions.get(row.id)
        if (s || page.next == null || page.next <= offset) break
        offset = page.next
      }
    }
    if (!s || (row.agent && s.row.agent !== row.agent)) throw Error('未找到原会话，可能已归档或移除。')
    if (row.sessionMark && (!s.sid || stamp(s.sid) !== row.sessionMark))
      throw Error('原会话已重置，已停止自动定位。')
    return s
  }
  async detail(board, ref) {
    const row = this.rows.get(ref)
    if (!row) throw Error('这条指令不在最近记录中。')
    const result = () => ({ text: row.text, state: row.state, answer: row.answer, error: row.error })
    let s
    try {
      s = await this.find(board, row)
    } catch (e) {
      return { ...result(), notice: e.message }
    }
    row.agent = s.row.agent
    const session = {
      ...s.row,
      id: row.id,
      agent: row.agent,
      title: s.row.title || row.text?.slice(0, 48) || '原会话',
      model: s.row.model || '',
      updated: s.row.updated || row.at,
      status: s.row.status || '',
      readOnly: s.row.readOnly,
      levels: s.row.levels,
      modelId: s.row.modelId,
      locked: s.row.locked,
      thinking: s.row.thinking,
    }
    let history
    try {
      history = []
      const seen = new Set()
      let edge = {}
      for (let page = 0; page <= 8; page++) {
        const key = JSON.stringify([row.id, s.sid, edge])
        if (seen.has(key)) break
        seen.add(key)
        const h = await board.once('orderHistory:' + key, () =>
          board.client.request('chat.history', {
            sessionKey: s.key,
            limit: 100,
            toolResultMaxChars: 1,
            maxBytes: 500000,
            ...edge,
          }),
        )
        const sid = h.sessionInfo?.sessionId || h.sessionId
        if (board.sessions.get(row.id)?.sid !== s.sid || (s.sid && sid && sid !== s.sid))
          throw Error('原会话已切换')
        const chunk = messagesOf(h.messages || [], true)
        history.unshift(...chunk)
        if (
          chunk.some(
            (m) =>
              m.role === 'user' &&
              m.time <= row.at + 120000 &&
              (m.time < row.at - 120000 ||
                (row.signature
                  ? stamp(ref + '\n' + m.text.trim()) === row.signature
                  : row.text
                    ? m.text.trim() === row.text
                    : Math.abs(m.time - row.at) < 6000)),
          )
        )
          break
        if (h.olderCursor) edge = { cursor: h.olderCursor }
        else if (h.hasMore && h.messages?.length)
          edge = { offset: h.nextOffset ?? (edge.offset || 0) + h.messages.length }
        else break
      }
    } catch {
      return { ...result(), session, notice: '暂时无法读取原会话，可稍后重试。' }
    }
    const matches = history
      .map((m, i) => ({ m, i }))
      .filter(
        ({ m }) =>
          m.role === 'user' &&
          (row.signature
            ? stamp(ref + '\n' + m.text.trim()) === row.signature
            : row.text
              ? m.text.trim() === row.text
              : Math.abs(m.time - row.at) < 6000),
      )
    let matched = matches.length === 1 ? matches[0] : undefined
    if (matches.length > 1 && row.signature) {
      const near = matches.filter(({ m }) => Math.abs(m.time - row.at) < 6000)
      if (near.length === 1) matched = near[0]
    }
    // An older occurrence of the same words may already have rolled out of the history window.
    if (matched && typeof matched.m.time === 'number' && Math.abs(matched.m.time - row.at) > 120000)
      matched = undefined
    if (!matched) return { ...result(), session, notice: '最近记录中未能唯一定位这一轮，可打开原会话核对。' }
    const { m, i } = matched
    const notice = !row.signature ? '此旧版记录按会话与时间匹配，请核对原文。' : undefined
    if (!row.text) {
      if (row.kind === 'relay') {
        const raw = m.text.split('\n').at(-1)
        if (raw?.startsWith('转达原文 ')) {
          try {
            const v = JSON.parse(raw.slice(5))
            if (typeof v === 'string') row.text = v
          } catch {}
        }
      } else row.text = m.text
    }
    let reply
    for (const next of history.slice(i + 1)) {
      if (next.role === 'user') break
      if (next.role === 'assistant' && next.text) reply = next.text
    }
    const running = s.row.status === 'running' && (!s.run || s.run === row.run)
    const settled = !running && (s.row.status === 'done' || !s.run || s.run !== row.run)
    if (reply && !row.answer && (row.state === 'final' || settled)) {
      row.answer = reply
      if (!done.has(row.state) && settled) {
        row.state = 'replied'
        if (row.run) row.endedAt ??= Date.now()
      }
    }
    return { ...result(), session, notice, turn: { time: m.time, text: m.text } }
  }
}
