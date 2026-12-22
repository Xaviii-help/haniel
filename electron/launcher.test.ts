// @vitest-environment node
import { expect, test } from 'vitest'
import { serverCommand, serverKeeper } from './launcher.ts'

test('HANIEL’s server is started the same way start.cmd does, with 8K memory and eSpeak on the path', () => {
  const c = serverCommand('W:\\Jarvis', { PATH: 'C:\\Windows', JARVIS_NUM_CTX: undefined })
  expect(c.command).toBe('uv')
  expect(c.args).toEqual(['run', '--extra', 'desktop', '--extra', 'voice', 'haniel', 'start', '--engine', 'ollama'])
  expect(c.cwd).toBe('W:\\Jarvis')
  expect(c.env.JARVIS_NUM_CTX).toBe('8192')
  expect(c.env.NIM_HOST).toBe('http://127.0.0.1:9') // NVIDIA's cloud is unreachable by design
  expect(c.env.PATH!.split(';')[0]).toBe('C:\\Program Files\\eSpeak NG')
  expect(c.env.PATH).toContain('C:\\Windows')
})

test('a working-memory size Master already set is kept', () => {
  expect(serverCommand('W:\\Jarvis', { PATH: '', JARVIS_NUM_CTX: '4096' }).env.JARVIS_NUM_CTX).toBe('4096')
})

import { loginArgs } from './launcher.ts'

test('the login entry passes the app folder once, unquoted: Electron adds the quotes itself', () => {
  expect(loginArgs(false, 'W:\\Jarvis\\haniel-ui')).toEqual(['W:\\Jarvis\\haniel-ui', '--startup'])
  expect(loginArgs(true, 'C:\\whatever')).toEqual(['--startup'])
})

import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ensureOllama, runsLocally } from './launcher.ts'

test('a server on any engine but the local one counts as wrong', () => {
  expect(runsLocally({ engine: 'ollama' })).toBe(true)
  expect(runsLocally({ engine: 'multi' })).toBe(true) // ollama first, others beside it
  expect(runsLocally({ engine: 'nim' })).toBe(false)
  expect(runsLocally({ engine: 'cloud' })).toBe(false)
  expect(runsLocally(null)).toBe(false)
})

const listen = (s: Server, port = 0) => new Promise<number>((r) => s.listen(port, '127.0.0.1', () => r((s.address() as AddressInfo).port)))
const close = (s: Server) => new Promise<void>((r) => { s.closeAllConnections(); s.close(() => r()) })

test('Ollama is left alone when running, started and waited for when not, and given up on in time', async () => {
  const ollama = () => createServer((_q, res) => res.end('{"version":"1"}'))
  let starts = 0
  const up = ollama()
  const port = await listen(up)
  const url = `http://127.0.0.1:${port}`
  expect(await ensureOllama(url, () => { starts++ }, 2000)).toBe(true)
  expect(starts).toBe(0)
  await close(up)

  const late = ollama()
  expect(await ensureOllama(url, () => { starts++; setTimeout(() => void listen(late, port), 300) }, 5000)).toBe(true)
  expect(starts).toBe(1)
  await close(late)

  expect(await ensureOllama(url, () => { starts++ }, 600)).toBe(false)
}, 15000)

test('the server is restarted when it dies, once at a time, and left alone when healthy or quitting', async () => {
  let up = true, starts = 0, stopping = false
  let finish = () => {}
  const keep = serverKeeper(async () => up, () => { starts++; return new Promise<void>((r) => { finish = () => { up = true; r() } }) }, () => stopping)
  await keep()
  expect(starts).toBe(0)
  up = false
  const a = keep(), b = keep() // a key press during the regular check
  await new Promise((r) => setTimeout(r, 20))
  expect(starts).toBe(1)
  finish()
  await Promise.all([a, b])
  expect(starts).toBe(1)
  up = false; stopping = true
  await keep()
  expect(starts).toBe(1)
})
