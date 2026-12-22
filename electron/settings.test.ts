// @vitest-environment node
import { expect, test } from 'vitest'
import { DEFAULT_SETTINGS, parseSettings } from './settings.ts'

test('missing or broken settings fall back to the defaults', () => {
  expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS)
  expect(parseSettings('nonsense')).toEqual(DEFAULT_SETTINGS)
  expect(DEFAULT_SETTINGS).toEqual({
    showHotkey: 'Ctrl+Alt+G', voiceHotkey: 'Ctrl+Alt+V', cancelHotkey: 'Ctrl+Alt+X', stopSpeechHotkey: 'Ctrl+Alt+S', repeatHotkey: 'Ctrl+Alt+R', screenHotkey: 'Ctrl+Alt+E',
    startWithWindows: true, serverDelaySeconds: 60,
    orbCorner: 'bottom-right', orbPosition: null, idleOrb: 'hide', showBubble: true, bubbleSeconds: 8,
  })
})

test('valid values are kept, bad ones replaced one by one', () => {
  expect(parseSettings({ showHotkey: 'Ctrl+Alt+H', startWithWindows: false, serverDelaySeconds: 10 }))
    .toEqual({ ...DEFAULT_SETTINGS, showHotkey: 'Ctrl+Alt+H', startWithWindows: false, serverDelaySeconds: 10 })
  expect(parseSettings({ showHotkey: '', startWithWindows: 'yes', serverDelaySeconds: -5 })).toEqual(DEFAULT_SETTINGS)
  expect(parseSettings({ serverDelaySeconds: 99999 }).serverDelaySeconds).toBe(600)
})

test('a hotkey must combine a modifier with one key; modifier-only keys are refused', () => {
  expect(parseSettings({ showHotkey: 'Alt+Space', repeatHotkey: 'Ctrl+Alt+R' }).showHotkey).toBe('Alt+Space')
  expect(parseSettings({ showHotkey: 'CommandOrControl+Shift+F1' }).showHotkey).toBe('CommandOrControl+Shift+F1')
  expect(parseSettings({ showHotkey: 'Alt' }).showHotkey).toBe('Ctrl+Alt+G')
  expect(parseSettings({ showHotkey: 'H' }).showHotkey).toBe('Ctrl+Alt+G')
  expect(parseSettings({ showHotkey: 'Alt+Space+Q' }).showHotkey).toBe('Ctrl+Alt+G')
})

test('voice hotkeys are validated like the show hotkey', () => {
  const s = parseSettings({ voiceHotkey: 'Alt+F9', cancelHotkey: 'Alt', stopSpeechHotkey: 'Shift+F10' })
  expect(s.voiceHotkey).toBe('Alt+F9')
  expect(s.cancelHotkey).toBe('Ctrl+Alt+X')
  expect(s.stopSpeechHotkey).toBe('Shift+F10')
})

test('two actions can never share one hotkey: the later one goes back to its default', () => {
  const s = parseSettings({ showHotkey: 'Ctrl+Alt+V', voiceHotkey: 'ctrl+alt+v' })
  expect(s.showHotkey).toBe('Ctrl+Alt+V')
  expect(s.voiceHotkey).not.toBe('ctrl+alt+v')
  const all = [s.showHotkey, s.voiceHotkey, s.cancelHotkey, s.stopSpeechHotkey, s.repeatHotkey].map((k) => k.toLowerCase())
  expect(new Set(all).size).toBe(5)
})

test('a settings file from before Ambient Mode moves the window off Alt+Space, its old default', () => {
  expect(parseSettings({ showHotkey: 'Alt+Space', voiceHotkey: 'Ctrl+Alt+V' }).showHotkey).toBe('Ctrl+Alt+G')
  expect(parseSettings({ showHotkey: 'Alt+F2', voiceHotkey: 'Ctrl+Alt+V' }).showHotkey).toBe('Alt+F2')
})

test('floating core settings are checked one by one', () => {
  expect(parseSettings({ orbCorner: 'top-left', idleOrb: 'show', showBubble: false, bubbleSeconds: 500, orbPosition: { x: 10.4, y: 20 } }))
    .toMatchObject({ orbCorner: 'top-left', idleOrb: 'show', showBubble: false, bubbleSeconds: 60, orbPosition: { x: 10, y: 20 } })
  expect(parseSettings({ orbCorner: 'middle', idleOrb: 1, bubbleSeconds: 'x', orbPosition: { x: 'a' } })).toEqual(DEFAULT_SETTINGS)
})
