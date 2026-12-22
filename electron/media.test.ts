// @vitest-environment node
import { expect, test, vi } from 'vitest'
import { isMediaAction, mediaScript, MediaControl, spotifySearch } from './media.ts'

test('only known actions reach Windows, and nothing the user said does', () => {
  expect(isMediaAction('pause')).toBe(true)
  for (const bad of ['search', 'pause; calc', '', null, 3]) expect(isMediaAction(bad)).toBe(false)
  expect(mediaScript('next', true)).toContain("$action = 'next'")
  expect(mediaScript('next', true)).toContain('$onlySpotify = $true')
})

test('a search opens Spotify with the text safely encoded', () => {
  expect(spotifySearch('AC/DC & "friends"')).toBe('spotify:search:AC%2FDC%20%26%20%22friends%22')
  expect(spotifySearch('  ')).toBeNull()
})

test('reports what the player really did', async () => {
  const run = vi.fn(async () => '{"ok":true,"app":"Spotify","title":"Tadhana","artist":"Up Dharma Down","changed":true}')
  const m = new MediaControl({ run, openSpotify: vi.fn(), wait: async () => {} })
  expect(await m.do('next', false)).toEqual({ ok: true, app: 'Spotify', title: 'Tadhana', artist: 'Up Dharma Down', changed: true })
  run.mockResolvedValueOnce('')
  expect(await m.do('pause', false)).toEqual({ ok: false, why: 'failed' })
})

test('"play" with nothing open starts Spotify and waits for it; other actions do not', async () => {
  const none = '{"ok":false,"why":"none"}'
  const run = vi.fn(async () => none)
  const openSpotify = vi.fn(async () => true)
  const m = new MediaControl({ run, openSpotify, wait: async () => {} })
  expect(await m.do('pause', false)).toEqual({ ok: false, why: 'none' })
  expect(openSpotify).not.toHaveBeenCalled()
  run.mockResolvedValueOnce(none).mockResolvedValueOnce(none).mockResolvedValueOnce('{"ok":true,"app":"Spotify","title":"X","artist":"","changed":false}')
  expect(await m.do('play', false)).toMatchObject({ ok: true, title: 'X' })
  expect(openSpotify).toHaveBeenCalledTimes(1)
  openSpotify.mockResolvedValueOnce(false)
  expect(await m.do('play', true)).toEqual({ ok: false, why: 'none' })
})
