// The page's side of the desktop app: the bridge the app's preload exposes, and hidden/shown events.

export interface HanielApp {
  isApp: true
  hide: () => Promise<void>
  onShown: (cb: () => void) => void
  onHidden: (cb: () => void) => void
  ready: () => Promise<void>
  setState: (state: string) => Promise<void>
  notice: (text: string) => Promise<void>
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
 * Calls `hidden` / `shown` once per real change, whether the browser (page visibility) or the
 * desktop app (window hidden to the tray) reports it first. Returns a function that stops watching.
 */
export function watchVisibility(h: { hidden: () => void; shown: () => void }): () => void {
  let isHidden = document.hidden
  let active = true
  const set = (hidden: boolean) => {
    if (!active || hidden === isHidden) return
    isHidden = hidden
    if (hidden) h.hidden()
    else h.shown()
  }
  const onVis = () => set(document.hidden)
  document.addEventListener('visibilitychange', onVis)
  const app = appBridge()
  app?.onHidden(() => set(true))
  app?.onShown(() => set(false))
  return () => { active = false; document.removeEventListener('visibilitychange', onVis) }
}
