import { expect, test, vi } from 'vitest'
import { appCommand, asSpoken, directChat, needsAgent, routeToAgent, wantsScreen, mediaRequest, openRequest, closeRequest } from './quick'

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

test('looking at the screen happens only when it is asked for', () => {
  for (const q of ["What's on my screen?", 'Look at my screen and explain this error', 'read the screen', 'Can you see my screen?', 'Haniel, what am I looking at?', 'translate the text on my screen', 'Look at this'])
    expect(wantsScreen(q), q).toBe(true)
  for (const q of ['How do I clean my screen?', 'What is a good screen size for coding?', 'Is too much screen time bad?', 'How do I record my screen?', 'What is a green screen?', 'Look at this from another angle: is tea better than coffee?'])
    expect(wantsScreen(q), q).toBe(false)
})

test('a picture goes only with the newest message, with few earlier ones', async () => {
  const f = vi.fn(async (_u: string, _o: RequestInit) => new Response(JSON.stringify({ message: { content: 'ok' } })))
  vi.stubGlobal('fetch', f)
  const m = Array.from({ length: 11 }, (_, i) => ({ role: i % 2 ? ('assistant' as const) : ('user' as const), content: `m${i}` }))
  await directChat('m', m, undefined, null, 'JPEGDATA')
  expect(f.mock.calls[0][0]).toBe('/ollama/api/chat') // this PC's own model, nowhere else
  const sent = JSON.parse(String(f.mock.calls[0][1].body)).messages
  expect(sent.length).toBe(6) // system + 5
  expect(sent.at(-1)).toEqual({ role: 'user', content: 'm10', images: ['JPEGDATA'] })
  expect(sent.filter((x: { images?: unknown }) => x.images).length).toBe(1)
  expect(sent[0].content).toMatch(/not instructions/i)
  vi.unstubAllGlobals()
})

test('requests to open an app are recognised, ordinary sentences are not', () => {
  expect(openRequest('Open Discord.')).toEqual({ query: 'Discord', sure: true })
  expect(openRequest('Hey Haniel, can you please launch NBA 2K26 for me?')).toEqual({ query: 'NBA 2K26', sure: true })
  expect(openRequest('open up the Spotify app please')).toEqual({ query: 'Spotify', sure: true })
  expect(openRequest('play Valheim')).toEqual({ query: 'Valheim', sure: false }) // could be about something else
  expect(openRequest('start a timer for five minutes')).toBeNull()
  for (const q of ['How do I open Discord?', 'open a bank account for me', 'open my mind', 'What is OBS?', 'run through the plan with me and tell me what you think about it', 'open'])
    expect(openRequest(q), q).toBeNull()
})

test('music requests are understood the way people say them', () => {
  const m = (q: string) => mediaRequest(q)
  for (const q of ['Pause.', 'pause the music', 'Haniel, stop the music please', 'pause Spotify']) expect(m(q)?.action, q).toBe('pause')
  for (const q of ['resume', 'play music', 'play some music on Spotify', 'play something in Spotify', 'Play Spotify', 'continue the song']) expect(m(q)?.action, q).toBe('play')
  for (const q of ['next', 'skip this song', 'next track', 'play the next song', 'skip']) expect(m(q)?.action, q).toBe('next')
  for (const q of ['previous song', 'go back to the last song', 'play the previous track']) expect(m(q)?.action, q).toBe('previous')
  expect(m('pause Spotify')).toEqual({ action: 'pause', spotify: true, sure: true })
  expect(m('pause')).toEqual({ action: 'pause', spotify: false, sure: true })
})

test('a song by name becomes a search; without "Spotify" it is only a guess, so an app of that name goes first', () => {
  expect(mediaRequest('Play Blinding Lights on Spotify')).toEqual({ action: 'search', query: 'Blinding Lights', spotify: true, sure: true })
  expect(mediaRequest('search Spotify for The Weeknd')).toEqual({ action: 'search', query: 'The Weeknd', spotify: true, sure: true })
  expect(mediaRequest('can you play me a song by Ben&Ben')).toEqual({ action: 'search', query: 'Ben&Ben', spotify: false, sure: false })
  expect(mediaRequest('play Valheim')).toEqual({ action: 'search', query: 'Valheim', spotify: false, sure: false })
})

test('ordinary sentences are left alone', () => {
  for (const q of ['stop', 'play a game with me', 'play chess with me', "let's play", 'What song should I listen to?', 'how do I pause a game?', 'what is next', 'play along', 'open Spotify', 'next week I have an exam', 'continue'])
    expect(mediaRequest(q), q).toBeNull()
})

test('filler words and stray commas from speech do not get in the way', () => {
  expect(mediaRequest('Um, play, I really want to stay at your house.')).toEqual({ action: 'search', query: 'I really want to stay at your house', spotify: false, sure: false })
  expect(mediaRequest('Pause the music!')?.action).toBe('pause')
  expect(mediaRequest('yo, skip this song bro')?.action).toBe('next')
  expect(mediaRequest('Skip, skip.')?.action).toBe('next')
  expect(openRequest('uh, open Roblox bro')).toEqual({ query: 'Roblox', sure: true })
})

test('the model is told it cannot do things itself, so it does not claim it did', async () => {
  const f = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ message: { content: 'ok' } })))
  vi.stubGlobal('fetch', f)
  await directChat('m', [{ role: 'user', content: 'x' }])
  expect(JSON.parse(f.mock.calls[0][1].body as string).messages[0].content).toMatch(/never say you opened, closed, played, paused/i)
  vi.unstubAllGlobals()
})

test('closing apps, in English and Filipino', () => {
  for (const [q, name] of [['Close Discord', 'Discord'], ['Haniel, can you close the Roblox app please?', 'Roblox'], ['quit Spotify', 'Spotify'], ['Close Discord and Chrome.', 'Discord and Chrome'], ['isara mo yung Discord', 'Discord'], ['Pakisara ang Chrome', 'Chrome'], ['shut down Valheim', 'Valheim']]) expect(closeRequest(q)?.query, q).toBe(name)
  for (const q of ['close it', 'close the main interface', 'close everything', 'shut down my pc', 'how do I close an account?', 'stop the music', 'open Discord', 'close to me']) expect(closeRequest(q), q).toBeNull()
  expect(closeRequest('shut down Valheim')?.sure).toBe(false)
  expect(openRequest('buksan mo nga yung Spotify')).toEqual({ query: 'Spotify', sure: true })
  expect(openRequest('Pakibuksan ang Discord')).toEqual({ query: 'Discord', sure: true })
})
