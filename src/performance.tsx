import { useEffect, useRef, useState } from 'react'
import { historyReads, lists } from './cache'
import { frames } from './renderStats'
import './performance.css'

type Heap = { memory?: { usedJSHeapSize: number } }
function sample() {
  const { hits, reads } = lists.stats
  const total = reads + historyReads.stats.reads
  const heap = (performance as Performance & Heap).memory?.usedJSHeapSize
  return {
    heap: heap ? Math.round(heap / 1048576) + ' MiB' : '—',
    hits: total ? Math.round(((hits + historyReads.stats.hits) * 100) / total) + '%' : '—',
    calls: frames.calls,
    triangles: Math.round(frames.triangles / 1000),
  }
}

export function PerformanceBar({ sync, flat, panel }: { sync?: number; flat: boolean; panel: boolean }) {
  const node = useRef<HTMLDivElement>(null)
  const [values, set] = useState(() => ({ ...sample(), fps: '—' }))
  useEffect(() => {
    let at = performance.now(),
      prev = frames.count
    const reset = () => {
      at = performance.now()
      prev = frames.count
    }
    const timer = setInterval(() => {
      if (document.hidden) return
      const elapsed = performance.now() - at
      if (elapsed < 500) return
      const fps = Math.round(((frames.count - prev) * 1000) / elapsed)
      set({ ...sample(), fps: flat || !fps ? '—' : String(fps) })
      reset()
    }, 1000)
    document.addEventListener('visibilitychange', reset)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', reset)
    }
  }, [flat])
  // A manual popover stays visible above native modal backdrops without taking focus.
  useEffect(() => {
    const el = node.current
    if (!el?.showPopover) return
    const show = () => {
      if (!el.isConnected) return
      el.hidePopover()
      el.showPopover()
    }
    const observer = new MutationObserver((records) => {
      if (records.some((r) => r.target instanceof HTMLDialogElement)) show()
    })
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] })
    show()
    return () => {
      observer.disconnect()
      if (el.isConnected) el.hidePopover()
    }
  }, [])
  return (
    <div
      ref={node}
      className={'perfBar' + (panel ? ' inPanel' : '')}
      popover="manual"
      aria-label="性能监视器"
      aria-live="off"
    >
      <span>
        <b>{values.fps}</b> FPS
      </span>
      <span>
        绘制 <b>{flat ? '—' : values.calls}</b>
      </span>
      <span className="perfDetail">
        三角面 <b>{flat ? '—' : values.triangles + 'k'}</b>
      </span>
      <span>
        JS 堆 <b>{values.heap}</b>
      </span>
      <span>
        同步 <b>{sync == null ? '—' : sync + ' ms'}</b>
      </span>
      <span>
        缓存 <b>{values.hits}</b>
      </span>
      <kbd>F8</kbd>
    </div>
  )
}
