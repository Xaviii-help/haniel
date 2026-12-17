import { afterEach, describe, expect, test, vi } from 'vitest'
import { checkHealth, fetchVitals, sendChat, streamResearch } from './api'

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)
afterEach(() => fetchMock.mockReset())

const sse = (...events: unknown[]) =>
  new Response(events.map((e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`).join(''))
const chunk = (content: string | null) => ({ choices: [{ delta: { content } }] })
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status })

describe('sendChat', () => {
  test('posts stream:true with no system message and joins content chunks', async () => {
    fetchMock.mockResolvedValueOnce(sse(chunk('Hel'), chunk(null), chunk('lo'), '[DONE]'))
    const messages = [{ role: 'user' as const, content: 'hi' }]
    await expect(sendChat('qwen3.5:9b', messages)).resolves.toBe('Hello')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/v1/chat/completions')
    const body = JSON.parse(init.body)
    expect(body).toEqual({ model: 'qwen3.5:9b', messages, stream: true })
    expect(body.messages.some((m: { role: string }) => m.role === 'system')).toBe(false)
  })

  test('throws "Request failed: 500" on a non-OK response', async () => {
    fetchMock.mockResolvedValueOnce(new Response('x', { status: 500 }))
    await expect(sendChat('m', [])).rejects.toThrow('Request failed: 500')
  })

  test('throws when the stream ends without [DONE]', async () => {
    fetchMock.mockResolvedValueOnce(sse(chunk('partial')))
    await expect(sendChat('m', [])).rejects.toThrow('Request failed: connection to HANIEL lost')
  })

  test('skips chunks that are not valid JSON', async () => {
    fetchMock.mockResolvedValueOnce(sse('{oops', chunk('ok'), '[DONE]'))
    await expect(sendChat('m', [])).resolves.toBe('ok')
  })
})

describe('checkHealth', () => {
  test('true on 200', async () => {
    fetchMock.mockResolvedValueOnce(new Response('ok'))
    await expect(checkHealth()).resolves.toBe(true)
  })
  test('false on 503', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 503 }))
    await expect(checkHealth()).resolves.toBe(false)
  })
  test('false when fetch rejects', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('down'))
    await expect(checkHealth()).resolves.toBe(false)
  })
})

describe('fetchVitals', () => {
  test('maps server fields and picks the costliest provider', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/v1/telemetry/stats')
        return json({ avg_gpu_utilization_pct: 29.88, avg_throughput_tok_per_sec: 11.3, total_tokens: 7525 })
      if (url === '/v1/telemetry/energy') return json({ avg_power_w: 6.14 })
      if (url === '/v1/savings')
        return json({ per_provider: [{ label: 'GPT-5.6 Sol', total_cost: 0.05 }, { label: 'X', total_cost: 0.2 }] })
      throw new Error(url)
    })
    await expect(fetchVitals()).resolves.toEqual({
      gpuAvgPct: 29.88, tokPerSec: 11.3, totalTokens: 7525, powerW: 6.14, savedUsd: 0.2, savedVs: 'X',
    })
  })

  test('a failing endpoint yields nulls instead of throwing', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/v1/telemetry/energy') return json({ avg_power_w: 6.14 })
      return new Response('', { status: 500 })
    })
    await expect(fetchVitals()).resolves.toEqual({
      gpuAvgPct: null, tokPerSec: null, totalTokens: null, powerW: 6.14, savedUsd: null, savedVs: null,
    })
  })
})

describe('streamResearch', () => {
  test('posts {query, model} to /api/research and stops at done', async () => {
    fetchMock.mockResolvedValueOnce(
      sse({ type: 'search_call', arguments: { query: 'q' } }, { type: 'done', content: 'r' }, { type: 'extra' }),
    )
    const events = []
    for await (const e of streamResearch('q', 'm')) events.push(e.type)
    expect(events).toEqual(['search_call', 'done'])
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/research')
    expect(JSON.parse(init.body)).toEqual({ query: 'q', model: 'm' })
  })
})
