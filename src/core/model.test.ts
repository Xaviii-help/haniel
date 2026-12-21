import { afterEach, expect, test, vi } from 'vitest'
import { modelStatus, releaseModel, warmUp } from './model'

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)
afterEach(() => fetchMock.mockReset())
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status })

test('status reports the model loaded, with its graphics memory and how much is on the GPU', async () => {
  fetchMock.mockResolvedValue(json({ models: [
    { name: 'other:1b', size: 1e9, size_vram: 1e9 },
    { name: 'qwen3.5:9b', size: 6_402_898_653, size_vram: 5_589_581_167 },
  ] }))
  expect(await modelStatus('qwen3.5:9b')).toEqual({ loaded: true, vramGb: 5.6, gpuPct: 87 })
  expect(fetchMock).toHaveBeenCalledWith('/ollama/api/ps', expect.anything())
})

test('status reports unloaded when the model is not in memory, and unknown when Ollama is unreachable', async () => {
  fetchMock.mockResolvedValueOnce(json({ models: [] }))
  expect(await modelStatus('qwen3.5:9b')).toEqual({ loaded: false, vramGb: 0, gpuPct: 0 })
  fetchMock.mockRejectedValueOnce(new TypeError('offline'))
  expect(await modelStatus('qwen3.5:9b')).toBeNull()
})

test('warm-up sends a tiny request through HANIEL so the model loads with HANIEL’s own settings', async () => {
  fetchMock.mockResolvedValue(json({ choices: [{ message: { content: 'Ready.' } }] }))
  expect(await warmUp('qwen3.5:9b')).toBe(true)
  const [url, init] = fetchMock.mock.calls[0]
  expect(url).toBe('/v1/chat/completions')
  const body = JSON.parse(init.body)
  expect(body.model).toBe('qwen3.5:9b')
  expect(body.stream).toBe(false)
  expect(body.messages).toHaveLength(1)
})

test('warm-up failure is reported as false, never thrown', async () => {
  fetchMock.mockResolvedValueOnce(json({ detail: 'boom' }, 500))
  expect(await warmUp('m')).toBe(false)
  fetchMock.mockRejectedValueOnce(new TypeError('offline'))
  expect(await warmUp('m')).toBe(false)
})

test('release asks Ollama to unload the model immediately', async () => {
  fetchMock.mockResolvedValue(json({ done: true, done_reason: 'unload' }))
  expect(await releaseModel('qwen3.5:9b')).toBe(true)
  const [url, init] = fetchMock.mock.calls[0]
  expect(url).toBe('/ollama/api/generate')
  expect(JSON.parse(init.body)).toEqual({ model: 'qwen3.5:9b', keep_alive: 0 })
  fetchMock.mockResolvedValueOnce(json({ error: 'model not found' }, 404))
  expect(await releaseModel('x')).toBe(false)
})
