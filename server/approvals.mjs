import { createHash } from 'node:crypto'
import { isEngineer } from './codex.mjs'

const stamp = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const valid = (t) => typeof t === 'string' && t.trim().length > 0
const hidden = /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/
const decisions = ['deny', 'allow-once']

// Short leases let the operator opt in without changing the normal Deck connection.
export function approvalChannel(connect, emit) {
  let lease, active
  function stop() {
    clearTimeout(lease)
    const previous = active
    active = undefined
    previous?.close()
  }
  async function request(method, params) {
    if (!['exec.approval.list', 'exec.approval.resolve'].includes(method)) throw Error('不支持的审批类型')
    if (!active) {
      let client,
        closed = false,
        rejectReady
      const ready = new Promise((resolve, reject) => {
        rejectReady = reject
        connect({
          scopes: ['operator.approvals'],
          // The gateway routes pending requests only to participating clients.
          caps: ['exec-approvals'],
          onHelloOk(h) {
            if (!h.auth?.scopes?.includes('operator.approvals')) return reject(Error('未获审批权限'))
            resolve()
          },
          onClose() {
            if (!closed) stop()
          },
          onConnectError() {
            reject(Error('未能连接审批通道，请检查设备授权'))
          },
          onEvent({ event }) {
            if (!closed && event.startsWith('exec.approval.')) emit()
          },
        }).then((c) => {
          if (closed) c.stop()
          else client = c
        }, reject)
      })
      const timeout = setTimeout(() => rejectReady(Error('审批连接超时')), 10000)
      active = {
        ready,
        get: () => client,
        close() {
          closed = true
          clearTimeout(timeout)
          rejectReady(Error('审批通道已断开'))
          client?.stop()
        },
      }
      const opening = active
      ready.then(
        () => clearTimeout(timeout),
        () => {
          if (active === opening) stop()
        },
      )
    }
    clearTimeout(lease)
    lease = setTimeout(stop, 35000)
    lease.unref?.()
    const channel = active
    await channel.ready
    if (channel !== active || !channel.get()) throw Error('审批通道已断开')
    return channel.get().request(method, params)
  }
  return { request, stop }
}

export class Approvals {
  pending = new Set()
  async list(board) {
    const data = await board.approval.request('exec.approval.list', {})
    if (!Array.isArray(data)) throw Error('网关未提供待审批列表')
    return data.flatMap((entry) => {
      const { id, request: r, expiresAtMs: expires } = entry || {}
      if (!valid(id) || !r || !Number.isFinite(expires) || expires <= Date.now()) return []
      const agent = r.agentId || r.sessionKey?.split(':')[1] || ''
      const can = entry.canDecide !== false && !isEngineer(agent)
      const allowed = decisions.filter(
        (d) =>
          can &&
          (r.allowedDecisions == null ||
            (Array.isArray(r.allowedDecisions) && r.allowedDecisions.includes(d))) &&
          (d === 'deny' ||
            (valid(r.command) && !hidden.test(r.command) && !hidden.test(r.cwd || '') && !r.streamProposal)),
      )
      return [
        {
          id,
          stamp: stamp(entry),
          agent,
          expires,
          allowed,
          command: r.command || '',
          cwd: r.cwd || '',
          host: r.host || '',
          node: r.nodeId || '',
          path: r.resolvedPath || '',
          warning: r.warningText || '',
          env: Array.isArray(r.envKeys) ? r.envKeys : [],
          session: valid(r.sessionKey) ? stampString(r.sessionKey) : '',
        },
      ]
    })
  }
  async handle(board, b) {
    if (!board.approval) throw Error('此网关未启用审批')
    if (!b.decision) return { items: await board.once('approval-list', () => this.list(board)) }
    const { id, decision } = b
    if (!valid(id) || b.confirm !== true || !decisions.includes(decision))
      throw Error('请选择单次审批结果并确认')
    if (this.pending.has(id)) throw Error('正在处理此审批')
    this.pending.add(id)
    try {
      const latest = (await this.list(board)).find((item) => item.id === id)
      if (
        !board.online ||
        board.readonly ||
        !board.scopes?.includes('operator.write') ||
        !latest ||
        latest.expires <= Date.now() ||
        latest.stamp !== b.stamp ||
        !latest.allowed.includes(decision)
      )
        throw Error('审批已变更、过期或无权操作，请刷新')
      const result = await board.approval.request('exec.approval.resolve', { id, decision })
      if (!result || result.ok === false) throw Error('网关未确认，请核对审批状态')
      board.audit({
        action: 'approval',
        target: latest.agent,
        decision,
        requestId: stamp(id).slice(0, 12),
        result: 'accepted',
      })
      return { ok: true }
    } finally {
      this.pending.delete(id)
    }
  }
}
function stampString(value) {
  return createHash('sha256').update(value).digest('hex').slice(0, 32)
}
