import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as api from '../lib/api'
import { buildHistory, loadLog, makeEntry, saveLog } from '../lib/conversation'
import * as events from '../lib/events'
import { useDialogue } from './useDialogue'

vi.mock('../lib/api', () => ({ sendChat: vi.fn(), streamResearch: vi.fn() }))
vi.mock('../lib/events', async (orig) => ({
  ...(await orig<typeof import('../lib/events')>()),
  connectEvents: vi.fn(),
}))
const sendChat = vi.mocked(api.sendChat)
const streamResearch = vi.mocked(api.streamResearch)
const connectEvents = vi.mocked(events.connectEvents)

let emit: (ev: events.ServerEvent) => void = () => {}
beforeEach(() => {
  connectEvents.mockImplementation((cb) => {
    emit = cb
    return () => {}
  })
})
afterEach(() => vi.clearAllMocks())

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

type Props = { deepResearch: boolean; model: string | null; online: boolean }
const setup = (deepResearch = false, model: string | null = 'qwen3.5:9b') =>
  renderHook((p: Props) => useDialogue(p), {
    initialProps: { deepResearch, model, online: true } as Props,
  })

test('losing the server mid-request aborts it with an error notice', async () => {
  let signal: AbortSignal | undefined
  sendChat.mockImplementationOnce((_m, _h, s) => {
    signal = s
    return new Promise((_res, rej) => s?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))))
  })
  const { result, rerender } = setup()
  act(() => result.current.send('hi'))
  await act(async () => rerender({ deepResearch: false, model: 'qwen3.5:9b', online: false }))
  expect(signal?.aborted).toBe(true)
  expect(result.current.busy).toBe(false)
  expect(result.current.log.some((e) => e.pending)).toBe(false)
  expect(result.current.log.at(-1)).toMatchObject({
    kind: 'notice', tone: 'error', text: 'Request failed: connection to HANIEL lost',
  })
})

test('transient notices are shown but not saved', () => {
  const { result } = setup()
  act(() => result.current.addNotice('Connection to HANIEL established.', 'info', { transient: true }))
  expect(result.current.log).toHaveLength(1)
  expect(loadLog()).toEqual([])
})

test('send adds the user entry, a pending notice, then the answer', async () => {
  const d = deferred<string>()
  sendChat.mockReturnValueOnce(d.promise)
  const { result } = setup()
  act(() => result.current.send('hello'))
  expect(result.current.busy).toBe(true)
  expect(result.current.log.map((e) => e.kind)).toEqual(['user', 'notice'])
  expect(result.current.log[1]).toMatchObject({ text: 'Analysing…', pending: true })
  await act(async () => d.resolve('I am HANIEL.'))
  expect(result.current.log.map((e) => e.kind)).toEqual(['user', 'answer'])
  expect(result.current.log[1].text).toBe('I am HANIEL.')
  expect(result.current.busy).toBe(false)
  expect(sendChat).toHaveBeenCalledWith('qwen3.5:9b', buildHistory([], 'hello'), expect.any(AbortSignal))
})

test('sends previous conversation as history', async () => {
  saveLog([makeEntry('user', 'a'), makeEntry('answer', 'b')])
  sendChat.mockResolvedValueOnce('c2')
  const { result } = setup()
  await act(async () => result.current.send('c'))
  expect(sendChat.mock.calls[0][1]).toEqual([
    { role: 'user', content: 'a' },
    { role: 'assistant', content: 'b' },
    { role: 'user', content: 'c' },
  ])
})

test('ignores a second send while busy', async () => {
  sendChat.mockReturnValue(new Promise(() => {}))
  const { result } = setup()
  act(() => {
    result.current.send('one')
    result.current.send('two')
  })
  expect(sendChat).toHaveBeenCalledTimes(1)
})

test('ignores empty text and a missing model', () => {
  const { result, rerender } = setup()
  act(() => result.current.send('   '))
  rerender({ deepResearch: false, model: null, online: true })
  act(() => result.current.send('hi'))
  expect(sendChat).not.toHaveBeenCalled()
  expect(result.current.log).toEqual([])
})

test('a failed request becomes an error notice and frees the input', async () => {
  sendChat.mockRejectedValueOnce(new Error('Request failed: 500'))
  const { result } = setup()
  await act(async () => result.current.send('hi'))
  const last = result.current.log.at(-1)!
  expect(last).toMatchObject({ kind: 'notice', tone: 'error', text: 'Request failed: 500' })
  expect(result.current.log.some((e) => e.pending)).toBe(false)
  expect(result.current.busy).toBe(false)
})

test('tool events become notices only while a request is in flight', async () => {
  const d = deferred<string>()
  sendChat.mockReturnValueOnce(d.promise)
  const { result } = setup()
  act(() => result.current.send('search'))
  act(() => emit({ type: 'tool_call_start', timestamp: 1, data: { tool: 'web_search' } }))
  await act(async () => d.resolve('done'))
  const texts = result.current.log.map((e) => e.text)
  expect(texts).toEqual(['search', 'Skill [web_search] activated…', 'done'])
  act(() => emit({ type: 'tool_call_start', timestamp: 2, data: { tool: 'web_search' } }))
  expect(result.current.log).toHaveLength(3)
})

test('deep research streams notices and ends in a Research Report', async () => {
  streamResearch.mockImplementation(async function* () {
    yield { type: 'search_call', arguments: { query: 'laptops' } }
    yield { type: 'search_result', num_hits: 4 }
    yield { type: 'synthesis', text: 'Part one. ' }
    yield { type: 'synthesis', text: 'Part two.' }
    yield { type: 'done' }
  })
  const { result } = setup(true)
  await act(async () => result.current.send('best laptops'))
  await waitFor(() => expect(result.current.busy).toBe(false))
  expect(result.current.log.map((e) => e.text)).toEqual([
    'best laptops', 'Searching: laptops', 'Found 4 sources.', 'Part one. Part two.',
  ])
  expect(result.current.log.at(-1)).toMatchObject({ kind: 'answer', label: 'Research Report' })
  expect(sendChat).not.toHaveBeenCalled()
})

test('persists the log and clear() empties it', async () => {
  sendChat.mockResolvedValueOnce('hey')
  const { result } = setup()
  await act(async () => result.current.send('hi'))
  expect(loadLog().map((e) => e.text)).toEqual(['hi', 'hey'])
  const again = setup()
  expect(again.result.current.log.map((e) => e.text)).toEqual(['hi', 'hey'])
  act(() => again.result.current.clear())
  expect(loadLog()).toEqual([])
})
