const count = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : undefined)

// Model input is the uncached portion in OpenClaw's normalized usage.
export function usageOf(u, snapshot = false) {
  if (!u || u.usageReport?.state === 'unavailable') return
  const input = count(u.input ?? u.inputTokens),
    output = count(u.output ?? u.outputTokens)
  const read = count(u.cacheRead),
    write = count(u.cacheWrite)
  // A session snapshot's totalTokens field is the current context size.
  const total = snapshot ? undefined : count(u.totalTokens ?? u.total)
  if ([input, output, read, write, total].every((n) => n == null)) return
  const missing = u.cacheTelemetry?.state === 'unavailable' || !!u.cacheUnmeasuredInput
  return {
    input,
    output,
    read,
    write,
    missing: missing || undefined,
    total:
      total ?? (input != null && output != null ? input + output + (read || 0) + (write || 0) : undefined),
  }
}

export function evidence(tool) {
  if (!tool || tool.phase === 'error') return
  const name = tool.name
  if (name === 'dispatch_action' || name === 'tool_call') {
    try {
      const { id, input } = JSON.parse(tool.args)
      if (typeof id !== 'string') return
      const mcp = /^mcp:([^:]{1,100}):([^:]{1,180})$/.exec(id)
      if (mcp) return { mcp: mcp[1] + ' / ' + mcp[2] }
      if (/^(?:core:)?read$/.test(id) && input)
        return evidence({ name: 'read', args: JSON.stringify(input), phase: tool.phase })
    } catch {}
    return
  }
  if (!/^(read|read_file|skill|use_skill|run_skill|skills_run|mcp_call|call_mcp_tool)$/i.test(name)) return
  try {
    const args = JSON.parse(tool.args)
    if (/^read/i.test(name)) {
      const match = /(?:^|\/)([^/]+)\/SKILL\.md$/i.exec(args.path ?? args.file_path ?? args.filePath)
      if (match && tool.phase === 'done') return { skill: match[1].slice(0, 160) }
    } else if (name.includes('mcp')) {
      const server = args.server ?? args.serverName,
        toolName = args.tool ?? args.toolName ?? args.name
      if (typeof server === 'string' && typeof toolName === 'string')
        return { mcp: server.slice(0, 100) + ' / ' + toolName.slice(0, 120) }
    } else {
      const skill = args.name ?? args.skill ?? args.skillName
      if (typeof skill === 'string') return { skill: skill.slice(0, 160) }
    }
  } catch {}
}
