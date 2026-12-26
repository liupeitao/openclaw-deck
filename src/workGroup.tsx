import { useLayoutEffect, useState, type ReactNode } from 'react'
import { ChevronRight, Timer } from 'lucide-react'
import type { Msg, ToolCall } from './api'

export type Step = { idx: number; msg?: Msg; tools?: ToolCall[] }
type Work = {
  steps: Step[]
  firstCall: string
  count: number
  errors: number
  duration: string
  user: Msg
}
type Row = Step & { work?: Work }

function duration(start: number, end: number) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return ''
  const seconds = Math.round((end - start) / 1000)
  if (seconds < 1) return '不到 1 秒'
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n, i) => (n ? n + [' 小时', ' 分', ' 秒'][i] : ''))
    .filter(Boolean)
    .join(' ')
}

// Keep source indexes for search, bookmarks and rewind. Only the presentation
// changes. Never guess where a turn began when paging in part of a transcript.
export function groupWork(raw: Step[], starts: number[], messages: Msg[], keepLast: boolean) {
  const stages: Row[] = raw.slice(0, starts[0] ?? raw.length)
  const offsets: number[] = []
  for (const [i, start] of starts.entries()) {
    offsets.push(stages.length)
    const end = starts[i + 1] ?? raw.length
    const user = raw[start].msg!
    stages.push(raw[start])
    const answer = raw[end - 1].msg
    // Keep consecutive answer paragraphs (including file-only rows) together.
    let boundary = end
    while (boundary > start + 1 && raw[boundary - 1].msg?.role === 'assistant') boundary--
    const steps = raw.slice(start + 1, boundary)
    const calls = steps.flatMap((step) => step.tools || [])
    const records = messages.slice(raw[start].idx, raw[end]?.idx)
    if (
      (keepLast && end === raw.length) ||
      !answer?.text.trim() ||
      boundary === end ||
      !calls.length ||
      calls.some((t) => t.files?.length || t.phase === 'running' || t.name === 'ask_user') ||
      steps.some((step) => step.msg?.files?.length) ||
      records.some((m) => m.interrupted) ||
      new Set(records.map((m) => m.run).filter(Boolean)).size > 1
    ) {
      stages.push(...raw.slice(start + 1, end))
      continue
    }
    const work: Work = {
      user,
      steps,
      firstCall: calls[0].id,
      count: calls.length,
      errors: calls.filter((t) => t.phase === 'error').length,
      duration: duration(user.time, answer.recorded ?? answer.time),
    }
    stages.push({ idx: steps[0].idx, work }, ...raw.slice(boundary, end))
  }
  return { stages, offsets }
}

export function WorkSummary({
  work,
  reading,
  reveal,
  children,
}: {
  work: Work
  reading: boolean
  reveal?: { index: number }
  children: ReactNode
}) {
  const [open, setOpen] = useState(reading)
  // Mount expensive Markdown and tool output only on demand. A bookmark or
  // search jump must reveal its target before the parent scrolls to it.
  useLayoutEffect(() => {
    if (reveal) setOpen(true)
  }, [reveal])
  const expanded = open || !!reveal
  return (
    <details className="workGroup" open={expanded} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary title="T 展开或收起执行过程 · [ ] 切换" aria-keyshortcuts="t [ ]">
        <Timer size={16} />
        <strong>{work.duration ? '已用时 ' + work.duration : '执行过程'}</strong>
        <span>{work.count} 次工具调用</span>
        {work.errors > 0 && <b>{work.errors} 次异常</b>}
        <ChevronRight className="workArrow" size={16} />
      </summary>
      {expanded && <div className="workSteps">{children}</div>}
    </details>
  )
}
