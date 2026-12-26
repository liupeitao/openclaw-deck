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
import { api, type Asset, type Session, failed, status } from './api'
import { SessionTasks, type RailProps } from './sessionRail'
import { sessionStatus } from './progress'
import { Modal } from './ui'
import { lists } from './cache'
import './taskDock.css'

type Delta = { additions: number; deletions: number }
type Context = {
  plan?: { note: string; steps: { step: string; status: 'pending' | 'in_progress' | 'completed' }[] }
  summary?: Delta & { total: number; files: (Delta & { path: string })[] }
  outputs: Asset[]
  children: Session[]
  computing: boolean
  unavailable: boolean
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

function SessionDetails({
  session,
  rail,
  busy,
  preview,
  locked,
}: Pick<Props, 'rail' | 'busy' | 'preview' | 'locked'> & { session: Session }) {
  const { id, generation } = session
  const [data, set] = useState<Context>()
  const [revision, read] = useState(0)
  const [loading, wait] = useState(true)
  const [error, warn] = useState(false)
  const [more, expand] = useState(false)
  const last = useRef(busy)
  const dirty = useRef(false)
  useEffect(() => {
    const event = 'deck-progress-' + id
    let timer: number
    const queueRefresh = () => {
      dirty.current = true
      clearTimeout(timer)
      if (!loading)
        timer = window.setTimeout(() => {
          dirty.current = false
          read((n) => n + 1)
        }, 400)
    }
    if (dirty.current) queueRefresh()
    window.addEventListener(event, queueRefresh)
    return () => {
      clearTimeout(timer)
      window.removeEventListener(event, queueRefresh)
    }
  }, [id, loading])
  useEffect(() => {
    let gone = false
    let timer: number
    const key = 'sessioncontext:' + id + ':' + generation
    const changed = last.current !== busy
    last.current = busy
    async function load(retry = false) {
      if (gone) return
      wait(true)
      try {
        const result = await lists.read(
          key,
          () => api<Context>('sessioncontext', { id, generation }),
          revision || changed || busy || retry ? 0 : 8000,
        )
        if (gone) return
        set(result)
        warn(result.unavailable)
        if (result.computing && !retry) timer = window.setTimeout(() => load(true), 1800)
      } catch {
        if (!gone) warn(true)
      } finally {
        if (!gone) wait(false)
      }
    }
    // Debounce quick session switches. The transcript never waits for optional widgets.
    timer = window.setTimeout(() => load(), revision ? 0 : 240)
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [id, generation, busy, revision])
  const { plan, summary, children = [], outputs = [] } = data || {}
  const steps = plan?.steps || []
  const hasPlan = !!(steps.length || plan?.note)
  const empty = !hasPlan && !summary && !outputs.length && !children.length
  return (
    <section className="sessionContext" aria-label="当前会话详情">
      <div className="contextHeader">
        <strong>当前会话</strong>
        {busy && <span className="working">执行中</span>}
        <button
          className="ico"
          disabled={loading}
          title="重新读取会话详情"
          onClick={() => read((n) => n + 1)}
        >
          <RefreshCw className={loading ? 'spin' : ''} size={15} />
        </button>
      </div>
      {error && <small role="status">会话详情暂不可用</small>}
      {empty && !error && (
        <small role="status">
          {loading ? '正在读取…' : data?.computing ? '正在统计变更…' : '暂无变更、产物或任务计划'}
        </small>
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
            const row = snap && snap.updated > r.updated ? snap : r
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
