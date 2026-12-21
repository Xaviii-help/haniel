// The only bridge between HANIEL's page and the app: a few named actions, no Node access.
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('haniel', {
  isApp: true,
  /** hide the window (it keeps running in the tray) */
  hide: (): Promise<void> => ipcRenderer.invoke('haniel:hide'),
  onShown: (cb: () => void): void => { ipcRenderer.on('haniel:shown', () => cb()) },
  onHidden: (cb: () => void): void => { ipcRenderer.on('haniel:hidden', () => cb()) },
})
