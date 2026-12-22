import { afterEach, expect, test, vi } from 'vitest'
import { mightBeCommand, parseWanted, understand } from './understand'

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)
afterEach(() => fetchMock.mockReset())
const reply = (v: unknown) => new Response(JSON.stringify({ message: { content: JSON.stringify(v) } }))

test('only messages that could be about music or apps cost an extra look', () => {
  expect(mightBeCommand('Skip... next... next music place.')).toBe(true)
  expect(mightBeCommand('can you just pause it for me?')).toBe(true)
  for (const q of ['Haniel, buksan mo nga yung Spotify', 'patugtugin mo Blinding Lights', 'itigil mo yung tugtog', 'sunod na kanta', 'i-pause mo']) expect(mightBeCommand(q), q).toBe(true)
  expect(mightBeCommand('Anong oras na ngayon?')).toBe(false)
  expect(mightBeCommand("What's 25 times 36?")).toBe(false)
  expect(mightBeCommand('play '.repeat(200))).toBe(false)
})

test('the model’s answer becomes one known action, or nothing', () => {
  expect(parseWanted('{"action":"play_song","name":"Blinding Lights"}')).toEqual({ kind: 'music', request: { action: 'search', query: 'Blinding Lights', spotify: true, sure: true } })
  expect(parseWanted('{"action":"play_song","name":" "}')).toEqual({ kind: 'music', request: { action: 'play', spotify: false, sure: true } })
  expect(parseWanted('{"action":"pause","name":""}')).toEqual({ kind: 'music', request: { action: 'pause', spotify: false, sure: true } })
  expect(parseWanted('{"action":"close_app","name":"Roblox"}')).toEqual({ kind: 'close', name: 'Roblox' })
  expect(parseWanted('{"action":"close_app","name":""}')).toBeNull()
  expect(parseWanted('{"action":"open_app","name":"Roblox"}')).toEqual({ kind: 'open', name: 'Roblox' })
  for (const bad of ['', 'null', '{"action":"delete_files","name":"C:"}', '{"action":"open_app","name":""}', '{"action":"none","name":"x"}']) expect(parseWanted(bad), bad).toBeNull()
})

test('it is asked with the earlier messages, so "it" can mean the song from before', async () => {
  fetchMock.mockResolvedValue(reply({ action: 'next', name: '' }))
  expect(await understand('m', 'again', ['skip this'])).toEqual({ kind: 'music', request: { action: 'next', spotify: false, sure: true } })
  const sent = JSON.parse(fetchMock.mock.calls[0][1].body)
  expect(sent.messages[1].content).toContain('"skip this"')
  expect(sent.options.num_ctx).toBe(8192) // same as every other request, or the model would load twice
  fetchMock.mockResolvedValue(new Response('{}', { status: 500 }))
  expect(await understand('m', 'again', [])).toBeNull()
})
