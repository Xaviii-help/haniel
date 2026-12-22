// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { Vault } from '../server/vault.ts'
import { createLocalServer, routeFor } from './localServer.ts'

test('requests are routed like the dev server did', () => {
  expect(routeFor('/v1/chat/completions')).toEqual({ kind: 'api', path: '/v1/chat/completions' })
  expect(routeFor('/api/research')).toEqual({ kind: 'api', path: '/api/research' })
  expect(routeFor('/health')).toEqual({ kind: 'api', path: '/health' })
  expect(routeFor('/ollama/api/ps')).toEqual({ kind: 'ollama', path: '/api/ps' })
  expect(routeFor('/vault/graph?x=1')).toEqual({ kind: 'vault', path: '/graph?x=1' })
  expect(routeFor('/')).toEqual({ kind: 'static', path: '/' })
  expect(routeFor('/assets/app.js')).toEqual({ kind: 'static', path: '/assets/app.js' })
  expect(routeFor('/v1x')).toEqual({ kind: 'static', path: '/v1x' })
})

let dist = ''
let upstream: Server
let local: Server
let base = ''
let gaveUp = false
const openSockets: import('node:net').Socket[] = []
beforeEach(async () => {
  dist = mkdtempSync(join(tmpdir(), 'haniel-dist-'))
  mkdirSync(join(dist, 'assets'))
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>HANIEL</title>')
  writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)')
  writeFileSync(join(dist, '..', 'secret.txt'), 'no')
  upstream = createServer((req, res) => {
    if (req.url === '/api/slow') { res.on('close', () => { gaveUp = true }); return } // never answers
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ method: req.method, url: req.url, body }))
    })
  })
  upstream.on('upgrade', (_req, socket) => {
    openSockets.push(socket as import('node:net').Socket)
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n')
    socket.on('data', (d) => socket.write(`echo:${d}`))
  })
  await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', () => r()))
  const up = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`
  local = createLocalServer({ distDir: dist, apiTarget: up, ollamaTarget: up, vault: new Vault(join(dist, 'vault')) })
  await new Promise<void>((r) => local.listen(0, '127.0.0.1', () => r()))
  base = `http://127.0.0.1:${(local.address() as AddressInfo).port}`
})
afterEach(async () => {
  for (const s of openSockets.splice(0)) s.destroy()
  local.closeAllConnections()
  upstream.closeAllConnections()
  await new Promise((r) => local.close(r))
  await new Promise((r) => upstream.close(r))
  rmSync(dist, { recursive: true, force: true })
  rmSync(join(dist, '..', 'secret.txt'), { force: true })
})

test('the page and its files are served, with the right type', async () => {
  const page = await fetch(base + '/')
  expect(page.status).toBe(200)
  expect(page.headers.get('content-type')).toContain('text/html')
  expect(await page.text()).toContain('HANIEL')
  const js = await fetch(base + '/assets/app.js')
  expect(js.headers.get('content-type')).toContain('javascript')
})

test('files outside the page folder are never served', async () => {
  for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets/../../secret.txt']) {
    const res = await fetch(base + p)
    expect(await res.text()).not.toBe('no')
  }
  expect((await fetch(base + '/missing.js')).status).toBe(404)
})

test('API and Ollama requests pass through with their body; the /ollama prefix is removed', async () => {
  const api = await (await fetch(base + '/v1/chat/completions', { method: 'POST', body: '{"a":1}' })).json()
  expect(api).toEqual({ method: 'POST', url: '/v1/chat/completions', body: '{"a":1}' })
  const ol = await (await fetch(base + '/ollama/api/ps')).json() as { url: string }
  expect(ol.url).toBe('/api/ps')
})

test('an unreachable server gives a clean 502, not a crash', async () => {
  await new Promise((r) => upstream.close(r))
  upstream.closeAllConnections()
  const res = await fetch(base + '/health')
  expect(res.status).toBe(502)
  upstream.listen(0) // so afterEach can close it again
})

test('the vault is answered locally', async () => {
  const res = await fetch(base + '/vault/graph')
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ nodes: [], links: [] })
})

test('the live skill feed (a WebSocket) is passed through both ways', async () => {
  const { port } = local.address() as AddressInfo
  const reply = await new Promise<string>((resolve, reject) => {
    const s = connect(port, '127.0.0.1', () => {
      s.write('GET /v1/agents/events HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: a\r\nSec-WebSocket-Version: 13\r\n\r\n')
    })
    let got = ''
    s.on('data', (d) => {
      got += d
      if (got.includes('101') && !got.includes('echo')) s.write('ping')
      if (got.includes('echo:ping')) { s.end(); resolve(got) }
    })
    s.on('error', reject)
    setTimeout(() => reject(new Error('timeout: ' + got)), 3000)
  })
  expect(reply).toContain('101 Switching Protocols')
  expect(reply).toContain('echo:ping')
})

test('the personality file has its own route', () => {
  expect(routeFor('/persona').kind).toBe('persona')
  expect(routeFor('/persona/../x').kind).toBe('static')
})

test('when the page gives up on a request, so does the server behind it (a cancelled model load must stop)', async () => {
  gaveUp = false
  const ctrl = new AbortController()
  const asked = fetch(`${base}/ollama/api/slow`, { method: 'POST', body: '{}', signal: ctrl.signal }).catch(() => 'aborted')
  await new Promise((r) => setTimeout(r, 100))
  ctrl.abort()
  expect(await asked).toBe('aborted')
  await expect.poll(() => gaveUp, { timeout: 1000 }).toBe(true)
})
