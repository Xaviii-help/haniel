// App settings: a small JSON file in Electron's user-data folder, validated field by field.
import { readFileSync, writeFileSync } from 'node:fs'

export interface Settings {
  /** Electron accelerator that shows/hides the main window, e.g. "Alt+Space" */
  showHotkey: string
  /** starts listening, and stops it (then HANIEL answers out loud), even with the window hidden */
  voiceHotkey: string
  /** cancels a recording or the request in progress */
  cancelHotkey: string
  /** stops HANIEL talking */
  stopSpeechHotkey: string
  /** start the tray at Windows login */
  startWithWindows: boolean
  /** seconds after login before HANIEL's server is started (keeps login fast) */
  serverDelaySeconds: number
}

export const DEFAULT_SETTINGS: Settings = {
  showHotkey: 'Alt+Space', voiceHotkey: 'Ctrl+Alt+V', cancelHotkey: 'Ctrl+Alt+X', stopSpeechHotkey: 'Ctrl+Alt+S',
  startWithWindows: true, serverDelaySeconds: 60,
}

const HOTKEYS = ['showHotkey', 'voiceHotkey', 'cancelHotkey', 'stopSpeechHotkey'] as const
/** used only when both the chosen key and the default are already taken by another action */
const SPARE_KEYS = ['Ctrl+Alt+F7', 'Ctrl+Alt+F8', 'Ctrl+Alt+F9', 'Ctrl+Alt+F10']

const MODIFIERS = new Set(['alt', 'shift', 'ctrl', 'control', 'command', 'cmd', 'commandorcontrol', 'cmdorctrl', 'super', 'meta', 'altgr', 'option'])

/** Global shortcuts need modifier(s) plus exactly one non-modifier key. */
function validHotkey(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 60) return false
  const parts = v.split('+').map((p) => p.trim())
  if (parts.some((p) => !p)) return false
  const keys = parts.filter((p) => !MODIFIERS.has(p.toLowerCase()))
  return keys.length === 1 && keys.length < parts.length && /^[A-Za-z0-9]+$|^[`\-=[\];',./\\]$/.test(keys[0])
}

export function parseSettings(raw: unknown): Settings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const delay = typeof o.serverDelaySeconds === 'number' && Number.isFinite(o.serverDelaySeconds) && o.serverDelaySeconds >= 0
    ? Math.min(600, Math.round(o.serverDelaySeconds)) : DEFAULT_SETTINGS.serverDelaySeconds
  const used = new Set<string>()
  const keys = {} as Record<(typeof HOTKEYS)[number], string>
  for (const k of HOTKEYS) {
    const pick = [o[k], DEFAULT_SETTINGS[k], ...SPARE_KEYS].find((v): v is string => validHotkey(v) && !used.has(v.toLowerCase()))!
    used.add(pick.toLowerCase())
    keys[k] = pick
  }
  return {
    ...keys,
    startWithWindows: typeof o.startWithWindows === 'boolean' ? o.startWithWindows : DEFAULT_SETTINGS.startWithWindows,
    serverDelaySeconds: delay,
  }
}

export function loadSettings(file: string): Settings {
  try { return parseSettings(JSON.parse(readFileSync(file, 'utf-8'))) } catch { return { ...DEFAULT_SETTINGS } }
}

export function saveSettings(file: string, s: Settings): void {
  writeFileSync(file, JSON.stringify(s, null, 2) + '\n', 'utf-8')
}
