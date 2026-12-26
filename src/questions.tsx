import { useEffect, useState } from 'react'
import { CircleHelp, RefreshCw, Send } from 'lucide-react'
import { api, type Session, type ToolCall } from './api'
import { Rich } from './content'
import './questions.css'

type Item = {
  header: string
  title: string
  many: boolean
  optional: boolean
  other: boolean
  lines: boolean
  options: { label: string; description: string }[]
}
type Prompt = { ref: string; expires?: number; special: boolean; message: string; items: Item[] }
type Response = { choices: number[]; custom: string }

function QuestionForm({
  prompt,
  session,
  locked,
  refresh,
}: {
  prompt: Prompt
  session: Session
  locked: boolean
  refresh: () => void
}) {
  const [values, set] = useState<Response[]>(() => prompt.items.map(() => ({ choices: [], custom: '' })))
  const [sending, send] = useState(false),
    [error, warn] = useState('')
  const ready = prompt.items.every(
    (q, i) => q.optional || values[i].choices.length || values[i].custom.trim(),
  )
  const change = (i: number, response: Response) => set((v) => v.map((r, j) => (i === j ? response : r)))
  async function submit() {
    if (!ready || locked || sending || prompt.special) return
    send(true)
    warn('')
    try {
      await api('answer', {
        id: session.id,
        generation: session.generation,
        ref: prompt.ref,
        responses: values,
        confirm: true,
      })
      refresh()
    } catch (e) {
      warn((e as Error).message)
      send(false)
    }
  }
  return (
    <section className="pendingQuestion scroll" aria-label="智能体提问">
      <div>
        <CircleHelp size={17} />
        <strong>等待你的回答</strong>
        <button className="ico" title="刷新问题" onClick={refresh}>
          <RefreshCw size={14} />
        </button>
        {!prompt.special && (
          <button className="btn primary" disabled={locked || !ready || sending} onClick={submit}>
            <Send size={14} />
            {locked ? '当前只读' : sending ? '提交中…' : '提交回答'}
          </button>
        )}
      </div>
      {prompt.message && <p>{prompt.message}</p>}
      {prompt.items.map((q, i) => {
        const v = values[i]
        return (
          <fieldset key={i} disabled={sending || locked}>
            <legend>
              {q.header}
              {q.many ? ' · 可多选' : ''}
              {q.optional ? ' · 可选' : ''}
            </legend>
            <Rich text={q.title} />
            {q.options.map((o, j) => {
              const selected = v.choices.includes(j)
              return (
                <label key={j} className={selected ? 'on' : ''}>
                  <input
                    type={q.many ? 'checkbox' : 'radio'}
                    name={prompt.ref + i}
                    checked={selected}
                    onChange={() =>
                      change(i, {
                        choices: q.many
                          ? selected
                            ? v.choices.filter((n) => n !== j)
                            : [...v.choices, j]
                          : [j],
                        custom: q.many ? v.custom : '',
                      })
                    }
                  />
                  <span>
                    {o.label}
                    {o.description && <small>{o.description}</small>}
                  </span>
                </label>
              )
            })}
            {q.other && (
              <textarea
                value={v.custom}
                aria-label={q.header + ' 自填回答'}
                placeholder={q.options.length ? '其他回答…' : '输入回答…'}
                rows={q.lines ? 3 : 1}
                maxLength={4096}
                onChange={(e) => change(i, { choices: q.many ? v.choices : [], custom: e.target.value })}
              />
            )}
          </fieldset>
        )
      })}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}

export function Questions({
  session,
  locked,
  signal,
}: {
  session: Session
  locked: boolean
  signal?: string
}) {
  const [prompt, show] = useState<Prompt>()
  const [revision, bump] = useState(0)
  const [failed, warn] = useState(false)
  const { id, generation } = session
  function refresh() {
    bump((n) => n + 1)
  }
  useEffect(() => {
    function changed(e: Event) {
      const target = (e as CustomEvent).detail
      if (!target || target === id) refresh()
    }
    window.addEventListener('deck-questions', changed)
    return () => window.removeEventListener('deck-questions', changed)
  }, [id])
  useEffect(() => {
    let active = true,
      timer: number | undefined
    api<{ prompts: Prompt[] }>('questions', { id, generation })
      .then(({ prompts }) => {
        if (!active) return
        const next = prompts[0]
        show(next)
        warn(false)
        if (next?.expires)
          timer = window.setTimeout(
            refresh,
            Math.min(2147483647, Math.max(500, next.expires - Date.now() + 100)),
          )
      })
      .catch(() => {
        if (active) {
          warn(true)
          show(undefined)
        }
      })
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [revision, id, generation, signal])
  if (!prompt)
    return failed && signal ? (
      <button className="btn" onClick={refresh}>
        暂时无法读取提问，点击重试
      </button>
    ) : null
  return <QuestionForm key={prompt.ref} prompt={prompt} session={session} locked={locked} refresh={refresh} />
}

// The transcript can describe a past question but never authorizes a live answer.
export function Asked({ calls }: { calls: ToolCall[] }) {
  return (
    <>
      {calls
        .filter((t) => t.name === 'ask_user' && t.phase !== 'running')
        .map((t, index) => {
          try {
            const data = JSON.parse(t.args)
            const questions = Array.isArray(data.questions) ? data.questions : [data.requiredAction]
            const titles = questions
              .slice(0, 12)
              .filter((q: any) => !q?.isSecret && !q?.secretStore)
              .map((q: any) => q?.question || q?.instructions || q?.title)
              .filter((s: unknown) => typeof s === 'string')
            if (!titles.length) return null
            return (
              <div key={t.id || index} className="asked">
                <CircleHelp size={15} />
                <div>
                  <b>智能体提问</b>
                  {titles.map((title: string, i: number) => (
                    <p key={i}>{title}</p>
                  ))}
                </div>
              </div>
            )
          } catch {
            return null
          }
        })}
    </>
  )
}
