import { useState, useEffect, useSyncExternalStore, useRef } from 'react'
import {
  Bot,
  Check,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleDashed,
  FileText,
  FileSpreadsheet,
  FileArchive,
  FileImage,
  GitCompare,
  RefreshCw,
} from 'lucide-react'
import { readContext, type Asset, type Session, failed, status } from './api'
import { SessionTasks, type RailProps } from './sessionRail'
import { sessionStatus } from './progress'
import { Modal } from './ui'
import { lists } from './cache'
import './taskDock.css'

type Delta = { additions: number; deletions: number }
type Context = {
  plan?: { note: string; steps: { step: string; status: 'pending' | 'in_progress' | 'completed' }[] }
  summary?: Delta & { total: number; files: (Delta & { path: string })[] }
  outputs?: Asset[]
  children?: Session[]
  computing?: boolean
}

type Props = {
  session?: Session
  rail: RailProps
  track: () => void
  busy: boolean
  locked: boolean
  preview: (path: string) => void
  opened: boolean
  close: () => void
}

const wide = matchMedia('(min-width: 1280px)')
function subscribe(update: () => void) {
  wide.addEventListener('change', update)
  return () => wide.removeEventListener('change', update)
}
function delta(d: Delta) {
  return (
    <span className="lines">
      <span>+{d.additions}</span>
      <span>−{d.deletions}</span>
    </span>
  )
}
function fileIcon(file: Asset) {
  if (/\.(xlsx?|csv|ods)$/i.test(file.name)) return <FileSpreadsheet className="mint" />
  if (/\.(zip|7z|gz|tar)$/i.test(file.name)) return <FileArchive className="gold" />
  return file.mime?.startsWith('image/') ? <FileImage /> : <FileText />
}

function Elapsed({ row, running }: { row: Session; running: boolean }) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (!running || !row.started) return
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [row.started, running])
  const ms = running && row.started ? now - row.started : row.runtime
  if (ms == null) return null
  const sec = Math.max(0, Math.round(ms / 1000))
  return (
    <time>
      {sec >= 3600
        ? Math.floor(sec / 3600) + '时' + Math.floor((sec % 3600) / 60) + '分'
        : (sec >= 60 ? Math.floor(sec / 60) + '分' : '') + (sec % 60) + '秒'}
    </time>
  )
}

const labels = { plan: '任务计划', changes: '文件变更', children: '子智能体', outputs: '输出文件' }
type Part = keyof typeof labels
const sections = Object.keys(labels) as Part[]
type Card = Partial<Record<Part, Context>>
function useDetails({ id, generation }: Session, busy: boolean) {
  const prefix = 'sessioncontext:' + id + ':'
  const key = (part: Part) => prefix + part + ':' + generation
  const [revision, read] = useState(0)
  const [error, warn] = useState(false)
  // The parent is keyed by both id and generation. Reopen fresh sections on
  // the first paint, even if another section hasn't completed yet.
  const [card, set] = useState<Card>(() =>
    Object.fromEntries(sections.map((p) => [p, lists.get<Context>(key(p), 8000)])),
  )
  const [pending, wait] = useState<Part[]>(() => sections.filter((p) => !card[p]))
  const last = useRef(busy)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const force = busy || last.current !== busy || revision > 0
    last.current = busy
    const active = new Set<Part>()
    let dirty = false
    let progressTimer: number, diffTimer: number
    const event = 'deck-progress-' + id
    const queue = () => {
      dirty = true
      if (active.has('plan') || signal.aborted) return
      clearTimeout(progressTimer)
      progressTimer = window.setTimeout(() => {
        dirty = false
        load(['plan'])
      }, 150)
    }
    function load(parts: Part[], retry = false) {
      if (signal.aborted || !parts.length) return
      for (const p of parts) active.add(p)
      wait([...active])
      void readContext<Context>({ id, generation }, parts, signal, (part, result) => {
        if (signal.aborted) return
        const p = part as Part
        active.delete(p)
        wait([...active])
        // Only accept the fields belonging to this section, including when
        // connected to an older service that returns the entire card.
        const patch =
          result &&
          (p === 'changes' ? { summary: result.summary, computing: result.computing } : { [p]: result[p] })
        if (patch && !patch.computing && !(p === 'plan' && dirty)) lists.put(key(p), patch)
        else lists.drop(key(p))
        set((prev) => ({ ...prev, [p]: patch }))
        if (p === 'plan' && dirty) queue()
        if (patch?.computing && !retry) diffTimer = window.setTimeout(() => load(['changes'], true), 1800)
      }).catch(() => {
        if (signal.aborted) return
        controller.abort()
        lists.drop(prefix)
        set({})
        wait([])
        warn(true)
      })
    }
    warn(false)
    window.addEventListener(event, queue)
    const needed = sections.filter((p) => force || !lists.get(key(p), 8000))
    // Skip transient mounts when navigating quickly. No fixed wait on cache hits.
    const timer = window.setTimeout(() => load(needed), 32)
    wait(needed)
    return () => {
      controller.abort()
      clearTimeout(timer)
      clearTimeout(progressTimer)
      clearTimeout(diffTimer)
      window.removeEventListener(event, queue)
    }
  }, [id, generation, busy, revision])
  const data: Context = Object.assign({}, ...Object.values(card))
  return {
    data,
    pending,
    error: error || (!pending.length && !Object.values(card).some(Boolean)),
    refresh: () => read((n) => n + 1),
  }
}

function SessionDetails({
  session,
  rail,
  busy,
  preview,
  locked,
}: Pick<Props, 'rail' | 'busy' | 'preview' | 'locked'> & { session: Session }) {
  const [more, expand] = useState(false)
  const { data, pending, error, refresh } = useDetails(session, busy)
  const loading = pending.length > 0
  const { plan, summary, children = [], outputs = [] } = data
  const steps = plan?.steps || []
  const hasPlan = !!(steps.length || plan?.note)
  const empty = !hasPlan && !summary && !outputs.length && !children.length
  return (
    <section className="sessionContext" aria-label="当前会话详情">
      <div className="contextHeader">
        <strong>当前会话</strong>
        {busy && <span className="working">执行中</span>}
        <button className="ico" disabled={loading} title="重新读取会话详情" onClick={refresh}>
          <RefreshCw className={loading ? 'spin' : ''} size={15} />
        </button>
      </div>
      {error && <small role="status">会话详情暂不可用</small>}
      {!error && loading && (empty || pending.length === 1) && (
        <small role="status">正在读取{pending.length === 1 ? labels[pending[0]] : '会话详情'}…</small>
      )}
      {!error && !loading && (empty || data.computing) && (
        <small role="status">{data.computing ? '正在统计变更…' : '暂无变更、产物或任务计划'}</small>
      )}
      {summary && (
        <details className="contextChanges">
          <summary title="当前会话工作区的变更">
            <GitCompare size={16} />
            工作区变更{delta(summary)}
            <ChevronRight size={14} />
          </summary>
          <div className="contextFiles scroll">
            {summary.files.map((file, i) => (
              <div key={i}>
                <span title={file.path}>{file.path}</span>
                {delta(file)}
              </div>
            ))}
            {summary.total > summary.files.length && (
              <small>
                显示前 {summary.files.length} 个文件，共 {summary.total} 个
              </small>
            )}
          </div>
        </details>
      )}
      {!!children.length && (
        <section>
          <h3>
            子智能体 <span>{children.length}</span>
          </h3>
          {(more ? children : children.slice(0, 4)).map((r, i) => {
            const snap = rail.snapshot.find((s) => s.id === r.id && s.generation === r.generation)
            const row = snap && snap.updated >= r.updated ? snap : r
            const state = sessionStatus(row, rail.live[row.id])
            const running = state === 'running'
            const done = ['done', 'ok', 'completed'].includes(state)
            const stopped = ['aborted', 'killed', 'cancelled', 'stopped'].includes(state)
            const label = done ? '已完成' : stopped ? '已停止' : status(state)
            return (
              <button
                key={row.id}
                className="contextChild"
                disabled={locked}
                onClick={() => rail.resume(row)}
                title={row.title + ' · ' + label}
                aria-label={'打开 ' + row.title + ' · ' + label}
              >
                <span className={'contextBot tone' + (i % 4)}>
                  <Bot size={16} />
                  {done && <Check size={11} />}
                </span>
                <span className="crop fill">{row.title}</span>
                {!done && (
                  <small className={running ? 'working' : failed(state) ? 'problem' : ''}>{label}</small>
                )}
                <Elapsed row={row} running={running} />
              </button>
            )
          })}
          {children.length > 4 && (
            <button className="contextMore" onClick={() => expand(!more)}>
              {more ? '收起' : '展开其余 ' + (children.length - 4) + ' 个'}
            </button>
          )}
        </section>
      )}
      {!!outputs.length && (
        <details open className="contextOutputs">
          <summary>
            输出文件 <span>{outputs.length}</span>
            <ChevronRight size={14} />
          </summary>
          <div className="contextFiles scroll">
            {outputs.map((file) => (
              <button key={file.path} title={file.name} disabled={locked} onClick={() => preview(file.path)}>
                {fileIcon(file)}
                <span className="crop">{file.name}</span>
              </button>
            ))}
          </div>
        </details>
      )}
      {hasPlan && (
        <section className="contextPlan">
          <h3>
            任务进度{' '}
            {!!steps.length && (
              <span>
                {steps.filter((s) => s.status === 'completed').length} / {steps.length}
              </span>
            )}
          </h3>
          {plan?.note && <p>{plan.note}</p>}
          <ol>
            {steps.map(({ step, status }, i) => (
              <li className={status} key={i}>
                {status === 'completed' ? (
                  <CircleCheck aria-label="已完成" />
                ) : status === 'in_progress' ? (
                  <CircleDashed aria-label="进行中" />
                ) : (
                  <Circle aria-label="待处理" />
                )}
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </section>
  )
}

export function TaskDock(p: Props) {
  const desktop = useSyncExternalStore(subscribe, () => wide.matches)
  const { session, rail, locked, close, opened, track } = p
  useEffect(() => {
    if (desktop && opened) close()
  }, [desktop, opened, close])
  if (!desktop && !opened) return null
  const content = (
    <aside className="taskDock scroll" aria-label="会话与任务">
      {session?.generation && !rail.privateMode && (
        <SessionDetails key={session.id + ':' + session.generation} {...p} session={session} />
      )}
      <SessionTasks
        rail={rail}
        locked={locked}
        track={() => {
          close()
          track()
        }}
      />
    </aside>
  )
  return desktop ? (
    content
  ) : (
    <Modal title="会话与任务" variant="taskSheet" onClose={close}>
      {content}
    </Modal>
  )
}
