import { usageOf, evidence } from './metrics.mjs'
import { messageFiles, asFile } from './media.mjs'
import { basename } from 'node:path'
import { relative, isAbsolute, normalize } from 'node:path'

const sensitive = /(authorization|api[_-]?key|token|password|credential|secret|private[_-]?key|cookie)/i
const clip = (v, n = 24000) => (typeof v === 'string' ? v.slice(0, n) : '')
function visible(v) {
  if (v == null) return ''
  if (Array.isArray(v?.content))
    v = v.content
      .filter((x) => x.type === 'text')
      .map((x) => x.text)
      .join('\n')
  const s =
    typeof v === 'string' ? v : JSON.stringify(v, (key, val) => (sensitive.test(key) ? '***' : val), 2)
  return clip(s).replace(
    /(bearer\s+|(?:api[_-]?key|password|authorization|token|secret)\s*["']?\s*[:=]\s*["']?)[^\s"',}]+/gi,
    '$1***',
  )
}
export function eventTool(p) {
  const d = p.data || p
  const phase = d.phase || d.status
  if (!d.toolCallId && !d.callId) return
  return {
    id: clip(d.toolCallId || d.callId, 256),
    name: clip(d.name || d.toolName, 120),
    phase: d.isError ? 'error' : phase === 'result' || phase === 'end' ? 'done' : 'running',
    args: visible(d.args ?? d.input),
    output: visible(d.result ?? d.partialResult ?? d.output ?? d.delta),
    append: !!d.delta && !d.partialResult,
  }
}
export function displayNote(block) {
  if (!block || block.redacted || block.hidden || block.encrypted || block.type === 'redacted_thinking')
    return ''
  const text = [block.thinking, block.reasoning, block.text, block.summary].find((x) => typeof x === 'string')
  return visible(text).trim()
}

export function messagesOf(messages, brief, showNotes = true, link, locate) {
  const rows = [],
    tools = new Map()
  for (const m of messages) {
    if (!m) continue
    const parts = Array.isArray(m.content) ? m.content.filter(Boolean) : []
    const files = brief ? [] : messageFiles(m)
    const source = locate?.(m, files)
    if (source) for (const f of files) f.source = source
    const time = m.timestamp
    const run = clip(m.__openclaw?.runId || m.runId, 256)
    const recorded = m.__openclaw?.recordTimestampMs
    const seq = {
      ...(m.__openclaw?.seq ? { seq: m.__openclaw.seq } : {}),
      ...(!brief && run ? { run } : {}),
      ...(!brief && Number.isFinite(recorded) ? { recorded } : {}),
      ...(!brief && ['error', 'aborted', 'cancelled'].includes(m.stopReason) ? { interrupted: true } : {}),
    }
    if (['assistant', 'user'].includes(m.role)) {
      const first = rows.length
      let buffer = [],
        attached = false
      function flush(end = false) {
        const text = clip(buffer.join('\n'), 60000)
        buffer = []
        if (!text.trim() && !(end && files.length && !attached)) return
        const rewind = !attached && m.role === 'user' && link?.(m)
        rows.push({
          role: m.role,
          time,
          text,
          ...seq,
          ...(source ? { source } : {}),
          ...(rewind ? { rewind } : {}),
          ...(!attached && files.length ? { files } : {}),
        })
        attached = true
      }
      if (typeof m.content === 'string') buffer.push(m.content)
      else if (
        !parts.some((p) => ['text', 'output_text', 'input_text'].includes(p.type)) &&
        typeof m.text === 'string'
      )
        buffer.push(m.text)
      for (const p of parts) {
        if (['text', 'output_text', 'input_text'].includes(p.type) && typeof p.text === 'string') {
          buffer.push(p.text)
          continue
        }
        if (brief || m.role !== 'assistant') continue
        if (['reasoning', 'thinking', 'reasoning_text', 'reasoning_summary_text'].includes(p.type)) {
          const text = showNotes && displayNote(p)
          if (text) {
            flush()
            rows.push({ role: 'reasoning', text, time, ...seq })
          }
          continue
        }
        if (
          !['toolCall', 'tool_use', 'tool-call', 'toolCallStart', 'tool_call', 'function_call'].includes(
            p.type,
          )
        )
          continue
        flush()
        const tool = {
          ...(source ? { source } : {}),
          id: clip(p.id || p.toolCallId || p.call_id, 256),
          name: clip(p.name || p.toolName, 120),
          args: visible(p.arguments ?? p.input ?? p.args),
          output: '',
          phase: 'recorded',
        }
        if (tool.id) tools.set(tool.id, tool)
        rows.push({ role: 'tool', time, text: '', tool, ...seq })
      }
      flush(true)
      if (!brief && m.role === 'assistant' && rows[first]) {
        // One gateway message may split into reasoning, tool and text rows. Count it once.
        rows[first].usage = usageOf(m.usage) ?? null
      }
    } else if (!brief && ['toolResult', 'tool_result', 'tool'].includes(m.role)) {
      const id = m.toolCallId || m.callId
      const tool = tools.get(id) || { id: clip(id, 256), name: clip(m.toolName || m.name, 120), args: '' }
      if (!tools.has(id)) rows.push({ role: 'tool', time, text: '', tool, ...seq })
      if (source) tool.source = source
      tool.phase = m.isError ? 'error' : 'done'
      const result = m.details?.tool || m.details
      const provider = clip(result?.mcpServer, 100)
      const called = clip(result?.name || m.toolName || tool.name, 120)
      if (provider && called) tool.mcp = provider + ' / ' + called
      tool.output = visible(
        (typeof m.content === 'string'
          ? m.content
          : parts
              .filter((p) => p.type === 'text')
              .map((p) => p.text)
              .join('\n')) ||
          m.text ||
          m.result,
      )
      if (files.length) tool.files = files
    }
  }
  if (!brief) for (const row of rows) if (row.tool) Object.assign(row.tool, evidence(row.tool))
  return rows
}

export function levelInfo(obj) {
  const ls = obj?.thinkingLevels || obj?.thinkingOptions || []
  return {
    levels: ls.map((l) => (typeof l === 'string' ? l : l.id)).filter(Boolean),
    thinking: obj?.thinkingLevel || obj?.thinkingDefault || '',
  }
}
export function modelList(res) {
  const seen = new Set()
  return (res.models || []).flatMap((m) => {
    if (!m.id || !m.provider) return []
    const id = m.provider + '/' + m.id
    if (seen.has(id)) return []
    seen.add(id)
    return [
      {
        id,
        name: m.name || m.id,
        provider: m.provider,
        available: m.available !== false,
        window: m.contextWindow || m.contextTokens,
        ...levelInfo(m),
      },
    ]
  })
}

// Only query the gateway's session file API. No arbitrary local filesystem reader.
export function previewPath(path, workspace) {
  if (typeof path !== 'string' || path.length > 2048 || !path.trim() || /[\x00-\x1f\\]/.test(path))
    throw Error('无效的文件路径')
  let value = path
    .trim()
    .replace(/^file:\/\/(?=\/)/i, '')
    .replace(/^sandbox:/i, '')
  if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(value)) throw Error('不支持该链接')
  if (isAbsolute(value)) {
    if (!workspace || !isAbsolute(workspace)) throw Error('没有可验证的工作区根目录')
    value = relative(workspace, value)
  }
  const safe = normalize(value)
  if (
    safe === '.' ||
    safe === '..' ||
    safe.startsWith('../') ||
    isAbsolute(safe) ||
    safe
      .split('/')
      .some(
        (s) =>
          s.startsWith('.') ||
          /^(credentials|secrets|id_rsa|id_ed25519|openclaw\.json)$|\.(key|pem|pfx|p12|kdbx)$/i.test(s),
      )
  )
    throw Error('仅能预览会话工作区内的普通文件')
  return safe
}

export async function preview(client, s, path, workspace, source, absolute = false) {
  const key = s.key
  const safe = absolute ? path : previewPath(path, workspace)
  const params = {
    sessionKey: key,
    path: safe,
    ...(source ? { messageEntryId: source.entryId } : {}),
    ...(s.row?.agent ? { agentId: s.row.agent } : {}),
  }
  const { file } = await client.request('sessions.files.get', params)
  if (!file || file.missing) throw Error('文件不存在')
  const cap = 24 * 1024 * 1024
  if (file.size > cap) throw Error('该文件超过 24 MiB 预览上限')
  const name = clip(file.name, 220) || basename(safe)
  if (typeof file.content !== 'string' || (file.contentEncoding === 'base64' && file.truncated)) {
    const grant = await client.request('sessions.files.download', params)
    const bytes = await client.readArtifact(grant.url, cap)
    if (/\.pdf$/i.test(safe) && bytes.toString('ascii', 0, 5) !== '%PDF-') throw Error('文件不是有效的 PDF')
    return asFile(grant.filename || name, file.mimeType, bytes)
  }
  if (file.content.length > cap * 1.35) throw Error('文件超过预览上限')
  if (file.contentEncoding === 'base64')
    return asFile(name, file.mimeType, Buffer.from(file.content, 'base64'))
  return {
    name,
    mime: 'text/plain',
    base64: false,
    content: file.content.slice(0, 480000),
    size: file.size,
    truncated: !!file.truncated || file.content.length > 480000,
  }
}
