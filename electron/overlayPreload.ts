// Bridge for the floating core's page: it receives what to draw and reports drags. Nothing else.
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('hanielCore', {
  onView: (cb: (v: unknown) => void): void => { ipcRenderer.on('core:view', (_e, v) => cb(v)) },
  onLevel: (cb: (v: number) => void): void => { ipcRenderer.on('core:level', (_e, v) => cb(Number(v))) },
  onLayout: (cb: (l: unknown) => void): void => { ipcRenderer.on('core:layout', (_e, l) => cb(l)) },
  onRun: (cb: (on: boolean) => void): void => { ipcRenderer.on('core:run', (_e, on) => cb(on === true)) },
  ready: (): void => ipcRenderer.send('core:ready'),
  dragStart: (): void => ipcRenderer.send('core:drag-start'),
  dragEnd: (): void => ipcRenderer.send('core:drag-end'),
})
