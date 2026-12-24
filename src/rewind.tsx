import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, GitBranch, History, LoaderCircle, Rewind, ShieldAlert } from 'lucide-react'
import { api, requestId, type Msg, type Session } from './api'
import { Modal } from './ui'
import { checkFiles, mimeFor } from '../server/formats.mjs'
import './rewind.css'

type Version = { ref: string; title: string; count: number; time: number; active: boolean }
export type PathTarget = { message: Msg; count: number } | 'versions'
type Editor = { text?: string; files?: { name: string; data: string }[]; incomplete?: boolean }
export function restoredDraft(result: Editor, m: Msg) {
  const files: File[] = []
  let missing = !!result.incomplete
  for (const { name, data } of result.files || []) {
    try {
      const raw = atob(data)
      const bytes = new Uint8Array(raw.length)
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
      const file = new File([bytes], name, { type: mimeFor(name) })
      checkFiles([...files, file])
      files.push(file)
    } catch {
      missing = true
    }
  }
  return { text: result.text ?? m.text, files, missing: missing || files.length < (m.files?.length || 0) }
}

export function HistoryDialog({
  target,
  session,
  blocked,
  dirty,
  privateMode,
  pending,
  done,
  close,
}: {
  target: PathTarget
  session: Session
  blocked: string
  dirty: boolean
  privateMode: boolean
  pending: (working: boolean) => void
  done: (draft?: ReturnType<typeof restoredDraft>) => void
  close: () => void
}) {
  const [versions, list] = useState<Version[]>()
  const [selected, select] = useState<Version>()
  const [replace, setReplace] = useState(false)
  const [working, work] = useState(false)
  const [error, warn] = useState('')
  const [retry, again] = useState(0)
  const cancel = useRef<HTMLButtonElement>(null)
  const menu = target === 'versions' && !selected
  const { id, generation, agent } = session
  useEffect(() => {
    if (target !== 'versions') return
    let stale = false
    api<{ versions: Version[] }>('versions', { id, generation, agent })
      .then((r) => {
        if (!stale) list(r.versions)
      })
      .catch((e) => {
        if (!stale) warn(e.message)
      })
    return () => {
      stale = true
    }
  }, [id, generation, agent, target, retry])
  useEffect(() => {
    if (!menu) cancel.current?.focus({ preventScroll: true })
    else if (versions)
      document.querySelector<HTMLButtonElement>('dialog.pathDialog .pathRow:not(:disabled)')?.focus()
  }, [menu, versions])
  const back = () => {
    if (working) return
    if (selected) {
      select(undefined)
      warn('')
    } else close()
  }
  async function apply() {
    const ref = target === 'versions' ? selected?.ref : target.message.rewind
    if (working || blocked || !ref) return
    work(true)
    pending(true)
    warn('')
    try {
      const response = await api<Editor>(selected ? 'restore' : 'rewind', {
        id,
        generation,
        agent,
        ref,
        confirm: true,
        requestId: requestId(),
      })
      done(target !== 'versions' && (!dirty || replace) ? restoredDraft(response, target.message) : undefined)
    } catch (e) {
      const msg = (e as Error).message
      warn(
        /external agent harness/i.test(msg)
          ? '此会话由外部运行时管理，网关不允许更改历史。'
          : /unknown method|not supported|method not found/i.test(msg)
            ? '当前网关不支持此会话操作。'
            : /timeout|timed out|超时/i.test(msg)
              ? '操作未确认，请先核对会话版本再重试。'
              : msg,
      )
      work(false)
    } finally {
      pending(false)
    }
  }
  const action = selected ? '切换版本' : '回退到此处'
  return (
    <Modal variant="pathDialog" title={menu ? '会话版本' : action} onClose={back}>
      {menu ? (
        <div
          className="pathList"
          onKeyDown={(e) => {
            if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
            e.preventDefault()
            const nodes = Array.from(
              e.currentTarget.querySelectorAll<HTMLButtonElement>('.pathRow:not(:disabled)'),
            )
            const i = nodes.indexOf(document.activeElement as HTMLButtonElement)
            nodes[(i + (e.key === 'ArrowDown' ? 1 : -1) + nodes.length) % nodes.length]?.focus()
          }}
        >
          <p>回退前的对话保留在这里。选择一个版本，可先核对再切换。</p>
          {!versions && !error && <p role="status">正在读取版本…</p>}
          {versions && !versions.length && <p>网关暂无可切换的版本。</p>}
          {versions?.map((v, i) => (
            <button
              key={v.ref}
              className={'pathRow' + (v.active ? ' active' : '')}
              disabled={v.active || !!blocked}
              onClick={() => select(v)}
            >
              {v.active ? <Check size={18} /> : <GitBranch size={18} />}
              <span className="fill">
                <b>{privateMode ? '会话版本 ' + (i + 1) : v.title || '无文字预览'}</b>
                <small>
                  {v.active ? '当前版本 · ' : ''}
                  {v.count} 条消息{v.time ? ' · ' + new Date(v.time).toLocaleString() : ''}
                </small>
              </span>
              {!v.active && <ChevronRight size={16} />}
            </button>
          ))}
          {versions?.length === 1 && versions[0].active && <p>当前对话只有一个版本。</p>}
          {error && (
            <button
              className="btn"
              onClick={() => {
                warn('')
                again((n) => n + 1)
              }}
            >
              重试
            </button>
          )}
        </div>
      ) : (
        <div className="pathDetail">
          <div className="pathSummary">
            {selected ? <History size={21} /> : <Rewind size={21} />}
            <div>
              <b>{target === 'versions' ? '切换到此前保存的对话' : '回到这条消息发送之前'}</b>
              <small>
                {target === 'versions'
                  ? selected?.count + ' 条消息'
                  : '这条消息及后续内容会保留在原版本中，共 ' + target.count + ' 轮'}
              </small>
            </div>
          </div>
          <blockquote>
            {privateMode
              ? '隐私模式 · 预览已隐藏'
              : (target === 'versions' ? selected?.title : target.message.text)?.slice(0, 580) ||
                '无文字预览'}
          </blockquote>
          {target !== 'versions' && dirty ? (
            <label className="pathKeep">
              <input
                type="checkbox"
                checked={replace}
                onChange={(e) => setReplace(e.target.checked)}
                disabled={working}
              />
              用原消息和可恢复的附件替换当前草稿（默认保留草稿）
            </label>
          ) : (
            <p>{selected ? '当前草稿会保留。' : '原文和可恢复的附件会放回输入框，编辑后再手动发送。'}</p>
          )}
          <p className="pathCaution">
            <ShieldAlert size={16} />
            只改变对话上下文。文件改动和已执行的操作不会撤销。
          </p>
        </div>
      )}
      {(error || blocked) && (
        <p className="pathProblem" role="alert">
          {error || blocked}
        </p>
      )}
      {!menu && (
        <div className="pathActions">
          <button ref={cancel} className="btn" disabled={working} onClick={back}>
            {selected ? '返回' : '取消'}
          </button>
          <button className="btn pathCommit" disabled={working || !!blocked} onClick={apply}>
            {working ? <LoaderCircle className="spin" size={16} /> : <History size={16} />}
            {working ? (selected ? '正在切换…' : '正在回退…') : action}
          </button>
        </div>
      )}
    </Modal>
  )
}
