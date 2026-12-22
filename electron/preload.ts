// The only bridge between HANIEL's page and the app: a few named actions, no Node access.
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('haniel', {
  isApp: true,
  /** hide the window (it keeps running in the tray) */
  hide: (): Promise<void> => ipcRenderer.invoke('haniel:hide'),
  onShown: (cb: () => void): void => { ipcRenderer.on('haniel:shown', () => cb()) },
  onHidden: (cb: () => void): void => { ipcRenderer.on('haniel:hidden', () => cb()) },
  /** the page has booted: hotkey actions may be delivered */
  ready: (): Promise<void> => ipcRenderer.invoke('haniel:ready'),
  /** the core's state, for the tray icon (the app ignores anything it doesn't know) */
  setState: (state: string): Promise<void> => ipcRenderer.invoke('haniel:state', String(state)),
  /** text for the floating core's bubble: what was heard, the answer, a notice or a problem */
  say: (kind: string, text: string): Promise<void> => ipcRenderer.invoke('haniel:say', String(kind), String(text).slice(0, 2000)),
  /** loudness of the voice being heard or spoken, 0..1 */
  level: (v: number): void => ipcRenderer.send('haniel:level', Number(v)),
  /** open the main interface (asked for by voice) */
  open: (): Promise<void> => ipcRenderer.invoke('haniel:open'),
  /** states of the agents taking part in the current task, drawn as small nodes around the core */
  agents: (states: string[]): Promise<void> => ipcRenderer.invoke('haniel:agents', states),
  /** open an installed app by name; the app decides what, if anything, that matches */
  /** ask an open app to close, as its X button would */
  closeApp: (name: string, choosing: boolean): Promise<unknown> => ipcRenderer.invoke('haniel:close-app', String(name).slice(0, 200), choosing === true),
  openApp: (name: string, choosing: boolean): Promise<unknown> => ipcRenderer.invoke('haniel:open-app', String(name).slice(0, 200), choosing === true),
  /** play, pause or skip whatever is playing on this PC */
  media: (action: string, spotify: boolean): Promise<unknown> => ipcRenderer.invoke('haniel:media', String(action), spotify === true),
  /** find a song in Spotify and start it */
  playSong: (query: string): Promise<unknown> => ipcRenderer.invoke('haniel:play-song', String(query).slice(0, 150)),
  /** one picture of the screen, for the question being asked now; the core shows that it was taken */
  look: (): Promise<unknown> => ipcRenderer.invoke('haniel:look'),
  /** that picture is no longer in use */
  lookDone: (): Promise<void> => ipcRenderer.invoke('haniel:look-done'),
  onLookAndTalk: (cb: () => void): void => { ipcRenderer.on('haniel:look-and-talk', () => cb()) },
  onRepeat: (cb: () => void): void => { ipcRenderer.on('haniel:repeat', () => cb()) },
  onVoiceToggle: (cb: () => void): void => { ipcRenderer.on('haniel:voice-toggle', () => cb()) },
  onCancel: (cb: () => void): void => { ipcRenderer.on('haniel:cancel', () => cb()) },
  onStopSpeech: (cb: () => void): void => { ipcRenderer.on('haniel:stop-speech', () => cb()) },
})
