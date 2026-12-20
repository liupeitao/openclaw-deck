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
export function messagesOf(messages, brief) {
  const rows = [],
    tools = new Map()
  for (const m of messages) {
    const parts = Array.isArray(m.content) ? m.content : []
    const text = clip(
      typeof m.content === 'string'
        ? m.content
        : parts
            .filter((b) => b.type === 'text')
            .map((b) => b.text)
            .join('\n') || m.text,
      60000,
    )
    if (['assistant', 'user'].includes(m.role) && text.trim())
      rows.push({ role: m.role, time: m.timestamp, text })
    if (brief) continue
    if (m.role === 'assistant')
      for (const p of parts) {
        if (!['toolCall', 'tool_use', 'tool-call', 'toolCallStart'].includes(p.type)) continue
        const tool = {
          id: clip(p.id || p.toolCallId, 256),
          name: clip(p.name || p.toolName, 120),
          args: visible(p.arguments ?? p.input),
          output: '',
          phase: 'recorded',
        }
        if (tool.id) tools.set(tool.id, tool)
        rows.push({ role: 'tool', time: m.timestamp, text: '', tool })
      }
    if (['toolResult', 'tool_result', 'tool'].includes(m.role)) {
      const id = m.toolCallId || m.callId
      const tool = tools.get(id) || { id: clip(id, 256), name: clip(m.toolName || m.name, 120), args: '' }
      if (!tools.has(id)) rows.push({ role: 'tool', time: m.timestamp, text: '', tool })
      tool.phase = m.isError ? 'error' : 'done'
      tool.output = visible(text || m.result)
    }
  }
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

export async function preview(client, s, path, workspace) {
  const key = s.key
  const safe = previewPath(path, workspace)
  const { file } = await client.request('sessions.files.get', { sessionKey: key, path: safe })
  if (
    file &&
    !file.missing &&
    typeof file.content !== 'string' &&
    /\.pdf$/i.test(safe) &&
    file.size <= 4194304
  ) {
    const grant = await client.request('sessions.files.download', { sessionKey: key, path: safe })
    const data = await client.readArtifact(grant.url, 4194304)
    if (data.toString('ascii', 0, 5) !== '%PDF-') throw Error('文件不是有效的 PDF')
    return {
      name: clip(grant.filename, 220),
      mime: 'application/pdf',
      base64: true,
      content: data.toString('base64'),
    }
  }
  if (!file || file.missing || typeof file.content !== 'string')
    throw Error('文件不存在、超出网关限制或不可读取')
  if (file.size > 4194304 || file.content.length > 5600000) throw Error('文件超过 4 MB 预览限制')
  const mime = String(file.mimeType || 'text/plain').split(';')[0]
  const base64 = file.contentEncoding === 'base64'
  if (base64 && !/^(image\/(png|jpeg|webp|gif|avif)|application\/pdf)$/.test(mime))
    throw Error('暂不支持该二进制格式')
  return { name: clip(file.name, 220), mime, base64, content: file.content }
}
