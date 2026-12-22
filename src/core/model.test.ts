import { afterEach, expect, test, vi } from 'vitest'
import { lightModel, modelStatus, releaseModel, warmUp } from './model'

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

test('warm-up only loads the model, with the context size every other request uses', async () => {
  fetchMock.mockResolvedValue(json({ done: true, done_reason: 'load' }))
  expect(await warmUp('qwen3.5:9b')).toBe(true)
  const [url, init] = fetchMock.mock.calls[0]
  expect(url).toBe('/ollama/api/generate')
  expect(JSON.parse(init.body)).toEqual({ model: 'qwen3.5:9b', stream: false, options: { num_ctx: 8192 } })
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

const SHOW = { modelfile: 'FROM C:\\Users\\A B\\blobs\\sha256-02d45dc1aa\nFROM C:\\Users\\A B\\blobs\\sha256-f836f08f\nTEMPLATE x\nRENDERER qwen3.5\nPARSER qwen3.5\nPARAMETER top_k 20\nPARAMETER temperature 1\nLICENSE """\nFROM here\n"""', capabilities: ['completion', 'vision'] }

test('the light version reuses the same model file, without the vision part, and keeps its settings', async () => {
  fetchMock.mockResolvedValueOnce(json(SHOW)).mockResolvedValueOnce(json({ models: [{ name: 'qwen3.5:9b' }] })).mockResolvedValueOnce(json({ status: 'success' }))
  expect(await lightModel('qwen3.5:9b')).toBe('haniel-core:02d45dc1')
  const [url, init] = fetchMock.mock.calls[2]
  expect(url).toBe('/ollama/api/create')
  expect(JSON.parse(init.body)).toEqual({
    model: 'haniel-core:02d45dc1', stream: false, files: { 'model.gguf': 'sha256:02d45dc1aa' },
    renderer: 'qwen3.5', parser: 'qwen3.5', parameters: { top_k: 20, temperature: 1 },
  })
})

test('an existing light version is reused; without a vision part, or on any problem, the normal model stays', async () => {
  fetchMock.mockResolvedValueOnce(json(SHOW)).mockResolvedValueOnce(json({ models: [{ name: 'haniel-core:02d45dc1' }] }))
  expect(await lightModel('m')).toBe('haniel-core:02d45dc1')
  expect(fetchMock).toHaveBeenCalledTimes(2)
  fetchMock.mockResolvedValueOnce(json({ ...SHOW, capabilities: ['completion'] }))
  expect(await lightModel('m')).toBeNull()
  fetchMock.mockResolvedValueOnce(json(SHOW)).mockResolvedValueOnce(json({ models: [] })).mockResolvedValueOnce(json({ error: 'x' }, 500))
  expect(await lightModel('m')).toBeNull()
  fetchMock.mockRejectedValueOnce(new TypeError('offline'))
  expect(await lightModel('m')).toBeNull()
})

test('status finds whichever version is loaded', async () => {
  fetchMock.mockResolvedValue(json({ models: [{ name: 'haniel-core:02d45dc1', size: 5.5e9, size_vram: 5.5e9 }] }))
  expect(await modelStatus(['haniel-core:02d45dc1', 'qwen3.5:9b'])).toEqual({ loaded: true, vramGb: 5.5, gpuPct: 100 })
})
