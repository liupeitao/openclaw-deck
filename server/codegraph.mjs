import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const worker = fileURLToPath(new URL('./codegraph-worker.cjs', import.meta.url))
const sdk = fileURLToPath(new URL('../node_modules/@colbymchenry/', import.meta.url))
const fallback = (reason) => ({ state: 'fallback', reason })

// The indexer never sees a repository root or the gateway environment. Feed it
// only the exact text that passed Library.read, in a disposable private directory.
export async function buildGraph(sources) {
  const temp = await mkdtemp(join(tmpdir(), 'deck-codegraph-'))
  try {
    return await new Promise((resolve, reject) => {
      const child = fork(worker, [], {
        cwd: temp,
        env: { HOME: temp, TMPDIR: temp, DO_NOT_TRACK: '1' },
        execArgv: [
          '--liftoff-only',
          '--max-old-space-size=512',
          '--permission',
          '--allow-fs-read=' + sdk,
          '--allow-fs-read=' + temp,
          '--allow-fs-write=' + temp,
        ],
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        serialization: 'advanced',
      })
      let result
      const timer = setTimeout(() => {
        result = fallback('索引超时')
        child.kill('SIGKILL')
      }, 45000)
      child.once('message', (message) => {
        result = message
      })
      child.once('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
      child.once('exit', (code) => {
        clearTimeout(timer)
        resolve(result?.state === 'fallback' || (code === 0 && result) ? result : fallback('索引中断'))
      })
      child.send(sources, (error) => {
        if (error) child.kill()
      })
    })
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 3 })
  }
}

// Keep a short hand-off between the instant course and its background analysis.
// A result belongs to one Board, path and immutable snapshot, never just a pathname.
export class GraphJobs {
  pending = new Map()
  running = 0

  start(path, sources, apply) {
    if (!sources.length) return fallback('没有可解析的源码')
    if (this.running >= 2) return fallback('索引繁忙，请稍后刷新')
    if (this.pending.size >= 4) {
      const completed = [...this.pending].find(([, job]) => job.done)
      if (completed) this.pending.delete(completed[0])
    }
    const id = randomUUID()
    this.running++
    const promise = buildGraph(sources)
      .then((result) => (result.state === 'ready' ? apply(result) : { graph: result }))
      .catch(() => ({ graph: fallback('无法建立本地索引') }))
      .finally(() => {
        this.running--
        const job = this.pending.get(id)
        if (job) job.done = true
        setTimeout(() => this.pending.delete(id), 30000).unref()
      })
    this.pending.set(id, { path, promise })
    return { state: 'pending', id }
  }
  async take(path, id) {
    const job = this.pending.get(id)
    if (!job || job.path !== path) throw new Error('图谱已失效，请重新分析')
    return job.promise
  }
}
