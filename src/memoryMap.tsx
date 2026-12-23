import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, BookOpen, Download, FileText, Orbit, Radio } from 'lucide-react'
import { api, matches, time, type Agent } from './api'
import { Empty, Modal, SearchBox } from './ui'
import { labels, type Order } from './orders'
import './memoryMap.css'

type RecordFile = { name: string; size?: number; missing?: boolean; updated?: number }
type Part = { text: string; truncated: boolean; error?: string }
type Point = { id: string; title: string; kind: 'file' | 'order'; body: string; meta: string; item?: Order }

export function MemoryMap({
  agent,
  files,
  orders,
  close,
  locate,
  inspect,
}: {
  agent: Agent
  files: RecordFile[]
  orders: Order[]
  close: () => void
  locate: (file: string) => void
  inspect: (ref: string) => void
}) {
  const [query, search] = useState(''),
    [choice, pick] = useState('')
  const [parts, add] = useState<Record<string, Part>>({})
  const names = files.filter((f) => !f.missing).map((f) => f.name)
  const source = JSON.stringify(names)
  useEffect(() => {
    let active = true
    const names = JSON.parse(source) as string[]
    let next = 0
    async function load() {
      while (active && next < names.length && next < 20) {
        const name = names[next++]
        try {
          const r = await api('guide', { agent: agent.id, name })
          if (active) add((old) => ({ ...old, [name]: { text: r.content, truncated: r.truncated } }))
        } catch (e) {
          if (active)
            add((old) => ({ ...old, [name]: { text: '', truncated: false, error: (e as Error).message } }))
        }
      }
    }
    void load()
    void load()
    return () => {
      active = false
    }
  }, [source, agent.id])
  const nodes = useMemo(() => {
    const points: Point[] = [
      ...files
        .filter((f) => !f.missing)
        .map((f) => ({
          id: f.name,
          title: f.name,
          kind: 'file' as const,
          body: parts[f.name]?.text || '',
          meta: [f.updated ? time(f.updated, true) : '', f.size != null ? f.size + ' B' : '']
            .filter(Boolean)
            .join(' · '),
        })),
      ...orders
        .filter((o) => o.agent === agent.id || o.to === agent.id)
        .map((item) => ({
          id: item.ref,
          title: item.text || item.title || '指令 ' + item.ref.slice(0, 8),
          kind: 'order' as const,
          body: item.text || '',
          meta: (labels[item.state] || item.state) + ' · ' + time(item.at, true),
          item,
        })),
    ]
    return points.filter((n) => matches(query, n.title, n.body, n.meta))
  }, [query, files, parts, orders, agent.id])
  const selected = nodes.find((n) => n.id === choice) || nodes[0]
  const [page, go] = useState(0)
  const sector = Math.min(page, Math.max(0, Math.ceil(nodes.length / 8) - 1))
  const visible = nodes.slice(sector * 8, sector * 8 + 8).map((n, i, a) => {
    const angle = (i * Math.PI * 2) / a.length - Math.PI / 2
    return { ...n, x: 50 + Math.cos(angle) * 34, y: 50 + Math.sin(angle) * 39 }
  })
  const focus = visible.find((n) => n.id === selected?.id) || visible[0]
  const refs = focus ? names.filter((n) => n !== focus.id && focus.body.includes(n)) : []
  const text = focus?.body || ''
  const loc = Math.max(0, text.toLowerCase().indexOf(query.trim().toLowerCase()))
  const jump = (id: string) => {
    search('')
    go(Math.floor(names.indexOf(id) / 8))
    pick(id)
  }
  return (
    <Modal title={agent.name + '　/　记忆星图'} variant="memoryMap" onClose={close}>
      <div
        className="mapBar"
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.altKey || !focus) return
          if (e.key === 'Enter') {
            e.preventDefault()
            if (focus.item) inspect(focus.id)
            else locate(focus.id)
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            const i =
              (nodes.findIndex((n) => n.id === focus.id) + (e.key === 'ArrowDown' ? 1 : -1) + nodes.length) %
              nodes.length
            go(Math.floor(i / 8))
            pick(nodes[i].id)
          }
        }}
      >
        <SearchBox
          value={query}
          change={(s) => {
            search(s)
            go(0)
            pick('')
          }}
          hint="搜引导正文和指令摘要 · ↑ ↓ 选择 · Enter 打开原文"
        />
        <small>
          {Object.keys(parts).length} / {Math.min(names.length, 20)} 份引导已检查
        </small>
      </div>
      {!focus ? (
        <Empty>未找到匹配的引导文件或近期任务</Empty>
      ) : (
        <div className="starSplit">
          <div className="sky">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" aria-hidden="true">
              {[12, 24, 36, 47].map((n) => (
                <circle key={n} cx="50" cy="50" r={n} />
              ))}
              {visible.map((n) => (
                <path
                  key={n.id}
                  data-hot={focus.id === n.id}
                  d={'M 50 50 Q ' + (n.x > 50 ? 58 : 42) + ' ' + n.y + ' ' + n.x + ' ' + n.y}
                />
              ))}
              {visible
                .filter((n) => refs.includes(n.id))
                .map((n) => (
                  <path
                    className="refArc"
                    key={n.id}
                    d={
                      'M ' +
                      focus.x +
                      ' ' +
                      focus.y +
                      ' Q ' +
                      (focus.x + n.x > 100 ? 100 : 0) +
                      ' 50 ' +
                      n.x +
                      ' ' +
                      n.y
                    }
                  />
                ))}
            </svg>
            <div className="starCore">
              <Orbit size={31} />
              <b className="crop">{agent.name}</b>
            </div>
            {visible.map((n) => (
              <button
                key={n.id}
                className="guidePoint"
                style={{ left: n.x + '%', top: n.y + '%' }}
                data-kind={n.kind}
                aria-pressed={focus.id === n.id}
                onClick={() => pick(n.id)}
                title={n.title}
              >
                {n.item ? <Radio size={16} /> : <FileText size={16} />}
                <span className="crop">{n.title}</span>
              </button>
            ))}
            <div className="starPager">
              <button
                disabled={!sector}
                onClick={() => {
                  go(sector - 1)
                  pick('')
                }}
              >
                ←
              </button>
              {sector + 1} / {Math.ceil(nodes.length / 8)}
              <button
                disabled={(sector + 1) * 8 >= nodes.length}
                onClick={() => {
                  go(sector + 1)
                  pick('')
                }}
              >
                →
              </button>
            </div>
          </div>
          <div className="starInfo scroll" key={focus.id}>
            <small>
              {focus.item ? '近期指令' : '引导文件'}　{focus.meta}
            </small>
            <h3>{focus.title}</h3>
            {focus.item ? (
              <p>
                {focus.item.agent}
                {focus.item.to ? ' → ' + focus.item.to : ''}　·　{focus.item.toolCount || 0} 次工具调用
              </p>
            ) : (
              <>
                <p>
                  {parts[focus.id]?.error ||
                    text.slice(Math.max(0, loc - 75), loc + 480) ||
                    (!parts[focus.id] ? '可打开原文查看' : '空文件')}
                </p>
                {text.length > loc + 480 && <small>已节选</small>}
                {parts[focus.id]?.truncated && <small>仅索引引导文件的前 180,000 字符</small>}
              </>
            )}
            <button className="btn" onClick={() => (focus.item ? inspect(focus.id) : locate(focus.id))}>
              {focus.item ? '查看回复与附件' : '打开引导原文'}
              <ArrowUpRight size={14} />
            </button>
            {refs.length > 0 && (
              <>
                <h4>提及的文件</h4>
                {refs.map((n) => (
                  <button className="btn" key={n} onClick={() => jump(n)}>
                    <BookOpen size={14} />
                    {n}
                  </button>
                ))}
              </>
            )}
            <h4>星图说明</h4>
            <small>
              青色为角色归属，金色虚线表示选中内容中出现了文件名。紫色为近期已发指令。正文索引仅在当前窗口临时保留，最多读取
              20 份引导。
            </small>
          </div>
        </div>
      )}
    </Modal>
  )
}

export function SkillDraft({ order, answer }: { order: Order; answer: string }) {
  const [open, show] = useState(false)
  const [name, set] = useState('task-' + order.ref.slice(0, 8))
  const [description, describe] = useState('')
  const [procedure, edit] = useState('')
  const [checked, verify] = useState(false)
  const valid =
    /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) && name.length <= 64 && !!description.trim() && !!procedure.trim()
  const markdown = [
    '---',
    'name: ' + name,
    'description: ' + JSON.stringify(description.trim()),
    '---',
    '',
    '# ' + name,
    '',
    '## 操作步骤',
    '',
    procedure.trim(),
    '',
    '## 验收',
    '',
    '- 对照输入目标检查产物和验证记录。',
    '- 报告已核实的结果和未完成的事项。',
    '',
  ].join('\n')
  function save() {
    if (!checked || !valid) return
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'SKILL.md'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1200)
  }
  return (
    <>
      <button className="btn" onClick={() => show(true)}>
        整理为技能
      </button>
      {open && (
        <Modal title="技能草稿　/　SKILL.md" variant="skillDraft" onClose={() => show(false)}>
          <div className="scroll" onChange={() => verify(false)}>
            <small>
              来源　{order.agent} · {time(order.at, true)}　仅导出草稿，不会安装或发送。
            </small>
            <label>
              名称 · 小写英文、数字、短横线
              <input value={name} onChange={(e) => set(e.target.value)} maxLength={64} />
            </label>
            <label>
              用途和触发条件
              <input
                aria-label="用途和触发条件"
                value={description}
                onChange={(e) => describe(e.target.value)}
                maxLength={500}
              />
            </label>
            <label>
              可复用的步骤
              <textarea value={procedure} maxLength={20000} onChange={(e) => edit(e.target.value)} rows={7} />
            </label>
            <button
              className="btn"
              disabled={!!procedure}
              onClick={() => {
                edit(answer.slice(0, 20000))
                verify(false)
              }}
            >
              引用本轮回复作为初稿
            </button>
            <details>
              <summary>预览 Markdown</summary>
              <pre>{markdown}</pre>
            </details>
          </div>
          <div className="tools">
            <label>
              <input type="checkbox" checked={checked} onChange={(e) => verify(e.target.checked)} />{' '}
              已核对步骤并移除私密信息
            </label>
            <button className="btn primary" disabled={!valid || !checked} onClick={save}>
              <Download size={15} />
              导出 SKILL.md
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
