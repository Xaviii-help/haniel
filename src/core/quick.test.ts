import { expect, test, vi } from 'vitest'
import { appCommand, asSpoken, directChat, needsAgent, routeToAgent } from './quick'

test('everyday questions go straight to the model', () => {
  for (const q of ["What's 25 times 36?", "What's the square root of 144?", 'What does this word mean: ephemeral?', 'How many minutes are in 3.5 hours?', 'Explain a null pointer error', 'Tell me a joke'])
    expect(needsAgent(q), q).toBe(false)
})

test('anything that needs live information goes to the agent', () => {
  for (const q of ["What's the weather in Manila?", 'Search the web for RTX 5050 reviews', 'Who won the game last night?', 'latest news', 'How much does a PS5 cost?', 'look up pathfinding in Roblox', 'What happened in 2026?'])
    expect(needsAgent(q), q).toBe(true)
})

test('a short follow-up goes where the last question went', () => {
  const u = (content: string) => ({ role: 'user' as const, content })
  expect(routeToAgent([u("What's the weather in Manila?"), u('and in Cebu?')])).toBe(true)
  expect(routeToAgent([u('What is 2 plus 2?'), u('and times 3?')])).toBe(false)
  expect(routeToAgent([u("What's the weather in Manila?"), u('Explain how a for loop works in Luau')])).toBe(false)
})

test('spoken commands are recognised only when they are the whole request', () => {
  expect(appCommand('Open the main interface.')).toBe('open')
  expect(appCommand('Haniel, show the main window')).toBe('open')
  expect(appCommand('close the interface')).toBe('close')
  expect(appCommand('Repeat that.')).toBe('repeat')
  expect(appCommand('How do I open the main interface of Photoshop?')).toBeNull()
  expect(appCommand('open question: is water wet')).toBeNull()
})

test('spoken replies are asked to be short, without changing the earlier messages', () => {
  const m = [{ role: 'user' as const, content: 'a' }, { role: 'assistant' as const, content: 'b' }, { role: 'user' as const, content: 'c' }]
  const out = asSpoken(m)
  expect(out.slice(0, 2)).toEqual(m.slice(0, 2))
  expect(out[2].content).toMatch(/spoken/i)
  expect(out[2].content.endsWith('c')).toBe(true)
})

test('a direct answer uses the loaded model settings and reports failures', async () => {
  const f = vi.fn(async (_u: string, _o: RequestInit) => new Response(JSON.stringify({ message: { content: ' 900 ' } })))
  vi.stubGlobal('fetch', f)
  expect(await directChat('m', [{ role: 'user', content: 'x' }])).toBe('900')
  const body = JSON.parse(String(f.mock.calls[0][1].body))
  expect(body).toMatchObject({ model: 'm', stream: false, think: false, options: { num_ctx: 8192 } })
  expect(body.messages[0].role).toBe('system')
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))
  await expect(directChat('m', [{ role: 'user', content: 'x' }])).rejects.toThrow('500')
  vi.unstubAllGlobals()
})
