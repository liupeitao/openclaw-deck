import { useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Check, FileSearch, GitBranch, Orbit, Upload } from 'lucide-react'
import { api } from './api'
import { affected, questions, evidence } from './studyProof'
import type { Report } from './courseGraph'
import { Empty } from './ui'
import './studyLab.css'

type Repo = { root: string; head: string; changed: { name: string }[]; log: { id: string; title: string }[] }
export function StudyLab({
  data,
  privateMode,
  move,
  show,
}: {
  data: Report
  privateMode: boolean
  move: (file: string) => void
  show: (file: string, line: number) => void
}) {
  const quiz = useMemo(() => questions(data), [data])
  const key = 'oc.deck:course:answers:' + data.path
  const [solved, mark] = useState<string[]>(() => {
    if (!privateMode)
      try {
        const list = JSON.parse(localStorage.getItem(key) || '[]')
        if (Array.isArray(list)) return quiz.filter((q) => list.includes(q.id)).map((q) => q.id)
      } catch {}
    return []
  })
  const [at, pick] = useState(() =>
    Math.max(
      0,
      quiz.findIndex((q) => !solved.includes(q.id)),
    ),
  )
  const [choice, answer] = useState('')
  const [page, select] = useState('quiz')
  const [repo, set] = useState<Repo>(),
    [changed, change] = useState<string[]>(),
    [commit, compare] = useState('')
  const [error, warn] = useState(''),
    [coverage, save] = useState<Set<string>>()
  const [saved, persist] = useState(!privateMode)
  const q = quiz[at % quiz.length]
  const upload = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (page !== 'git') return
    let active = true
    change(undefined)
    warn('')
    async function load() {
      const root = repo || (await api<Repo>('project', { path: data.path }))
      if (!active) return
      if (!repo) set(root)
      const rows = commit
        ? (
            await api<{ files: { name: string }[] }>('project', {
              path: root.root,
              head: root.head,
              to: commit,
            })
          ).files
        : root.changed
      if (active)
        change(
          rows
            .map((f) => root.root + '/' + f.name)
            .filter((p) => p.startsWith(data.path + '/'))
            .map((p) => p.slice(data.path.length + 1)),
        )
    }
    void load().catch((e) => {
      if (active) warn(e.message)
    })
    return () => {
      active = false
    }
  }, [page, commit, data.path])
  const impacts = useMemo(() => affected(data, changed || []), [data, changed])
  function submit(file: string) {
    answer(file)
    if (file !== q.to || solved.includes(q.id)) return
    const next = [...solved, q.id]
    mark(next)
    if (!privateMode)
      try {
        localStorage.setItem(key, JSON.stringify(next))
      } catch {
        persist(false)
      }
  }
  async function loadReport(file?: File) {
    if (!file) return
    save(undefined)
    warn('')
    try {
      if (file.size > 8 * 1024 * 1024) throw Error('请选择不超过 8 MiB 的 V8 覆盖率文件')
      save(evidence(data, JSON.parse(await file.text())))
    } catch (e) {
      warn(e instanceof SyntaxError ? 'JSON 无法解析' : (e as Error).message)
    }
  }
  return (
    <div className="lab">
      <div className="labTabs">
        {[
          ['quiz', '读码自测'],
          ['git', '变更影响'],
          ['runtime', '运行证据'],
        ].map(([value, label]) => (
          <button
            key={value}
            aria-pressed={page === value}
            onClick={() => {
              warn('')
              select(value)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {error && <p className="warn">{error}</p>}
      {page === 'quiz' ? (
        q ? (
          <>
            <small>
              第 {at + 1} 题　·　已掌握 {solved.length} / {quiz.length}　{saved ? '本机记录' : '仅本次练习'}
            </small>
            <div className="labSteps">
              {quiz.map((n, i) => (
                <button
                  key={n.id}
                  data-ok={solved.includes(n.id)}
                  aria-pressed={q === n}
                  onClick={() => {
                    pick(i)
                    answer('')
                  }}
                >
                  {solved.includes(n.id) ? <Check size={14} /> : i + 1}
                </button>
              ))}
            </div>
            <h3>{q.from}</h3>
            <p>图谱记录的第 {q.line} 行导入指向哪个文件？</p>
            {q.choices.map((name) => (
              <button
                key={name}
                className="sheetRow"
                data-result={choice === name ? (choice === q.to ? 'yes' : 'no') : ''}
                onClick={() => submit(name)}
              >
                <GitBranch size={16} /> {name}
              </button>
            ))}
            <p role="status">
              {choice
                ? choice === q.to
                  ? '答对了。静态导入关系不能证明该路径实际运行过。'
                  : '再试一次，可以查看导入行或回到引用图。'
                : ''}
            </p>
            <div className="labTabs">
              <button onClick={() => show(q.from, q.line)}>
                <BookOpen size={14} />
                看证据 L{q.line}
              </button>
              <button onClick={() => move(q.from)}>引用图</button>
              <button
                disabled={quiz.length < 2}
                onClick={() => {
                  pick((at + 1) % quiz.length)
                  answer('')
                }}
              >
                下一题 →
              </button>
            </div>
          </>
        ) : (
          <Empty>采样结果中没有适合出题的明确导入关系</Empty>
        )
      ) : page === 'git' ? (
        <>
          <small>按当前采样图谱反向追踪两层引用。历史提交只提供文件范围，已删除或未采样文件无法定位。</small>
          {repo && (
            <select value={commit} onChange={(e) => compare(e.target.value)} aria-label="分析变更范围">
              <option value="">当前工作区</option>
              {repo.log.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id.slice(0, 8)} · {c.title.slice(0, 40)}
                </option>
              ))}
            </select>
          )}
          {changed ? (
            <>
              <p>
                范围内 {changed.length} 项变更　·　关联 {impacts.length} 个采样文件
              </p>
              {impacts.map((n) => (
                <button className="sheetRow" key={n.path} onClick={() => move(n.path)}>
                  <FileSearch size={16} />
                  <span>
                    {n.path}
                    <small>{n.depth ? '第 ' + n.depth + ' 层 · 引用了 ' + n.via : '变更文件'}</small>
                  </span>
                </button>
              ))}
            </>
          ) : (
            !error && <Empty loading>读取本地变更</Empty>
          )}
        </>
      ) : (
        <>
          <p>
            导入一次测试产生的 V8 覆盖率
            JSON。只在本页面解析，关闭后清除。只匹配文件路径与本仓库完全一致、函数首个范围计数为正的条目。
          </p>
          <input
            hidden
            ref={upload}
            type="file"
            accept=".json"
            onChange={(e) => {
              void loadReport(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <button className="sheetOk" onClick={() => upload.current?.click()}>
            <Upload size={15} />
            读取本机覆盖率
          </button>
          {coverage && (
            <>
              <p>
                本次覆盖率命中 {coverage.size}{' '}
                个采样文件。文件命中无法证明特定调用边执行过，未命中也可能是版本或路径差异。
              </p>
              {Array.from(coverage).map((path) => (
                <button className="sheetRow" key={path} onClick={() => move(path)}>
                  <Orbit size={15} />
                  {path}
                </button>
              ))}
            </>
          )}
        </>
      )}
    </div>
  )
}
