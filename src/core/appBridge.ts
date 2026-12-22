// The page's side of the desktop app: the bridge the app's preload exposes, and hidden/shown events.

type MediaResult = { ok: true; app: string; title: string; artist: string; changed: boolean } | { ok: false; why: 'none' | 'refused' | 'failed' | 'notfound' }

export interface HanielApp {
  isApp: true
  hide: () => Promise<void>
  onShown: (cb: () => void) => void
  onHidden: (cb: () => void) => void
  ready: () => Promise<void>
  setState: (state: string) => Promise<void>
  say: (kind: 'heard' | 'answer' | 'notice' | 'error', text: string) => Promise<void>
  level: (v: number) => void
  open: () => Promise<void>
  agents: (states: string[]) => Promise<void>
  /** asks an open app to close, as its X button would */
  closeApp: (name: string, choosing: boolean) => Promise<{ status: 'done'; closed: string[]; background: string[]; waiting: string[] } | { status: 'choose'; names: string[] } | { status: 'none' }>
  /** opens an installed app by name; `choosing` when answering "which one?" */
  openApp: (name: string, choosing: boolean) => Promise<{ status: 'opened' | 'failed' | 'choose'; names: string[] } | { status: 'none' }>
  /** controls the music or video that is open on this PC */
  media: (action: 'play' | 'pause' | 'next' | 'previous', spotify: boolean) => Promise<MediaResult>
  /** finds a song in Spotify and starts it */
  playSong: (query: string) => Promise<MediaResult>
  look: () => Promise<{ ok: true; image: string } | { ok: false; why: string }>
  lookDone: () => Promise<void>
  onLookAndTalk: (cb: () => void) => void
  onRepeat: (cb: () => void) => void
  onVoiceToggle: (cb: () => void) => void
  onCancel: (cb: () => void) => void
  onStopSpeech: (cb: () => void) => void
}

/** The desktop app's bridge, or null when HANIEL runs in a normal browser tab. */
export function appBridge(): HanielApp | null {
  const h = (window as { haniel?: HanielApp }).haniel
  return h && h.isApp === true ? h : null
}

/**
 * Calls `hidden` / `shown` once per real change. In the desktop app only the app itself is trusted:
 * the page starts hidden, and its own visibility flag is wrong while the window is kept awake for
 * voice. Returns a function that stops watching.
 */
export function watchVisibility(h: { hidden: () => void; shown: () => void }): () => void {
  const app = appBridge()
  let isHidden = app ? true : document.hidden
  let active = true
  const set = (hidden: boolean) => {
    if (!active || hidden === isHidden) return
    isHidden = hidden
    if (hidden) h.hidden()
    else h.shown()
  }
  const onVis = () => { if (!app) set(document.hidden) }
  document.addEventListener('visibilitychange', onVis)
  app?.onHidden(() => set(true))
  app?.onShown(() => set(false))
  return () => { active = false; document.removeEventListener('visibilitychange', onVis) }
}
