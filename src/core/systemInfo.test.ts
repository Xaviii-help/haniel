import { afterEach, expect, test, vi } from 'vitest'
import { fetchSystemInfo, runDiagnostics } from './systemInfo'

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)
afterEach(() => fetchMock.mockReset())
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status })

function serve(routes: Record<string, () => Response>) {
  fetchMock.mockImplementation(async (url: string) => {
    const r = routes[url]
    if (!r) throw new TypeError('offline')
    return r()
  })
}

test('maps real server values', async () => {
  serve({
    '/v1/info': () => json({ model: 'qwen3.5:9b', agent: 'orchestrator', engine: 'multi' }),
    '/v1/telemetry/stats': () =>
      json({ total_latency: 119.5, total_requests: 8, total_tokens: 9447, avg_gpu_utilization_pct: 28.6, avg_throughput_tok_per_sec: 10 }),
    '/v1/telemetry/energy': () => json({ avg_power_w: 33.2 }),
    '/v1/savings': () => json({ session_duration_hours: 1.5 }),
    '/v1/memory/stats': () => json({ detail: 'Memory backend unavailable: not installed' }, 503),
  })
  const info = await fetchSystemInfo()
  expect(info).toMatchObject({
    model: 'qwen3.5:9b', agent: 'orchestrator', tokens: 9447, gpuAvgPct: 28.6, powerW: 33.2, tokPerSec: 10,
    sessionSeconds: 5400, memory: 'offline',
  })
  expect(info.avgResponseSeconds).toBeCloseTo(14.94, 2)
  expect(info.memoryNote).toContain('not installed')
})

test('memory online when stats load', async () => {
  serve({ '/v1/memory/stats': () => json({ count: 3 }) })
  expect((await fetchSystemInfo()).memory).toBe('online')
})

test('everything unavailable when the server is down: nulls, never invented numbers', async () => {
  serve({})
  const info = await fetchSystemInfo()
  expect(info).toMatchObject({
    model: null, avgResponseSeconds: null, tokens: null, sessionSeconds: null, gpuAvgPct: null, memory: 'unknown',
  })
})

test('diagnostics reports real health latency and model', async () => {
  serve({
    '/health': () => new Response('ok'),
    '/v1/info': () => json({ model: 'qwen3.5:9b', agent: 'orchestrator', engine: 'multi' }),
  })
  const lines = await runDiagnostics()
  expect(lines[0]).toMatch(/^Server: online \(\d+ ms\)$/)
  expect(lines).toContain('Core model: qwen3.5:9b · agent orchestrator')
})

test('diagnostics when server is down', async () => {
  serve({})
  expect((await runDiagnostics())[0]).toBe('Server: unreachable')
})
