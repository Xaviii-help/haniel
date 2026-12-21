// @vitest-environment node
import { expect, test } from 'vitest'
import { DEFAULT_SETTINGS, parseSettings } from './settings.ts'

test('missing or broken settings fall back to the defaults', () => {
  expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS)
  expect(parseSettings('nonsense')).toEqual(DEFAULT_SETTINGS)
  expect(DEFAULT_SETTINGS).toEqual({ showHotkey: 'Alt+Space', startWithWindows: true, serverDelaySeconds: 60 })
})

test('valid values are kept, bad ones replaced one by one', () => {
  expect(parseSettings({ showHotkey: 'Ctrl+Alt+H', startWithWindows: false, serverDelaySeconds: 10 }))
    .toEqual({ showHotkey: 'Ctrl+Alt+H', startWithWindows: false, serverDelaySeconds: 10 })
  expect(parseSettings({ showHotkey: '', startWithWindows: 'yes', serverDelaySeconds: -5 })).toEqual(DEFAULT_SETTINGS)
  expect(parseSettings({ serverDelaySeconds: 99999 }).serverDelaySeconds).toBe(600)
})

test('a hotkey must combine a modifier with one key; modifier-only keys are refused', () => {
  expect(parseSettings({ showHotkey: 'Alt+Space' }).showHotkey).toBe('Alt+Space')
  expect(parseSettings({ showHotkey: 'CommandOrControl+Shift+F1' }).showHotkey).toBe('CommandOrControl+Shift+F1')
  expect(parseSettings({ showHotkey: 'Alt' }).showHotkey).toBe('Alt+Space')
  expect(parseSettings({ showHotkey: 'H' }).showHotkey).toBe('Alt+Space')
  expect(parseSettings({ showHotkey: 'Alt+Space+Q' }).showHotkey).toBe('Alt+Space')
})
