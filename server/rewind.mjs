import { createHash } from 'node:crypto'
import { checkFiles, formats } from './formats.mjs'

// A browser gets only scoped references. Never accept a raw session key,
// transcript entry id, or admin method name from a request.
const ref = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32)
const valid = (id) => typeof id === 'string' && id.trim() && id.length <= 512
const target = (s) => ({ sessionKey: s.key, agentId: s.row.agent })
const changed = '对话内容已变化，请刷新后重新选择回退位置'
const busy = '会话忙碌，请等待当前任务和排队消息结束'
const tipOf = (page) => page.messages?.at(-1)?.__openclaw?.id
const entryOf = (m) => m?.role === 'user' && m.__openclaw?.id

export class TranscriptPaths {
  // Retain bounded page locators, not text or files. Re-read the selected
  // page before committing so even an older-page action must still be valid.
  pages = new Map()
  link(s, page, edge) {
    const tip = tipOf(page)
    return (message) => {
      const entry = entryOf(message)
      if (!valid(entry)) return
      const key = ref(s.key, s.sid, entry, edge, tip)
      this.pages.delete(key)
      this.pages.set(key, { edge, tip })
      if (this.pages.size > 4096) this.pages.delete(this.pages.keys().next().value)
      return key
    }
  }
  async versions(s, rpc) {
    const { branches } = await rpc('sessions.branches.list', target(s))
    if (!Array.isArray(branches)) throw Error('网关未提供会话版本')
    const active = branches.find((v) => v.active)?.leafEntryId
    return branches
      .filter((v) => valid(v.leafEntryId))
      .map((v) => ({
        ref: ref(s.key, s.sid, active, v.leafEntryId),
        leaf: v.leafEntryId,
        active: v.active === true,
        title: typeof v.headline === 'string' ? v.headline.trim().slice(0, 170) : '',
        count: v.messageCount,
        time: Date.parse(v.updatedAt) || 0,
      }))
  }
  async apply(board, action, s, b, rpc) {
    const check = () => {
      const current = board.sessions.get(b.id)
      if (
        !s?.sid ||
        current?.sid !== s.sid ||
        s.row.agent !== b.agent ||
        s.row.readOnly ||
        current.row.readOnly ||
        current.background ||
        s.background ||
        !board.online
      )
        throw Error('会话已切换或不可写，请重新打开')
      if (
        current.run ||
        (current.row.status === 'running' && !current.finished) ||
        Array.from(board.sending.values()).includes(b.id)
      )
        throw Error(busy)
    }
    check()
    if (!board.changePath || b.confirm !== true || typeof b.ref !== 'string' || !/^[a-f0-9]{32}$/.test(b.ref))
      throw Error('请确认会话版本和目标消息')
    if (board.editingHistory.has(b.id)) throw Error(busy)
    board.editingHistory.add(b.id)
    try {
      // Check the gateway's current identity and availability, including
      // sessions opened from search or an older page.
      const list = await rpc('sessions.list', { agentId: s.row.agent, search: s.key, offset: 0, limit: 100 })
      const fresh = list.sessions.find((v) => v.key === s.key)
      if (
        !fresh ||
        fresh.sessionId !== s.sid ||
        (fresh.agentId && fresh.agentId !== s.row.agent) ||
        fresh.archived ||
        fresh.isBackground ||
        fresh.sendDisabledReason
      )
        throw Error('会话已切换或不可写，请刷新后核对')
      if (fresh.status === 'running' || fresh.hasActiveRun || fresh.activeRunIds?.length) throw Error(busy)
      let entry
      const locator = action === 'rewind' ? this.pages.get(b.ref) : {}
      if (!locator) throw Error(changed)
      const { edge, tip } = locator
      const page = await rpc('chat.history', {
        ...target(s),
        ...edge,
        limit: action === 'rewind' ? 100 : 1,
        maxBytes: 500000,
        toolResultMaxChars: 24000,
      })
      const sid = page.sessionInfo?.sessionId || page.sessionId
      if ((sid && sid !== s.sid) || page.kind === 'reset' || page.windowReset) throw Error(changed)
      if (page.pendingInputs?.length) throw Error(busy)
      if (action === 'rewind') {
        if (tipOf(page) !== tip) throw Error(changed)
        entry = page.messages
          ?.map(entryOf)
          .find((id) => valid(id) && ref(s.key, s.sid, id, edge, tip) === b.ref)
        if (!entry) throw Error(changed)
      } else {
        const version = (await this.versions(s, rpc)).find((v) => v.ref === b.ref)
        if (!version || version.active) throw Error('版本已变化，请重新打开版本列表')
        entry = version.leaf
      }
      check()
      const result = await board.changePath(action, s.key, s.row.agent, entry)
      if (!result || result.ok === false) throw Error('操作未确认，请核对会话版本')
      return action === 'rewind' ? editor(result) : {}
    } finally {
      board.editingHistory.delete(b.id)
    }
  }
}

function editor(result) {
  const files = []
  let incomplete = !!result.editorAttachmentsIncomplete
  for (const a of Array.isArray(result.editorAttachments) ? result.editorAttachments : []) {
    const ext = Object.keys(formats).find((e) => formats[e] === a?.mimeType)
    const name = a?.fileName || (ext && 'attachment-' + (files.length + 1) + '.' + ext)
    try {
      if (typeof a.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(a.data)) throw Error()
      const file = { name, data: a.data, size: Buffer.byteLength(a.data, 'base64') }
      checkFiles([...files, file])
      files.push(file)
    } catch {
      incomplete = true
    }
  }
  return { text: typeof result.editorText === 'string' ? result.editorText : undefined, files, incomplete }
}
