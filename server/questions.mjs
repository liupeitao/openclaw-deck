import { createHash } from 'node:crypto'
import { isEngineer } from './codex.mjs'

const text = (s, max = 4096) => (typeof s === 'string' ? s.slice(0, max) : '')
function present(record, session) {
  const special = record.questions.some((q) => q.isSecret || q.secretStore || q.resource || q.desktop)
  return {
    // Bind replies to the exact prompt, not just its id which the gateway may reuse.
    ref: createHash('sha256')
      .update(JSON.stringify([session.key, session.sid, record.id, record.createdAtMs, record.questions]))
      .digest('hex'),
    expires: record.expiresAtMs,
    special,
    message: special ? '请在 OpenClaw 控制台处理此受保护的请求。' : text(record.message),
    items: special
      ? []
      : record.questions.map((q) => ({
          header: text(q.header, 80),
          title: text(q.question),
          many: !!q.multiSelect,
          other: !!q.isOther || !q.options?.length,
          optional: !!q.allowEmpty,
          lines: q.answerFormat === 'lines',
          options: (q.options || []).map((o) => ({
            label: text(o.label, 512),
            description: text(o.description, 1024),
          })),
        })),
  }
}

export async function questions(board, b, s, resolve = false) {
  const current = () => {
    const now = board.sessions.get(b.id)
    if (
      !s?.sid ||
      s.sid !== now?.sid ||
      s.key !== now?.key ||
      !b.generation ||
      b.generation !== now.row.generation ||
      now.blocked ||
      now.row.archived
    )
      throw Error('会话已切换或不可用')
    if (
      resolve &&
      (!board.info().write || now.row.readOnly || isEngineer(now.row.agent) || b.confirm !== true)
    )
      throw Error('当前会话不能提交回答')
  }
  current()
  const lookup = () => board.client.request('question.list', {})
  const data = await (resolve ? lookup() : board.once('pending-questions:' + board.questionRevision, lookup))
  current()
  const rows = (data.questions || []).filter(
    (q) =>
      q.status === 'pending' &&
      q.id &&
      q.sessionKey === s.key &&
      (!q.agentId || q.agentId === s.row.agent) &&
      (!q.sessionId || q.sessionId === s.sid) &&
      (!q.expiresAtMs || q.expiresAtMs > Date.now()) &&
      Array.isArray(q.questions) &&
      q.questions.length &&
      q.questions.length <= 24,
  )
  if (!resolve) return { prompts: rows.map((row) => present(row, s)) }
  const record = rows.find((q) => present(q, s).ref === b.ref)
  if (!record || present(record, s).special) throw Error('问题已变化、已结束或需要在控制台处理')
  const answers = Object.create(null)
  const invalid = () => {
    throw Error('请检查选项并填写完整回答')
  }
  if (!Array.isArray(b.responses) || b.responses.length !== record.questions.length) invalid()
  record.questions.forEach((q, i) => {
    const r = b.responses[i]
    if (!r || !Array.isArray(r.choices) || !q.questionId || Object.hasOwn(answers, q.questionId)) invalid()
    const values = [...new Set(r.choices)].map((n) => {
      if (!Number.isInteger(n) || !q.options?.[n]) invalid()
      return q.options[n].value ?? q.options[n].label
    })
    if (r.custom) {
      if ((!q.isOther && q.options?.length) || typeof r.custom !== 'string' || r.custom.length > 4096)
        invalid()
      const lines = q.answerFormat === 'lines' ? r.custom.split('\n') : [r.custom]
      values.push(...lines.map((s) => s.trim()).filter(Boolean))
    }
    if ((!q.allowEmpty && !values.length) || (!q.multiSelect && values.length > 1)) invalid()
    answers[q.questionId] = values
  })
  const result = await board.client.request('question.resolve', { id: record.id, answers: { answers } })
  if (result?.status !== 'answered') throw Error('网关未确认提交，请刷新问题')
  board.questionRevision++
  board.emit('change', { questions: true, id: b.id })
  return { answered: true }
}
