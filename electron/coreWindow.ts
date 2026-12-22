// The floating core's window: transparent, always on top, never takes keyboard focus. Clicks pass
// through it except on the orb itself, which can be dragged, or clicked to talk.
import { BrowserWindow, ipcMain, screen } from 'electron'
import { join } from 'node:path'
import type { OrbWindow, View } from './ambient.ts'
import { OVERLAY, overOrb, placeOverlay, type Corner, type Placement, type Point } from './overlay.ts'

export interface CoreWindowOptions {
  origin: string
  place: () => { position: Point | null; corner: Corner }
  onMoved: (center: Point) => void
  onClick: () => void
  onMenu: () => void
}

export class CoreWindow implements OrbWindow {
  private win: BrowserWindow | null = null
  private ready = false
  private view: View = { state: 'idle', bubble: null }
  private spot!: Placement
  private on = false
  private poll: ReturnType<typeof setInterval> | undefined
  private grab: { cursor: Point; bounds: Point; moved: boolean; timer: ReturnType<typeof setInterval> } | null = null
  private o: CoreWindowOptions

  constructor(o: CoreWindowOptions) {
    this.o = o
    const mine = (e: Electron.IpcMainEvent) => !!this.win && e.sender === this.win.webContents
    ipcMain.on('core:ready', (e) => { if (mine(e)) { this.ready = true; this.send() } })
    ipcMain.on('core:drag-start', (e) => { if (mine(e)) this.dragStart() })
    ipcMain.on('core:drag-end', (e) => { if (mine(e)) this.dragEnd() })
  }

  get window() { return this.win }

  /** Create it ahead of time, off screen, so the first key press shows it at once. */
  prepare() {
    if (this.win) return
    const w = new BrowserWindow({
      width: OVERLAY.width, height: OVERLAY.height,
      show: false, frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, focusable: false, hasShadow: false, alwaysOnTop: true, title: 'HANIEL core',
      webPreferences: { preload: join(__dirname, 'overlayPreload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    this.win = w
    w.setAlwaysOnTop(true, 'screen-saver')
    w.setIgnoreMouseEvents(true)
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('context-menu', () => this.o.onMenu())
    w.on('closed', () => { this.win = null; this.ready = false })
    this.reposition()
    void w.loadURL(`${this.o.origin}/overlay.html`)
  }

  reposition() {
    const { position, corner } = this.o.place()
    const display = position ? screen.getDisplayNearestPoint(position) : screen.getPrimaryDisplay()
    this.spot = placeOverlay(position, corner, display.workArea)
    this.win?.setBounds(this.spot.bounds)
    this.send()
  }

  show() {
    this.on = true
    this.prepare()
    this.reposition()
    this.win!.showInactive() // the game or program in front keeps the keyboard
    this.win!.moveTop()
    this.send()
    clearInterval(this.poll)
    // only the orb catches the mouse; checked by position, so no system-wide mouse hook is needed
    this.poll = setInterval(() => {
      if (!this.grab) this.win?.setIgnoreMouseEvents(!overOrb(screen.getCursorScreenPoint(), this.spot.center))
    }, 100)
  }

  hide() {
    this.on = false
    clearInterval(this.poll)
    this.dragEnd(true)
    this.win?.setIgnoreMouseEvents(true)
    this.win?.hide()
    this.send()
  }

  render(v: View) { this.view = v; this.send() }
  level(v: number) { if (this.on && this.ready) this.win?.webContents.send('core:level', v) }

  private send() {
    if (!this.win || !this.ready) return
    const wc = this.win.webContents
    wc.send('core:layout', { h: this.spot.h, v: this.spot.v })
    wc.send('core:view', this.view)
    wc.send('core:run', this.on)
  }

  private dragStart() {
    if (this.grab || !this.win) return
    const b = this.win.getBounds()
    const g = { cursor: screen.getCursorScreenPoint(), bounds: { x: b.x, y: b.y }, moved: false, timer: setInterval(() => {
      const now = screen.getCursorScreenPoint()
      const dx = now.x - g.cursor.x, dy = now.y - g.cursor.y
      if (!g.moved && Math.hypot(dx, dy) < 5) return
      g.moved = true
      this.win?.setBounds({ x: g.bounds.x + dx, y: g.bounds.y + dy, width: OVERLAY.width, height: OVERLAY.height })
    }, 16) }
    this.grab = g
  }

  private dragEnd(cancelled = false) {
    const g = this.grab
    if (!g) return
    this.grab = null
    clearInterval(g.timer)
    if (cancelled) return
    if (!g.moved) { this.o.onClick(); return }
    const now = screen.getCursorScreenPoint()
    this.o.onMoved({ x: this.spot.center.x + now.x - g.cursor.x, y: this.spot.center.y + now.y - g.cursor.y })
    this.reposition()
  }
}
