// HANIEL desktop app: tray, global hotkey, quiet start with Windows, and the page in a borderless window.
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, screen, session, shell, Tray, type IpcMainInvokeEvent } from 'electron'
import type { Server } from 'node:http'
import { join, resolve } from 'node:path'
import { openVault } from '../server/vaultPlugin.ts'
import { orbPng } from './icon.ts'
import { ensureServer, loginArgs, stopServer } from './launcher.ts'
import { createLocalServer } from './localServer.ts'
import { loadSettings, saveSettings, type Settings } from './settings.ts'

const PORT = 5199
const ORIGIN = `http://127.0.0.1:${PORT}`
const API = 'http://127.0.0.1:8000'
const OLLAMA = 'http://127.0.0.1:11434'
const UI_ROOT = resolve(__dirname, '..') // haniel-ui
const JARVIS_ROOT = resolve(UI_ROOT, '..') // W:\Jarvis
const STARTUP = process.argv.includes('--startup')

let win: BrowserWindow | null = null
let tray: Tray | null = null
let settings: Settings
let settingsFile = ''
let startedServer = false
let quitting = false
let localServer: Server | null = null
const vault = openVault()

// sounds and speech may start without a click: the app is summoned on purpose
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.setAppUserModelId('HANIEL')

const log = (m: string) => console.log(m)

function fromOurPage(e: IpcMainInvokeEvent): boolean {
  return e.senderFrame?.origin === ORIGIN
}

function createWindow(): BrowserWindow {
  const area = screen.getPrimaryDisplay().workAreaSize
  const w = new BrowserWindow({
    width: Math.round(area.width * 0.8),
    height: Math.round(area.height * 0.8),
    center: true,
    frame: false,
    show: false,
    alwaysOnTop: true,
    backgroundColor: '#000000',
    title: 'HANIEL',
    icon: nativeImage.createFromBuffer(orbPng(256)),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: true, // hidden window: no animation frames, slowed timers
    },
  })
  w.setMenu(null)
  // the window only ever shows HANIEL's own page; links open in the normal browser
  w.webContents.on('will-navigate', (e, url) => { if (new URL(url).origin !== ORIGIN) e.preventDefault() })
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) && new URL(url).origin !== ORIGIN) void shell.openExternal(url)
    return { action: 'deny' }
  })
  w.on('close', (e) => { if (!quitting) { e.preventDefault(); hideWindow() } })
  w.once('ready-to-show', () => showWindow())
  void w.loadURL(ORIGIN + '/')
  return w
}

function showWindow() {
  if (!win) { win = createWindow(); return } // shows itself once loaded
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  win.webContents.send('haniel:shown')
}

function hideWindow() {
  if (!win || !win.isVisible()) return
  win.hide()
  win.webContents.send('haniel:hidden')
}

function toggleWindow() {
  if (win?.isVisible() && win.isFocused()) hideWindow()
  else showWindow()
}

async function releaseGpu() {
  try {
    const info = await (await fetch(`${API}/v1/info`)).json() as { model?: string }
    if (!info.model) return
    await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: info.model, keep_alive: 0 }) })
    tray?.displayBalloon({ title: 'HANIEL', content: 'Graphics memory released.', iconType: 'none' })
  } catch {
    tray?.displayBalloon({ title: 'HANIEL', content: 'Could not reach Ollama to release the model.', iconType: 'warning' })
  }
}

function applyLoginItem() {
  app.setLoginItemSettings({
    openAtLogin: settings.startWithWindows,
    path: process.execPath,
    args: loginArgs(app.isPackaged, app.getAppPath()),
  })
}

function buildTray() {
  tray = new Tray(nativeImage.createFromBuffer(orbPng(32)))
  tray.setToolTip('HANIEL')
  tray.on('click', () => toggleWindow())
  const menu = () => Menu.buildFromTemplate([
    { label: `Show HANIEL\t${settings.showHotkey}`, click: () => showWindow() },
    { label: 'Release GPU', click: () => void releaseGpu() },
    { type: 'separator' },
    {
      label: 'Start with Windows', type: 'checkbox', checked: settings.startWithWindows,
      click: (item) => { settings.startWithWindows = item.checked; saveSettings(settingsFile, settings); applyLoginItem() },
    },
    { label: 'Open memory vault', click: () => void shell.openPath(vault.root) },
    { label: 'Open settings file', click: () => void shell.openPath(settingsFile) },
    { type: 'separator' },
    { label: 'Quit HANIEL', click: () => app.quit() },
  ])
  tray.setContextMenu(menu())
}

function registerHotkey() {
  globalShortcut.unregisterAll()
  const ok = globalShortcut.register(settings.showHotkey, toggleWindow)
  if (!ok) {
    tray?.displayBalloon({
      title: 'HANIEL',
      content: `${settings.showHotkey} is taken by another program. Change "showHotkey" in the settings file (tray menu).`,
      iconType: 'warning',
    })
  }
}

function listen(): Promise<boolean> {
  return new Promise((resolveListen) => {
    localServer = createLocalServer({ distDir: join(UI_ROOT, 'dist'), apiTarget: API, ollamaTarget: OLLAMA, vault })
    localServer.once('error', () => resolveListen(false))
    localServer.listen(PORT, '127.0.0.1', () => resolveListen(true))
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())
  app.on('window-all-closed', () => { /* stays in the tray */ })

  app.whenReady().then(async () => {
    settingsFile = join(app.getPath('userData'), 'settings.json')
    settings = loadSettings(settingsFile)
    saveSettings(settingsFile, settings) // writes the defaults the first time, so they can be edited

    if (!(await listen())) {
      dialog.showErrorBox('HANIEL',
        `Port ${PORT} is already in use, probably by HANIEL's browser version (npm run dev / haniel-ui in a terminal).\n\nClose it, then start the app again.`)
      app.quit()
      return
    }

    // microphone for HANIEL's own page only; nothing else (no camera, no screen capture)
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
      const ours = new URL(details.requestingUrl || wc.getURL()).origin === ORIGIN
      const audioOnly = permission === 'media' && 'mediaTypes' in details && (details.mediaTypes ?? []).every((t) => t === 'audio')
      callback(ours && audioOnly)
    })
    session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => permission === 'media' && origin === ORIGIN)

    ipcMain.handle('haniel:hide', (e) => { if (fromOurPage(e)) hideWindow() })

    buildTray()
    applyLoginItem()
    registerHotkey()

    if (STARTUP) {
      // at login: tray only, then the server after a pause so Windows finishes starting first
      setTimeout(() => { void ensureServer(JARVIS_ROOT, API, log).then((s) => { startedServer ||= s }) }, settings.serverDelaySeconds * 1000)
    } else {
      startedServer = await ensureServer(JARVIS_ROOT, API, log)
      showWindow()
    }
  })

  app.on('before-quit', (e) => {
    if (quitting) return
    quitting = true
    globalShortcut.unregisterAll()
    localServer?.close()
    if (startedServer) {
      e.preventDefault()
      void stopServer(JARVIS_ROOT, log).finally(() => app.exit(0))
    }
  })
}
