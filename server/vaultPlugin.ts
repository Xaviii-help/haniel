// Serves the memory vault to HANIEL's page, from the page's own server on this PC (127.0.0.1 only).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { MEMORY_FOLDER, Vault } from './vault.ts'

export const DEFAULT_VAULT = 'W:/HANIEL Vault'
const ALLOWED_ORIGINS = new Set(['http://127.0.0.1:5199', 'http://localhost:5199'])

function ensureVault(root: string) {
  if (existsSync(root)) return
  mkdirSync(join(root, MEMORY_FOLDER), { recursive: true })
  writeFileSync(join(root, MEMORY_FOLDER, 'Master.md'), '# Master\n\nThe person HANIEL looks after. Every memory links here.\n', 'utf-8')
  writeFileSync(join(root, 'Welcome.md'),
    '# Welcome\n\nThis is HANIEL\'s memory vault. Open this folder in Obsidian to see the graph.\n\n' +
    '- Notes you write anywhere here, HANIEL can recall when you chat.\n' +
    '- HANIEL keeps what it learns about you in the HANIEL folder, linked to [[Master]].\n', 'utf-8')
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((ok, fail) => {
    let raw = ''
    req.setEncoding('utf-8')
    req.on('data', (c: string) => { raw += c; if (raw.length > 64 * 1024) { fail(new Error('too large')); req.destroy() } })
    req.on('end', () => { try { ok(raw ? JSON.parse(raw) : {}) } catch { fail(new Error('bad json')) } })
    req.on('error', fail)
  })
}

/** Handles one /vault request (path without the /vault prefix). Used by the Vite dev server and the desktop app. */
export async function handleVault(vault: Vault, req: IncomingMessage, res: ServerResponse): Promise<void> {
    // only HANIEL's own page may use it: a different website open in the browser must not read or write memories
    const origin = req.headers.origin
    if (origin && !ALLOWED_ORIGINS.has(origin)) { send(res, 403, { error: 'forbidden' }); return }
    const url = new URL(req.url ?? '/', 'http://x')
    try {
      if (req.method === 'GET' && url.pathname === '/info') return send(res, 200, { root: vault.root, exists: existsSync(vault.root) })
      if (req.method === 'GET' && url.pathname === '/graph') return send(res, 200, vault.graph())
      if (req.method === 'GET' && url.pathname === '/note') {
        const text = vault.read(url.searchParams.get('id') ?? '')
        return text === null ? send(res, 404, { error: 'not found' }) : send(res, 200, { text })
      }
      if (req.method === 'POST') {
        if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return send(res, 415, { error: 'json only' })
        const body = await readBody(req)
        if (url.pathname === '/search') return send(res, 200, { hits: vault.search(String(body.q ?? ''), 3) })
        if (url.pathname === '/remember') {
          const fact = String(body.fact ?? '').trim()
          if (!fact || fact.length > 2000) return send(res, 400, { error: 'empty or too long' })
          return send(res, 200, { node: vault.remember(fact) })
        }
      }
      send(res, 404, { error: 'unknown' })
    } catch (err) {
      send(res, 500, { error: err instanceof Error ? err.message : 'failed' })
    }
}

export function openVault(root = process.env.HANIEL_VAULT || DEFAULT_VAULT, warn: (m: string) => void = console.warn): Vault {
  try { ensureVault(root) } catch (err) { warn(`[vault] could not create ${root}: ${err}`) }
  return new Vault(root)
}

export function vaultPlugin(root = process.env.HANIEL_VAULT || DEFAULT_VAULT): Plugin {
  return {
    name: 'haniel-vault',
    configureServer(server) {
      const vault = openVault(root, (m) => server.config.logger.warn(m))
      server.middlewares.use('/vault', (req, res) => { void handleVault(vault, req, res) })
    },
  }
}
