// @vitest-environment node
import { expect, test, vi } from 'vitest'
import { isMediaAction, mediaScript, MediaControl, songScript, songSearch, spotifySearch } from './media.ts'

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

test('a song name never becomes part of the script, only data beside it', async () => {
  const run = vi.fn(async () => '{"ok":true,"app":"Spotify","title":"Blinding Lights","artist":"The Weeknd","changed":true}')
  const m = new MediaControl({ run, openSpotify: vi.fn(), wait: async () => {} })
  const nasty = `x'; Remove-Item C:\\ -Recurse #`
  expect(await m.playSong(nasty)).toMatchObject({ ok: true, title: 'Blinding Lights' })
  expect(run).toHaveBeenCalledWith(songScript, { HANIEL_SONG: nasty, HANIEL_SEARCH: songSearch(nasty) })
  expect(songScript).not.toContain('Invoke-Expression')
  expect(await m.playSong('   ')).toEqual({ ok: false, why: 'failed' })
})

test('when the play button could not be found, that is said', async () => {
  const m = new MediaControl({ run: async () => '{"ok":false,"why":"notfound"}', openSpotify: vi.fn(), wait: async () => {} })
  expect(await m.playSong('zzz')).toEqual({ ok: false, why: 'notfound' })
})

test('a song is looked up among songs only; playlists and albums among everything', () => {
  expect(songSearch('Blinding Lights')).toBe('spotify:search:Blinding%20Lights:tracks')
  expect(songSearch('my gym playlist')).toBe(spotifySearch('my gym playlist'))
  expect(songSearch('the album After Hours')).toBe(spotifySearch('the album After Hours'))
  expect(songSearch('  ')).toBeNull()
})
