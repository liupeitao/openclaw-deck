import { lists } from './cache'
import { useEffect, useState } from 'react'
import { CalendarClock, Pause, Play, Power, RefreshCw } from 'lucide-react'
import { api, failed, matches, requestId, status, time, type Job, type Run } from './api'
import { Duration, Empty, Modal, SearchBox } from './ui'
export function Schedules({
  cursor,
  move,
  query,
  search,
  filter,
  setFilter,
  jobs,
  loading,
  close,
  choose,
  refresh,
}: {
  cursor: string
  move: (id: string) => void
  query: string
  search: (value: string) => void
  filter: number
  setFilter: (i: number) => void
  jobs: Job[]
  loading: boolean
  close: () => void
  choose: (j: Job) => void
  refresh: () => void
}) {
  const filtered = jobs.filter(
    (j) =>
      matches(query, j.name, j.agent, j.schedule) && [true, j.enabled, failed(j.status), !j.enabled][filter],
  )
  return (
    <Modal
      initialRow={cursor}
      onHighlight={move}
      title={'定时任务  /  ' + (loading ? '…' : jobs.length)}
      onClose={close}
    >
      <div className="tools">
        <SearchBox value={query} change={search} hint="搜索任务、智能体或执行计划" />
        <button className="ico" title="刷新" onClick={refresh}>
          <RefreshCw size={17} />
        </button>
      </div>
      <div className="tabs">
        {['全部', '已启用', '异常', '已暂停'].map((t, i) => (
          <button key={i} className={filter === i ? 'on' : ''} onClick={() => setFilter(i)}>
            {t}
          </button>
        ))}
      </div>
      <div className="scroll list">
        {filtered.map((j) => (
          <button key={j.id} data-path={'j:' + j.id} className="row job" onClick={() => choose(j)}>
            <CalendarClock className={j.enabled ? 'cyan' : 'muted'} size={19} />
            <span className="crop fill">
              <strong>{j.name}</strong>
              <small>
                {j.agent} · {j.schedule}
              </small>
            </span>
            <span className={'state ' + (failed(j.status) ? 'coral' : j.enabled ? 'mint' : '')}>
              {j.enabled ? status(j.status) : '已暂停'}
            </span>
            <span className="next">
              {j.enabled ? '下次运行' : '上次运行'}
              <time>{time(j.enabled ? j.next : j.last, true)}</time>
            </span>
          </button>
        ))}
        {!filtered.length && (
          <Empty loading={loading}>{loading ? '正在同步定时任务' : '没有匹配的任务'}</Empty>
        )}
      </div>
    </Modal>
  )
}

export function JobPanel({
  job: j,
  write,
  close,
  confirmAction,
  refresh,
}: {
  job: Job
  write: boolean
  close: () => void
  refresh: () => void
  confirmAction: (title: string, detail: string, fn: () => Promise<void>) => void
}) {
  const key = 'runs:' + j.id
  const stamp = JSON.stringify([j.last, j.status, j.rev])
  const [runs, set] = useState<Run[] | undefined>(() => lists.get<{ runs: Run[] }>(key, 5000, stamp)?.runs),
    [error, fail] = useState(''),
    [n, reload] = useState(0)
  useEffect(() => {
    let closed = false
    lists
      .read(key, () => api<{ runs: Run[] }>('runs', { id: j.id }), 5000, stamp)
      .then((r) => {
        if (!closed) {
          set(r.runs)
          fail('')
        }
      })
      .catch((e) => {
        if (!closed) fail(e.message)
      })
    return () => {
      closed = true
    }
  }, [key, stamp, n])
  function mutate(run: boolean) {
    const action = run ? '立即运行' : j.enabled ? '暂停任务' : '恢复任务'
    confirmAction(
      action,
      '「' +
        j.name +
        '」' +
        (run
          ? ' 将按原任务权限执行，可能消耗额度或向配置的渠道投递结果。'
          : j.enabled
            ? ' 将不再按计划触发，正在执行的运行不受影响。'
            : ' 将恢复按计划运行，可能触发外部投递。'),
      async () => {
        await api(run ? 'run' : 'toggle', {
          id: j.id,
          enabled: !j.enabled,
          rev: j.rev,
          confirm: true,
          requestId: requestId(),
        })
        refresh()
        lists.drop(key)
        reload((i) => i + 1)
      },
    )
  }
  return (
    <Modal title={j.name} onClose={close}>
      <div className="jobInfo">
        <div>
          <small>执行智能体</small>
          <b>{j.agent}</b>
        </div>
        <div>
          <small>执行计划</small>
          <b>{j.schedule}</b>
        </div>
        <div>
          <small>下次运行</small>
          <b>{j.enabled ? time(j.next, true) : '已暂停'}</b>
        </div>
      </div>
      <div className="tools">
        <button className="btn" onClick={() => mutate(false)} disabled={!write}>
          {j.enabled ? <Pause size={15} /> : <Power size={15} />}
          {j.enabled ? '暂停任务' : '恢复任务'}
        </button>
        <button
          className="btn primary"
          onClick={() => mutate(true)}
          disabled={!write || !j.enabled || j.status === 'running'}
        >
          <Play size={15} />
          立即运行
        </button>
        <i className="fill" />
        <button
          className="ico"
          title="刷新历史"
          onClick={() => {
            lists.drop(key)
            reload((v) => v + 1)
          }}
        >
          <RefreshCw size={16} />
        </button>
      </div>
      {!write && <p className="warn">定时任务只读</p>}
      <div className="scroll history">
        {j.error && failed(j.status) && <p className="warn">{j.error}</p>}
        <h3>最近 30 次运行</h3>
        {error ? (
          <p className="warn">{error}</p>
        ) : !runs?.length ? (
          <Empty loading={!runs}>{runs ? '暂无运行记录' : '读取运行记录'}</Empty>
        ) : (
          runs.map((r, i) => (
            <details key={i}>
              <summary>
                <time>{time(r.time, true)}</time>
                <span className={failed(r.status) ? 'coral' : 'mint'}>{status(r.status)}</span>
                <Duration ms={r.duration} />
              </summary>
              <p className="plain">{r.text || '本次运行没有摘要'}</p>
            </details>
          ))
        )}
      </div>
    </Modal>
  )
}
