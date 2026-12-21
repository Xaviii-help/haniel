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

import { isKnown, learnFacts, mightHoldFacts, parseFacts } from './memory'

test('only messages about the user are worth learning from', () => {
  expect(mightHoldFacts("I'm allergic to peanuts")).toBe(true)
  expect(mightHoldFacts('my sister Ana starts college in May')).toBe(true)
  expect(mightHoldFacts('I have a test Friday, should I study?')).toBe(true)
  expect(mightHoldFacts('what is the capital of France?')).toBe(false)
  expect(mightHoldFacts('hi')).toBe(false)
  expect(mightHoldFacts('Remember that I like tea')).toBe(false) // saved already by the remember path
})

test('facts are read from the model reply even with extra words around the list, and junk is dropped', () => {
  expect(parseFacts('Sure! ["Master is allergic to peanuts", "Master plays Roblox on weekends"] done'))
    .toEqual(['Master is allergic to peanuts', 'Master plays Roblox on weekends'])
  expect(parseFacts('[]')).toEqual([])
  expect(parseFacts('no facts here')).toEqual([])
  expect(parseFacts('["ok", 5, "", "' + 'x'.repeat(300) + '", "a", "b", "c", "d"]')).toEqual([])
  expect(parseFacts('["one fact here", "two fact here", "three fact here", "four fact here"]')).toHaveLength(3)
})

test('a fact already in memory, in nearly the same words, is not saved again', () => {
  const hits = [{ id: 'HANIEL/x.md', title: 'Master is allergic to peanuts', excerpt: 'Master is allergic to peanuts', score: 9 }]
  expect(isKnown('Master is allergic to peanuts.', hits)).toBe(true)
  expect(isKnown('Master has a peanut allergy and is allergic to peanuts', hits)).toBe(true)
  expect(isKnown('Master plays Roblox on weekends', hits)).toBe(false)
  expect(isKnown('anything', [{ id: 'Notes.md', title: 'peanuts', excerpt: 'Master is allergic to peanuts', score: 9 }])).toBe(false)
})

test('learning asks the model directly (not the chatty agent) for a strict list of facts', async () => {
  fetchMock.mockResolvedValueOnce(json({ message: { content: '["Master is allergic to peanuts"]' } }))
  expect(await learnFacts('qwen3.5:9b', "I'm allergic to peanuts", 'Noted, I will keep that in mind.')).toEqual(['Master is allergic to peanuts'])
  const [url, init] = fetchMock.mock.calls[0]
  expect(url).toBe('/ollama/api/chat')
  const body = JSON.parse(init.body)
  expect(body).toMatchObject({ model: 'qwen3.5:9b', stream: false, think: false, format: { type: 'array', items: { type: 'string' } } })
  expect(body.options.num_ctx).toBe(8192) // same as HANIEL's, so the loaded model is reused, not reloaded
  expect(body.messages[0].role).toBe('system')
  expect(body.messages.at(-1).content).toContain("I'm allergic to peanuts")
  fetchMock.mockRejectedValueOnce(new TypeError('offline'))
  expect(await learnFacts('m', 'I like tea', 'ok')).toEqual([])
})
