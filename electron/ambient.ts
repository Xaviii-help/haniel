// Ambient Mode: decides when the floating core is on screen and what it shows. No windows in here.
export type Kind = 'heard' | 'answer' | 'notice' | 'error'
export interface View { state: string; bubble: { kind: Kind; text: string } | null; /** a picture of the screen is in use */ screen?: boolean; /** states of the agents at work */ agents?: string[] }
export interface AmbientPrefs { idleOrb: 'hide' | 'show'; showBubble: boolean; bubbleSeconds: number }
export interface OrbWindow { show: () => void; hide: () => void; render: (v: View) => void }

/** The page passes through "idle" between listening and thinking: wait this long before leaving. */
const GRACE_MS = 1200
const KINDS: readonly string[] = ['heard', 'answer', 'notice', 'error']
export const isKind = (k: unknown): k is Kind => typeof k === 'string' && KINDS.includes(k)

export class Ambient {
  private view: View = { state: 'idle', bubble: null }
  private failed = false
  private wanted = false
  private guiOpen = false
  private visible = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private win: OrbWindow
  private prefs: () => AmbientPrefs

  constructor(win: OrbWindow, prefs: () => AmbientPrefs) {
    this.win = win
    this.prefs = prefs
  }

  start() { this.settle() }

  private get active() { return this.view.state !== 'idle' || !!this.view.screen }

  /** What HANIEL is really doing, as reported by its page. */
  state(s: string) {
    if (s === 'listening' || (s === 'thinking' && this.view.bubble?.kind !== 'heard')) this.clearBubble()
    this.view = { ...this.view, state: s }
    this.settle()
  }

  say(kind: Kind, text: string) {
    if ((kind === 'heard' || kind === 'answer') && !this.prefs().showBubble) return
    this.failed = kind === 'error'
    this.view = { ...this.view, bubble: { kind, text } }
    this.settle()
  }

  /** Real states of the agents in the current task; empty when none. */
  agents(states: string[]) {
    const { agents: _was, ...rest } = this.view
    this.view = states.length ? { ...rest, agents: states } : rest
    this.apply()
  }

  /** A picture of the screen was taken (true) or is no longer in use (false). */
  screen(on: boolean) {
    const { screen: _was, ...rest } = this.view
    this.view = on ? { ...rest, screen: true } : rest
    this.settle()
  }

  /** The main interface shows everything itself, so the core steps aside while it is open. */
  gui(open: boolean) {
    this.guiOpen = open
    this.apply()
  }

  /** Settings changed. */
  refresh() { this.settle() }

  private clearBubble() {
    this.failed = false
    this.view = { ...this.view, bubble: null }
  }

  private settle() {
    clearTimeout(this.timer)
    if (this.active || this.view.bubble) this.wanted = true
    if (!this.active) {
      if (this.view.bubble) {
        this.timer = setTimeout(() => { this.clearBubble(); this.settle() }, this.prefs().bubbleSeconds * 1000)
      } else if (this.prefs().idleOrb === 'show') {
        this.wanted = true
      } else if (this.wanted) {
        this.timer = setTimeout(() => { this.wanted = false; this.apply() }, GRACE_MS)
      }
    }
    this.apply()
  }

  private apply() {
    this.win.render(this.failed ? { ...this.view, state: 'error' } : this.view)
    const on = this.wanted && !this.guiOpen
    if (on === this.visible) return
    this.visible = on
    if (on) this.win.show()
    else this.win.hide()
  }
}
