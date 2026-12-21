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
  /** a short message shown by the tray while the window is out of sight */
  notice: (text: string): Promise<void> => ipcRenderer.invoke('haniel:notice', String(text).slice(0, 200)),
  onVoiceToggle: (cb: () => void): void => { ipcRenderer.on('haniel:voice-toggle', () => cb()) },
  onCancel: (cb: () => void): void => { ipcRenderer.on('haniel:cancel', () => cb()) },
  onStopSpeech: (cb: () => void): void => { ipcRenderer.on('haniel:stop-speech', () => cb()) },
})
