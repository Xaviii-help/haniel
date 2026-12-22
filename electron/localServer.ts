// The app's own little server on 127.0.0.1:5199: serves the built page and passes requests on to
// HANIEL's server and Ollama, exactly as the Vite dev server did, plus the memory vault.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { connect } from 'node:net'
import { extname, join, normalize, resolve, sep } from 'node:path'
import type { Vault } from '../server/vault.ts'
import { handleVault } from '../server/vaultPlugin.ts'

export type RouteKind = 'api' | 'ollama' | 'vault' | 'persona' | 'static'

export function routeFor(url: string): { kind: RouteKind; path: string } {
  const at = (prefix: string) => url === prefix || url.startsWith(prefix + '/') || url.startsWith(prefix + '?')
  if (at('/v1') || at('/api') || at('/health')) return { kind: 'api', path: url }
  if (at('/ollama')) return { kind: 'ollama', path: url.slice('/ollama'.length) || '/' }
  if (at('/vault')) return { kind: 'vault', path: url.slice('/vault'.length) || '/' }
  if (url === '/persona') return { kind: 'persona', path: url }
  return { kind: 'static', path: url }
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.wav': 'audio/wav', '.webm': 'audio/webm', '.mp3': 'audio/mpeg',
}

export interface LocalServerOptions { distDir: string; apiTarget: string; ollamaTarget: string; vault: Vault; /** HANIEL's personality file (SOUL.md) */ personaFile?: string }

function serveStatic(root: string, path: string, res: ServerResponse) {
  let rel: string
  try { rel = decodeURIComponent(path.split('?')[0]) } catch { res.statusCode = 400; res.end(); return }
  if (rel === '/' || rel === '') rel = '/index.html'
  const file = resolve(root, '.' + normalize(rel))
  if (file !== root && !file.startsWith(root + sep)) { res.statusCode = 404; res.end('not found'); return }
  if (!existsSync(file) || !statSync(file).isFile()) { res.statusCode = 404; res.end('not found'); return }
  res.setHeader('Content-Type', TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream')
  res.setHeader('Cache-Control', 'no-cache')
  createReadStream(file).pipe(res)
}

function proxy(target: string, path: string, req: IncomingMessage, res: ServerResponse) {
  const t = new URL(target)
  const headers = { ...req.headers, host: t.host }
  delete headers.origin // the upstream servers only ever hear from us
  const up = httpRequest({ hostname: t.hostname, port: t.port, path, method: req.method, headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers)
    r.pipe(res) // streams (chat, research) flow straight through
  })
  up.on('error', () => {
    if (!res.headersSent) { res.statusCode = 502; res.setHeader('Content-Type', 'application/json') }
    res.end(JSON.stringify({ error: 'HANIEL server unreachable' }))
  })
  res.on('close', () => { if (!res.writableFinished) up.destroy() }) // the page gave up: stop the work too
  req.pipe(up)
}

export function createLocalServer(o: LocalServerOptions): Server {
  const root = resolve(o.distDir)
  const server = createServer((req, res) => {
    const r = routeFor(req.url ?? '/')
    if (r.kind === 'api') return proxy(o.apiTarget, r.path, req, res)
    if (r.kind === 'ollama') return proxy(o.ollamaTarget, r.path, req, res)
    if (r.kind === 'vault') { req.url = r.path; void handleVault(o.vault, req, res); return }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; res.end(); return }
    if (r.kind === 'persona') {
      // read fresh each time, so edits to the personality apply at once
      if (!o.personaFile || !existsSync(o.personaFile)) { res.statusCode = 404; res.end(); return }
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      createReadStream(o.personaFile).pipe(res)
      return
    }
    serveStatic(root, r.path, res)
  })
  // the live skill feed is a WebSocket: hand the raw connection to HANIEL's server
  server.on('upgrade', (req, socket, head) => {
    const r = routeFor(req.url ?? '/')
    if (r.kind !== 'api') { socket.destroy(); return }
    const t = new URL(o.apiTarget)
    const up = connect(Number(t.port), t.hostname, () => {
      const lines = [`${req.method} ${r.path} HTTP/${req.httpVersion}`]
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const name = req.rawHeaders[i]
        if (name.toLowerCase() === 'host') lines.push(`Host: ${t.host}`)
        else if (name.toLowerCase() !== 'origin') lines.push(`${name}: ${req.rawHeaders[i + 1]}`)
      }
      up.write(lines.join('\r\n') + '\r\n\r\n')
      if (head?.length) up.write(head)
      up.pipe(socket)
      socket.pipe(up)
    })
    up.on('error', () => socket.destroy())
    socket.on('error', () => up.destroy())
  })
  return server
}

export const DIST_DIR = join(__dirname, '..', 'dist')
