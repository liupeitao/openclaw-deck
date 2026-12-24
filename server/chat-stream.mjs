// Gateway chat events alternate between full projections and compact deltas.
// Keep the browser contract cumulative so a coalesced paint never loses text.
const limit = 65000
function snapshot(m) {
  if (typeof m?.content === 'string') return m.content
  if (Array.isArray(m?.content))
    return m.content
      .filter((p) => p?.type === 'text' && typeof p.text === 'string')
      .map((p) => p.text)
      .join('\n')
  return typeof m?.text === 'string' ? m.text : undefined
}

export class ChatStreams {
  #runs = new Map()
  clear(id) {
    if (!id) this.#runs.clear()
    else for (const [key, row] of this.#runs) if (row.id === id) this.#runs.delete(key)
  }
  read(id, sid, run, event) {
    const key = JSON.stringify([id, run])
    const prior = this.#runs.get(key)
    const active = event.state === 'delta'
    const seq = Number.isSafeInteger(event.seq) ? event.seq : undefined
    if (prior?.sid && sid && prior.sid !== sid) return
    if (active && (prior?.ended || (seq != null && prior?.seq != null && seq <= prior.seq))) return
    const full = snapshot(event.message)
    const part = typeof event.deltaText === 'string' ? event.deltaText : undefined
    if (active && full == null && part == null) return
    // A snapshot may carry the last delta too. Never append it twice or trim
    // a token boundary: spaces and indentation matter for Markdown and code.
    const append = full == null && part != null && !event.replace
    const prefix = append ? prior?.text || '' : ''
    const text =
      prefix + (full ?? part ?? '').slice(0, limit - prefix.length).replace(/[\x00-\x08\x0B-\x1F]/g, '')
    if (run) {
      this.#runs.delete(key)
      this.#runs.set(key, {
        id,
        sid: sid ?? prior?.sid,
        seq: seq ?? prior?.seq,
        text: active ? text : '',
        ended: !active,
      })
      if (this.#runs.size > 96) this.#runs.delete(this.#runs.keys().next().value)
    }
    // A blank replacement retires the old prefix, often just before a final.
    const visible = /[\uD800-\uDBFF]$/.test(text) ? text.slice(0, -1) : text
    if (active && (!visible || visible === prior?.text)) return
    return visible
  }
}
