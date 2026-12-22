// App settings: a small JSON file in Electron's user-data folder, validated field by field.
import { readFileSync, writeFileSync } from 'node:fs'
import type { Corner, Point } from './overlay.ts'

export interface Settings {
  /** Electron accelerator that opens/closes the main interface, e.g. "Ctrl+Alt+G" */
  showHotkey: string
  /** starts listening, and stops it (then HANIEL answers out loud), even with the window hidden */
  voiceHotkey: string
  /** cancels a recording or the request in progress */
  cancelHotkey: string
  /** stops HANIEL talking */
  stopSpeechHotkey: string
  /** says the last answer again */
  repeatHotkey: string
  /** takes one picture of the screen, then listens for a question about it */
  screenHotkey: string
  /** start the tray at Windows login */
  startWithWindows: boolean
  /** seconds after login before HANIEL's server is started (keeps login fast) */
  serverDelaySeconds: number
  /** screen corner for the floating core */
  orbCorner: Corner
  /** where it was dragged to (its centre), or null for the corner */
  orbPosition: Point | null
  /** between questions: hide the core, or keep a calm one on screen */
  idleOrb: 'hide' | 'show'
  /** show what was heard and answered next to the core */
  showBubble: boolean
  /** how long the text stays after HANIEL finishes */
  bubbleSeconds: number
}

export const DEFAULT_SETTINGS: Settings = {
  showHotkey: 'Ctrl+Alt+G', voiceHotkey: 'Ctrl+Alt+V', cancelHotkey: 'Ctrl+Alt+X', stopSpeechHotkey: 'Ctrl+Alt+S', repeatHotkey: 'Ctrl+Alt+R', screenHotkey: 'Ctrl+Alt+E',
  startWithWindows: true, serverDelaySeconds: 60,
  orbCorner: 'bottom-right', orbPosition: null, idleOrb: 'hide', showBubble: true, bubbleSeconds: 8,
}

const HOTKEYS = ['showHotkey', 'voiceHotkey', 'cancelHotkey', 'stopSpeechHotkey', 'repeatHotkey', 'screenHotkey'] as const
const CORNERS: readonly unknown[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right']
/** used only when both the chosen key and the default are already taken by another action */
const SPARE_KEYS = ['Ctrl+Alt+F7', 'Ctrl+Alt+F8', 'Ctrl+Alt+F9', 'Ctrl+Alt+F10', 'Ctrl+Alt+F11', 'Ctrl+Alt+F12']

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
  const o = { ...(raw && typeof raw === 'object' ? raw : {}) } as Record<string, unknown>
  // before Ambient Mode (no repeat key yet) Alt+Space was the default: don't keep opening the window with it
  if (!('repeatHotkey' in o) && o.showHotkey === 'Alt+Space') delete o.showHotkey
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  const pos = o.orbPosition as Partial<Point> | null | undefined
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
    orbCorner: CORNERS.includes(o.orbCorner) ? (o.orbCorner as Corner) : DEFAULT_SETTINGS.orbCorner,
    orbPosition: pos && num(pos.x) && num(pos.y) ? { x: Math.round(pos.x), y: Math.round(pos.y) } : null,
    idleOrb: o.idleOrb === 'show' ? 'show' : 'hide',
    showBubble: typeof o.showBubble === 'boolean' ? o.showBubble : DEFAULT_SETTINGS.showBubble,
    bubbleSeconds: num(o.bubbleSeconds) ? Math.min(60, Math.max(2, Math.round(o.bubbleSeconds))) : DEFAULT_SETTINGS.bubbleSeconds,
  }
}

export function loadSettings(file: string): Settings {
  try { return parseSettings(JSON.parse(readFileSync(file, 'utf-8'))) } catch { return { ...DEFAULT_SETTINGS } }
}

export function saveSettings(file: string, s: Settings): void {
  writeFileSync(file, JSON.stringify(s, null, 2) + '\n', 'utf-8')
}
