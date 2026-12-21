import { afterEach, expect, test, vi } from 'vitest'
import { parseRemember, rememberFact, searchMemory, withMemory } from './memory'

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)
afterEach(() => fetchMock.mockReset())
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status })

test('remember requests are recognised, and ordinary messages are not', () => {
  expect(parseRemember('Remember that my exam is on Friday')).toBe('my exam is on Friday')
  expect(parseRemember('please remember: I hate mushrooms.')).toBe('I hate mushrooms')
  expect(parseRemember("Don't forget my sister's birthday is May 3")).toBe("my sister's birthday is May 3")
  expect(parseRemember('Haniel, remember I play Roblox on weekends')).toBe('I play Roblox on weekends')
  expect(parseRemember('do you remember what I said?')).toBeNull()
  expect(parseRemember('I remember that movie')).toBeNull()
  expect(parseRemember('remember')).toBeNull()
  expect(parseRemember('remember when we talked?')).toBeNull()
})

test('recalled notes go in front of the latest message only; the rest of the conversation is untouched', () => {
  const messages = [
    { role: 'user' as const, content: 'hi' },
    { role: 'assistant' as const, content: 'hey' },
    { role: 'user' as const, content: 'when is my exam?' },
  ]
  const out = withMemory(messages, [{ id: 'Exam.md', title: 'Exam', excerpt: 'Friday at 9', score: 4 }], null)
  expect(out.slice(0, 2)).toEqual(messages.slice(0, 2))
  expect(out[2].role).toBe('user')
  expect(out[2].content).toContain('Exam: Friday at 9')
  expect(out[2].content.endsWith('when is my exam?')).toBe(true)
  expect(messages[2].content).toBe('when is my exam?') // the original is not changed
})

test('a fact just saved is mentioned so HANIEL can confirm it; with nothing to add the messages pass through', () => {
  const messages = [{ role: 'user' as const, content: 'remember I like ramen' }]
  expect(withMemory(messages, [], 'I like ramen')[0].content).toMatch(/saved.*I like ramen/i)
  expect(withMemory(messages, [], null)).toBe(messages)
})

test('search and remember talk to the vault service, and failures come back empty instead of throwing', async () => {
  fetchMock.mockResolvedValueOnce(json({ hits: [{ id: 'A.md', title: 'A', excerpt: 'a', score: 1 }] }))
  expect(await searchMemory('a question')).toHaveLength(1)
  const [url, init] = fetchMock.mock.calls[0]
  expect(url).toBe('/vault/search')
  expect(init.headers['Content-Type']).toBe('application/json')
  expect(JSON.parse(init.body)).toEqual({ q: 'a question' })

  fetchMock.mockRejectedValueOnce(new TypeError('offline'))
  expect(await searchMemory('x')).toEqual([])

  fetchMock.mockResolvedValueOnce(json({ node: { id: 'HANIEL/x.md', title: 'x', kind: 'memory' } }))
  expect(await rememberFact('x')).toEqual({ id: 'HANIEL/x.md', title: 'x', kind: 'memory' })
  fetchMock.mockResolvedValueOnce(json({ error: 'nope' }, 500))
  expect(await rememberFact('x')).toBeNull()
})
