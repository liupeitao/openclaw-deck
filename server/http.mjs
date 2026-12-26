import { gzip } from 'node:zlib'
import { promisify } from 'node:util'
const compress = promisify(gzip)
import http from 'node:http'
import { randomBytes } from 'node:crypto'
import { join, extname } from 'node:path'
import { readFile } from 'node:fs/promises'
import { safeError } from './board.mjs'

const secret = () => randomBytes(32).toString('hex')
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.woff2': 'font/woff2',
}
export async function serve({ board, port, root, logReader = () => [], idle = 0 }) {
  let code = secret(),
    ticket = secret(),
    host,
    active = Date.now()
  const expires = Date.now() + 180000
  const streams = new Set()
  board.emit = (name, data) => {
    const line = 'event: ' + name + '\ndata: ' + JSON.stringify(data) + '\n\n'
    for (const res of streams) {
      if (res.writableLength > 1048576) res.destroy()
      else res.write(line)
    }
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
    )
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Cache-Control', 'no-store')
    const end = (n, d = {}) => {
      res.writeHead(n, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(d))
    }
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== 'http://' + host) ||
      ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])
    )
      return end(403)
    const path = req.url.split('?')[0]
    try {
      if (req.method === 'GET' && !path.startsWith('/api/')) {
        const file = path === '/' ? 'index.html' : path.slice(1)
        if (!/^(assets\/)?[\w.-]+$/.test(file) || !mime[extname(file)]) return end(404)
        const content = await readFile(join(root, file)).catch(() => null)
        if (!content) return end(404)
        // Only Vite's content-hashed production bundles are immutable. Never cache HTML or API data.
        if (/^assets\/[\w.-]+-[a-zA-Z0-9_-]{8}\.(?:js|mjs|css|woff2?)$/.test(file))
          res.setHeader('Cache-Control', 'private, max-age=31536000, immutable')
        res.writeHead(200, { 'Content-Type': mime[extname(file)] })
        return res.end(content)
      }
      const auth = req.headers.authorization === 'Bearer ' + ticket
      if (path === '/api/events' && req.method === 'GET' && auth) {
        if (streams.size >= 12) return end(429)
        res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' })
        res.write('retry: 2500\n\n')
        streams.add(res)
        res.on('close', () => streams.delete(res))
        return
      }
      if (
        req.method !== 'POST' ||
        req.headers.origin !== 'http://' + host ||
        req.headers['content-type'] !== 'application/json'
      )
        return end(403)
      if (!auth && path !== '/api/auth') return end(401)
      let chunks = [],
        length = 0
      for await (const buf of req) {
        length += buf.length
        if (length > (path === '/api/send' ? 23 * 1024 * 1024 : 150000)) return end(413)
        chunks.push(buf)
      }
      const body = JSON.parse(Buffer.concat(chunks).toString())
      if (path === '/api/auth') {
        if (!code || body.code !== code || Date.now() > expires) return end(401)
        code = null
        return end(200, { ticket })
      }
      active = Date.now()
      if (path === '/api/audit') return end(200, { entries: logReader() })
      if (!/^\/api\/[a-z]+$/.test(path)) return end(404)
      // One connection for all four independent sections. Older clients still
      // receive one JSON object. No session details are broadcast on the event bus.
      if (path === '/api/sessioncontext' && body?.stream === true) {
        const send = (packet) => {
          if (res.destroyed || res.writableEnded) return
          if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' })
          res.write(JSON.stringify(packet) + '\n')
        }
        try {
          await board.handle('sessioncontext', body, send)
          send({ done: true })
        } catch (error) {
          if (!res.headersSent) throw error
          send({ invalid: true })
        }
        res.end()
        return
      }
      const started = performance.now()
      const data = await board.handle(path.slice(5), body)
      if (
        [
          '/api/commands',
          '/api/project',
          '/api/academy',
          '/api/agentpage',
          '/api/skills',
          '/api/arsenal',
          '/api/dossier',
          '/api/snapshot',
        ].includes(path)
      ) {
        const json = JSON.stringify(data)
        let bytes = json
        if (json.length > 4096 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
          bytes = await compress(json, { level: 3 })
          res.setHeader('Content-Encoding', 'gzip')
        }
        res.setHeader('X-Deck-Ms', Math.round(performance.now() - started))
        res.writeHead(200, { 'Content-Type': 'application/json', Vary: 'Accept-Encoding' })
        res.end(bytes)
      } else end(200, data)
    } catch (error) {
      end(400, { error: safeError(error) })
    }
  })
  await new Promise((ok, fail) => {
    server.once('error', fail)
    server.listen(port, '127.0.0.1', ok)
  })
  host = '127.0.0.1:' + server.address().port
  const tick = setInterval(() => {
    if (streams.size) {
      active = Date.now()
      for (const r of streams) r.write(': ping\n\n')
    }
    if (idle > 0 && Date.now() - active > idle) process.exit(0)
  }, 15000)
  tick.unref()
  return {
    url: 'http://' + host + '/#' + code,
    close: () => {
      clearInterval(tick)
      server.close()
      server.closeAllConnections()
    },
  }
}
