import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  CodeXml,
  GitBranch,
  GitCommitHorizontal,
  GitCompareArrows,
  GraduationCap,
  RefreshCw,
  ScrollText,
} from 'lucide-react'
import { Modal, Empty } from './ui'
import { api, time } from './api'
import { scrollReading } from './readKeys'
import './project.css'
type Commit = { id: string; parent: string; at: number; title: string }
type Repo = {
  root: string
  head: string
  log: Commit[]
  branch: string
  upstream?: string
  delta?: string
  project?: string
  changed: { name: string; kind: string }[]
  excluded: number
  trees: { path: string; branch: string }[]
  branches: { name: string; id: string }[]
}
type Diff = {
  files: { name: string; add: string; del: string }[]
  base: string
  to: string
  omitted: number
  patch: string
  truncated: boolean
}
const short = (sha: string) => sha.slice(0, 8)
export function GitRoom({
  path,
  close,
  review,
  study,
  plan,
  bounties,
}: {
  path: string
  close: () => void
  review?: (path: string, scope: string) => void
  study: (path: string) => void
  bounties: (project: string) => void
  plan?: (root: string, scope: string) => void
}) {
  const [folder, choose] = useState(path),
    [revision, reload] = useState(0)
  const [repo, set] = useState<Repo>(),
    [error, warn] = useState('')
  const [to, pick] = useState(''),
    [from, base] = useState(''),
    [file, open] = useState('')
  const [diff, read] = useState<Diff>(),
    [problem, fail] = useState(''),
    [loading, busy] = useState(false)
  const pane = useRef<HTMLDivElement>(null)
  const current = repo?.log.find((c) => c.id === to)
  function select(id: string) {
    pick(id)
    open('')
    read(undefined)
    fail('')
  }
  function reset() {
    select('')
    base('')
    set(undefined)
    warn('')
    reload((v) => v + 1)
  }
  function back() {
    if (file) {
      open('')
      return
    }
    if (to) {
      select('')
      return
    }
    close()
  }
  useEffect(() => {
    let active = true
    api<Repo>('project', { path: folder })
      .then((r) => {
        if (active) set(r)
      })
      .catch((e) => {
        if (active) warn(e.message)
      })
    return () => {
      active = false
    }
  }, [folder, revision])
  useEffect(() => {
    if (!repo || !to) return
    let active = true
    busy(true)
    fail('')
    const timer = setTimeout(
      () =>
        api<Diff>('project', { path: repo.root, head: repo.head, from, to, file: file || undefined })
          .then((result) => {
            if (active) read(result)
          })
          .catch((e) => {
            if (active) fail(e.message)
          })
          .finally(() => {
            if (active) busy(false)
          }),
      100,
    )
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [repo, to, from, file])
  useEffect(() => {
    if (pane.current) {
      pane.current.scrollTop = 0
      pane.current.focus({ preventScroll: true })
    }
  }, [diff, repo, to])
  const scope = to
    ? (from || current?.parent || '初始提交') + ' → ' + to + (file ? '\n文件 ' + JSON.stringify(file) : '')
    : '当前工作区与 HEAD 的变更'
  const files = diff?.to === to ? diff.files : []
  return (
    <Modal title="项目大厦　/　版本轨迹" variant="gitRoom" onClose={back}>
      {!repo ? (
        <Empty loading={!error}>{error || '读取本地分支与工作树'}</Empty>
      ) : (
        <>
          <div className="gitTop">
            <GitBranch size={19} />
            <strong title={repo.root} className="crop">
              {repo.root.split('/').pop()}　/　{repo.branch}
            </strong>
            <small className="crop">
              {repo.upstream || '无跟踪分支'}　{repo.delta}
            </small>
            <span className="fill" />
            <button className="ico" title="刷新版本轨迹" onClick={reset}>
              <RefreshCw size={16} />
            </button>
            {repo.project && (
              <button className="btn" onClick={() => bounties(repo.project!)} title={repo.project}>
                <ScrollText size={15} />
                悬赏令
              </button>
            )}
            {plan && (
              <button className="btn" onClick={() => plan(repo.root, scope)}>
                开发接力
              </button>
            )}
            <button className="btn" onClick={() => study(repo.root)}>
              <GraduationCap size={16} />
              书院
            </button>
            {review && (
              <button className="btn" onClick={() => review(repo.root, scope)}>
                <CodeXml size={16} />
                Ken 审查
              </button>
            )}
          </div>
          <div className="gitGrid">
            <div className="scroll gitLog">
              <button className="gitPoint" aria-pressed={!to} onClick={() => select('')}>
                <GitBranch size={17} />
                <span>
                  工作区 <small>{repo.changed.length} 项可见变更</small>
                </span>
              </button>
              {repo.log.map((c) => (
                <button
                  key={c.id}
                  aria-pressed={to === c.id}
                  className="gitPoint"
                  onClick={() => select(c.id)}
                >
                  <GitCommitHorizontal size={17} />
                  <span className="crop">
                    {c.title || '未命名提交'}
                    <small>
                      {short(c.id)}　{time(c.at, true)}
                    </small>
                  </span>
                </button>
              ))}
            </div>
            <div
              className="scroll gitRead"
              ref={pane}
              tabIndex={0}
              onKeyDown={(e) => {
                if (scrollReading(e.nativeEvent, e.currentTarget)) e.preventDefault()
              }}
            >
              {!to ? (
                <>
                  <div className="gitBanner">
                    <span>WORKTREE　/　{short(repo.head) || '首个提交前'}</span>
                    <h2>
                      {repo.changed.length
                        ? '有 ' + repo.changed.length + ' 项工作区变更'
                        : repo.excluded
                          ? '含未展示的变更'
                          : '工作区干净'}
                    </h2>
                    <small>
                      本地快照 · {repo.trees.length} 个可见工作树 · {repo.branches.length} 个已列出分支
                    </small>
                    <svg viewBox="0 0 220 86" fill="none" aria-hidden="true">
                      <path
                        d="M8 64H212M38 64C65 64 58 22 96 22H132C165 22 167 64 191 64"
                        stroke="currentColor"
                        strokeWidth="2"
                      />
                      {[
                        [22, 64],
                        [58, 59],
                        [94, 22],
                        [133, 22],
                        [183, 62],
                        [116, 64],
                      ].map(([x, y]) => (
                        <circle
                          key={x}
                          cx={x}
                          cy={y}
                          r={5}
                          fill="#0b293e"
                          stroke="currentColor"
                          strokeWidth={2}
                        />
                      ))}
                    </svg>
                  </div>
                  <h4>工作树</h4>
                  {repo.trees.map((t) => (
                    <button
                      key={t.path}
                      className="gitFile"
                      onClick={() => {
                        choose(t.path)
                        reset()
                      }}
                      disabled={repo.root === t.path}
                    >
                      <b>{t.branch}</b>
                      <span>{t.path}</span>
                      <ArrowUpRight size={14} />
                    </button>
                  ))}
                  <h4>本地分支</h4>
                  <div className="branchChips">
                    {repo.branches.map((b) => (
                      <button
                        key={b.name}
                        disabled={!repo.log.some((c) => c.id === b.id)}
                        title={b.id}
                        onClick={() => select(b.id)}
                      >
                        {b.name}　{short(b.id)}
                      </button>
                    ))}
                  </div>
                  <h4>
                    变更文件　<small>暂存区 / 工作区</small>
                  </h4>
                  {repo.changed.map((c) => (
                    <div key={c.name} className="gitFile">
                      <b>{c.kind}</b>
                      <span>{c.name}</span>
                    </div>
                  ))}
                  {!!repo.excluded && <small>另有 {repo.excluded} 项超出范围</small>}
                </>
              ) : (
                <>
                  <div className="gitBanner">
                    <span>
                      {short(from || current?.parent || '初始')}　→　{short(to)}
                    </span>
                    <h2>{current?.title}</h2>
                    <label>
                      <GitCompareArrows size={16} /> 比较基线{' '}
                      <select
                        aria-label="比较基线"
                        value={from}
                        onChange={(e) => {
                          base(e.target.value)
                          select(to)
                        }}
                      >
                        <option value="">第一父提交</option>
                        {repo.log.map((c) => (
                          <option key={c.id} value={c.id}>
                            {short(c.id)} · {c.title.slice(0, 36)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {file && (
                    <button className="btn gitBack" onClick={() => open('')}>
                      ← 变更文件　/　{file}
                    </button>
                  )}
                  {problem ? (
                    <p className="warn">{problem}</p>
                  ) : loading || !diff ? (
                    <Empty loading>读取差异</Empty>
                  ) : file ? (
                    <>
                      <pre className="gitPatch">
                        {diff.patch.split('\n').map((line, n) => (
                          <span key={n} data-op={line[0]}>
                            {line + '\n'}
                          </span>
                        ))}
                      </pre>
                      {diff.truncated && <small>仅显示前 90,000 字符</small>}
                    </>
                  ) : (
                    <>
                      <h4>
                        {files.length} 个可见文件　{diff.omitted > 0 && '已略过 ' + diff.omitted + ' 项'}
                      </h4>
                      {files.map((f) => (
                        <button
                          key={f.name}
                          className="gitFile"
                          onClick={() => {
                            busy(true)
                            open(f.name)
                          }}
                        >
                          <b>+{f.add}</b>
                          <em>−{f.del}</em>
                          <span>{f.name}</span>
                          <ArrowUpRight size={14} />
                        </button>
                      ))}
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </Modal>
  )
}
