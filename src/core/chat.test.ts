import { describe, expect, test, vi } from 'vitest'
import { CONNECTION_LOST, type ChatMessage, type LogEntry } from '../lib/conversation'
import type { ResearchEvent } from '../lib/api'
import { ChatSession, type Activity, type ChatDeps } from './chat'

function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    get length() { return m.size },
  }
}

function deferred<T>() {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void
  const promise = new Promise<T>((r, j) => { resolve = r; reject = j })
  return { promise, resolve, reject }
}

function setup(over: Partial<ChatDeps> = {}) {
  const reply = deferred<string>()
  const deps: ChatDeps = {
    sendChat: vi.fn((_m: string, _h: ChatMessage[], signal?: AbortSignal) => {
      signal?.addEventListener('abort', () => reply.reject(new DOMException('aborted', 'AbortError')))
      return reply.promise
    }),
    streamResearch: vi.fn(),
    storage: memoryStorage(),
    ...over,
  }
  const activity: Activity[] = []
  const logs: LogEntry[][] = []
  const chat = new ChatSession(deps, (a) => activity.push(a), (log) => logs.push(log))
  return { chat, deps, reply, activity, logs }
}

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('ChatSession', () => {
  test('sending shows the message and a pending notice, then the answer replaces the notice', async () => {
    const { chat, deps, reply, activity } = setup()
    expect(chat.send('  hello  ', 'qwen3.5:9b', false)).toBe(true)
    expect(chat.busy).toBe(true)
    expect(chat.log.map((e) => [e.kind, e.text, !!e.pending])).toEqual([['user', 'hello', false], ['notice', 'Analysing…', true]])
    expect(deps.sendChat).toHaveBeenCalledWith('qwen3.5:9b', [{ role: 'user', content: 'hello' }], expect.any(AbortSignal))
    expect(activity).toEqual([{ type: 'start' }])

    reply.resolve('Greetings, Master.')
    await tick()
    expect(chat.busy).toBe(false)
    expect(chat.log.map((e) => [e.kind, e.text])).toEqual([['user', 'hello'], ['answer', 'Greetings, Master.']])
    expect(activity.at(-1)).toEqual({ type: 'answer', text: 'Greetings, Master.' })
  })

  test('ignores empty text, a missing model, and a second send while busy', () => {
    const { chat, deps } = setup()
    expect(chat.send('   ', 'm', false)).toBe(false)
    expect(chat.send('hi', null, false)).toBe(false)
    expect(chat.send('hi', 'm', false)).toBe(true)
    expect(chat.send('again', 'm', false)).toBe(false)
    expect(deps.sendChat).toHaveBeenCalledTimes(1)
  })

  test('previous exchanges are sent as history', async () => {
    const { chat, deps, reply } = setup()
    chat.send('one', 'm', false)
    reply.resolve('first')
    await tick()
    ;(deps.sendChat as ReturnType<typeof vi.fn>).mockResolvedValueOnce('second')
    chat.send('two', 'm', false)
    expect((deps.sendChat as ReturnType<typeof vi.fn>).mock.calls[1][1]).toEqual([
      { role: 'user', content: 'one' }, { role: 'assistant', content: 'first' }, { role: 'user', content: 'two' },
    ])
  })

  test('a failed request becomes an error notice and an error activity', async () => {
    const { chat, reply, activity } = setup()
    chat.send('hi', 'm', false)
    reply.reject(new Error('Request failed: 500'))
    await tick()
    const last = chat.log.at(-1)!
    expect([last.kind, last.text, last.tone]).toEqual(['notice', 'Request failed: 500', 'error'])
    expect(activity.at(-1)).toEqual({ type: 'error', text: 'Request failed: 500' })
    expect(chat.busy).toBe(false)
  })

  test('losing the server mid-request gives up with the connection-lost notice', async () => {
    const { chat } = setup()
    chat.send('hi', 'm', false)
    chat.serverLost()
    await tick()
    expect(chat.busy).toBe(false)
    expect(chat.log.at(-1)!.text).toBe(CONNECTION_LOST)
  })

  test('tool events show as notices and activity only while a request is running', () => {
    const { chat, activity } = setup()
    chat.toolEvent({ type: 'tool_call_start', timestamp: 0, data: { tool: 'web_search' } })
    expect(activity).toEqual([])
    chat.send('hi', 'm', false)
    chat.toolEvent({ type: 'tool_call_start', timestamp: 0, data: { tool: 'web_search' } })
    expect(chat.log.at(-1)!.text).toBe('Skill [web_search] activated…')
    expect(activity.at(-1)).toEqual({ type: 'tool', tool: 'web_search', phase: 'start' })
  })

  test('deep research builds the report from synthesis pieces and reports searching', async () => {
    async function* events(): AsyncGenerator<ResearchEvent> {
      yield { type: 'search_call', arguments: { query: 'gpu prices' } }
      yield { type: 'search_result', num_hits: 4 }
      yield { type: 'synthesis', text: 'Part one. ' }
      yield { type: 'synthesis', text: 'Part two.' }
      yield { type: 'done' }
    }
    const { chat, activity } = setup({ streamResearch: vi.fn(() => events()) })
    chat.send('research gpus', 'm', true)
    await tick(); await tick(); await tick()
    expect(chat.log.map((e) => e.text)).toEqual(['research gpus', 'Searching: gpu prices', 'Found 4 sources.', 'Part one. Part two.'])
    expect(chat.log.at(-1)!.label).toBe('Research Report')
    expect(activity.some((a) => a.type === 'tool' && a.tool === 'research')).toBe(true)
  })

  test('the log is saved without the pending notice and restored by a new session', async () => {
    const storage = memoryStorage()
    const { chat, reply } = setup({ storage })
    chat.send('hi', 'm', false)
    reply.resolve('hello')
    await tick()
    const again = new ChatSession({ sendChat: vi.fn(), streamResearch: vi.fn(), storage }, () => {}, () => {})
    expect(again.log.map((e) => e.text)).toEqual(['hi', 'hello'])
    again.clear()
    expect(again.log).toEqual([])
  })
})
