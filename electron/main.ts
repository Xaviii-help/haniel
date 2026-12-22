// HANIEL desktop app. Ambient Mode is the default: tray, global hotkeys and the floating core.
// The main interface is one hidden window that holds the voice, chat and memory code; it only
// appears when asked for, and the floating core only shows what that one page is doing.
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, screen, session, shell, Tray, type IpcMainInvokeEvent } from 'electron'
import type { Server } from 'node:http'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { AppLauncher, deadNames, launchTarget, readStartApps, startMenuLinks } from './apps.ts'
import { isMediaAction, MediaControl, runScript, spotifySearch } from './media.ts'
import { Ambient, isKind } from './ambient.ts'
import { CoreWindow } from './coreWindow.ts'
import type { Corner } from './overlay.ts'
import { openVault } from '../server/vaultPlugin.ts'
import { sameOrigin } from './permissions.ts'
import { orbPng, trayLook, type TrayLook } from './icon.ts'
import { ensureServer, loginArgs, serverHealthy, serverKeeper, stopServer } from './launcher.ts'
import { createLocalServer } from './localServer.ts'
import { lookAtScreen } from './screenLook.ts'
import { loadSettings, saveSettings, type Settings } from './settings.ts'

const PORT = Number(process.env.HANIEL_PORT) || 5199 // another port only for testing beside the real app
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
let quitting = false
let localServer: Server | null = null
let showOnReady = false
let core: CoreWindow
let ambient: Ambient
let pageReady = false
let pending: string[] = [] // hotkey actions waiting for the page to finish booting
let look: TrayLook = 'idle'
const vault = openVault()

const launcher = new AppLauncher({
  list: readStartApps,
  dead: async () => deadNames(await startMenuLinks(
    [process.env.APPDATA, process.env.ProgramData].filter((d): d is string => !!d).map((d) => join(d, 'Microsoft', 'Windows', 'Start Menu')),
    (file) => shell.readShortcutLink(file).target,
  )),
  start: async (a) => {
    const target = launchTarget(a)
    if (!target) return false
    try {
      if ('url' in target) await shell.openExternal(target.url)
      else {
        await new Promise<void>((done, fail) => {
          const p = spawn('explorer.exe', [target.shell], { detached: true, stdio: 'ignore' })
          p.once('error', fail)
          p.once('spawn', () => { p.unref(); done() })
        })
      }
      return true
    } catch {
      return false
    }
  },
})
const media = new MediaControl({ run: runScript, openSpotify: async () => (await launcher.open('Spotify')).status === 'opened' })

// sounds and speech may start without a click: the app is summoned on purpose
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.setAppUserModelId('HANIEL')

const log = (m: string) => console.log(m)

/** If HANIEL's server has died, start it again: checked every minute and on every key press. */
const keepServer = serverKeeper(() => serverHealthy(API), () => ensureServer(JARVIS_ROOT, API, OLLAMA, log), () => quitting)
let serverWatched = false // not before the quiet start after login
const checkServer = () => { if (serverWatched) void keepServer() }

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
  w.once('ready-to-show', () => { if (showOnReady) showWindow() })
  void w.loadURL(ORIGIN + '/')
  return w
}

/** Creates the window if needed. The voice hotkey creates it hidden: HANIEL listens without appearing. */
function ensureWindow(show: boolean) {
  if (win) return
  showOnReady = show
  pageReady = false
  win = createWindow()
}

/** Sends a hotkey action to the page, or queues it until the page has booted. */
function toPage(channel: string) {
  checkServer()
  ensureWindow(false)
  if (pageReady) win!.webContents.send(channel)
  else pending.push(channel)
}

/** Wakes the (possibly hidden) window before the mic starts: a throttled window records 0 bytes. */
function voiceToggle() {
  toPage('haniel:voice-toggle')
  win?.webContents.setBackgroundThrottling(false)
}

/** Takes a picture of the screen, then listens; pressing again sends the question. */
function lookAndTalk() {
  toPage('haniel:look-and-talk')
  win?.webContents.setBackgroundThrottling(false)
}

function setLook(next: TrayLook, tip: string) {
  tray?.setToolTip(tip)
  if (next === look) return
  look = next
  tray?.setImage(nativeImage.createFromBuffer(orbPng(32, next)))
}

/** Opens the main interface. Only ever called because the user asked for it. */
function showWindow() {
  if (!win) { ensureWindow(true); return } // shows itself once loaded
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  win.webContents.send('haniel:shown')
  ambient.gui(true)
}

function hideWindow() {
  if (!win || !win.isVisible()) return
  win.blur() // hand the keyboard back to the program behind; hiding alone can leave it with us
  win.hide()
  win.webContents.send('haniel:hidden')
  ambient.gui(false)
}

function toggleWindow() {
  // it is always on top, so visible means in front (isFocused() is not reliable right after opening)
  if (win?.isVisible() && !win.isMinimized()) hideWindow()
  else showWindow()
}

async function unloadModel(): Promise<boolean> {
  try {
    const wait = () => AbortSignal.timeout(5000)
    const info = await (await fetch(`${API}/v1/info`, { signal: wait() })).json().catch(() => ({})) as { model?: string }
    const { models = [] } = await (await fetch(`${OLLAMA}/api/ps`, { signal: wait() })).json() as { models?: { name: string }[] }
    // only HANIEL's own: its model, or the lighter version of it
    const ours = models.map((m) => m.name).filter((n) => n === info.model || n.startsWith('haniel-core:'))
    const done = await Promise.all(ours.map((model) => fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model, keep_alive: 0 }), signal: wait() })))
    return done.every((r) => r.ok)
  } catch {
    return false
  }
}

async function releaseGpu() {
  if (await unloadModel()) ambient.say('notice', 'Graphics memory released.')
  else ambient.say('error', 'Could not reach Ollama to release the model.')
}

function applyLoginItem() {
  app.setLoginItemSettings({
    openAtLogin: settings.startWithWindows,
    path: process.execPath,
    args: loginArgs(app.isPackaged, app.getAppPath()),
  })
}

/** Change settings from the menu: saved and applied at once. */
function change(patch: Partial<Settings>) {
  settings = { ...settings, ...patch }
  saveSettings(settingsFile, settings)
  core.reposition()
  ambient.refresh()
  tray?.setContextMenu(trayMenu())
}

const stopSpeaking = () => { if (win) toPage('haniel:stop-speech') }
function repeatLast() {
  toPage('haniel:repeat')
  win?.webContents.setBackgroundThrottling(false)
}

const CORNERS: [Corner, string][] = [['top-left', 'Top left'], ['top-right', 'Top right'], ['bottom-left', 'Bottom left'], ['bottom-right', 'Bottom right']]

function trayMenu(): Menu {
  return Menu.buildFromTemplate([
    { label: `Open Main Interface\t${settings.showHotkey}`, click: () => showWindow() },
    { type: 'separator' },
    { label: `Activate HANIEL\t${settings.voiceHotkey}`, click: voiceToggle },
    { label: `Ask About My Screen\t${settings.screenHotkey}`, click: lookAndTalk },
    { label: `Stop Speaking\t${settings.stopSpeechHotkey}`, click: stopSpeaking },
    { label: `Repeat Last Response\t${settings.repeatHotkey}`, click: repeatLast },
    { label: 'Release GPU', click: () => void releaseGpu() },
    { type: 'separator' },
    {
      label: 'Settings', submenu: [
        {
          label: 'Core position', submenu: CORNERS.map(([corner, label]) => ({
            label, type: 'radio' as const, checked: !settings.orbPosition && settings.orbCorner === corner,
            click: () => change({ orbCorner: corner, orbPosition: null }),
          })),
        },
        { label: 'Keep core visible when idle', type: 'checkbox', checked: settings.idleOrb === 'show', click: (m) => change({ idleOrb: m.checked ? 'show' : 'hide' }) },
        { label: 'Show answers as text', type: 'checkbox', checked: settings.showBubble, click: (m) => change({ showBubble: m.checked }) },
        {
          label: 'Text stays for', submenu: [5, 8, 15, 30].map((s) => ({
            label: `${s} seconds`, type: 'radio' as const, checked: settings.bubbleSeconds === s, click: () => change({ bubbleSeconds: s }),
          })),
        },
        { type: 'separator' },
        { label: 'Start with Windows', type: 'checkbox', checked: settings.startWithWindows, click: (m) => { change({ startWithWindows: m.checked }); applyLoginItem() } },
        { label: 'Open settings file (hotkeys)', click: () => void shell.openPath(settingsFile) },
      ],
    },
    { label: 'Open memory vault', click: () => void shell.openPath(vault.root) },
    { type: 'separator' },
    { label: 'Exit Application', click: () => app.quit() },
  ])
}

function buildTray() {
  tray = new Tray(nativeImage.createFromBuffer(orbPng(32)))
  tray.setToolTip('HANIEL')
  tray.on('click', () => tray?.popUpContextMenu())
  tray.setContextMenu(trayMenu())
}

function registerHotkeys() {
  globalShortcut.unregisterAll()
  const keys: [keyof Settings, string, () => void][] = [
    ['showHotkey', settings.showHotkey, toggleWindow],
    ['voiceHotkey', settings.voiceHotkey, voiceToggle],
    ['cancelHotkey', settings.cancelHotkey, () => { if (win) toPage('haniel:cancel') }],
    ['stopSpeechHotkey', settings.stopSpeechHotkey, stopSpeaking],
    ['repeatHotkey', settings.repeatHotkey, repeatLast],
    ['screenHotkey', settings.screenHotkey, lookAndTalk],
  ]
  // a key another program already owns can't be registered: say which, once
  const taken = keys.filter(([, key, fn]) => !globalShortcut.register(key, fn)).map(([name, key]) => `${key} (${name})`)
  if (taken.length) {
    tray?.displayBalloon({
      title: 'HANIEL',
      content: `Taken by another program: ${taken.join(', ')}. Change them in the settings file (tray menu).`,
      iconType: 'warning',
    })
  }
}

const greeting = () => `I'm here. Press ${settings.voiceHotkey} to talk to me.`

function listen(): Promise<boolean> {
  return new Promise((resolveListen) => {
    localServer = createLocalServer({ distDir: join(UI_ROOT, 'dist'), apiTarget: API, ollamaTarget: OLLAMA, vault, personaFile: join(homedir(), '.openjarvis', 'SOUL.md') })
    localServer.once('error', () => resolveListen(false))
    localServer.listen(PORT, '127.0.0.1', () => resolveListen(true))
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => { ambient?.say('notice', greeting()) })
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
    // the check (not the request) is what lets the page see microphone names in the picker
    session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => permission === 'media' && sameOrigin(origin, ORIGIN))

    core = new CoreWindow({
      origin: ORIGIN,
      place: () => ({ position: settings.orbPosition, corner: settings.orbCorner }),
      onMoved: (center) => change({ orbPosition: center }),
      onClick: voiceToggle,
      onMenu: () => trayMenu().popup(),
    })
    ambient = new Ambient(core, () => settings)
    ambient.start()

    ipcMain.handle('haniel:hide', (e) => { if (fromOurPage(e)) hideWindow() })
    ipcMain.handle('haniel:ready', (e) => {
      if (!fromOurPage(e)) return
      pageReady = true
      if (win?.isVisible()) win.webContents.send('haniel:shown')
      for (const ch of pending.splice(0)) win?.webContents.send(ch)
    })
    ipcMain.handle('haniel:state', (e, state: unknown) => {
      const t = fromOurPage(e) ? trayLook(state) : null
      if (!t) return
      setLook(t.look, t.tip)
      ambient.state(state as string)
      win?.webContents.setBackgroundThrottling(!t.awake)
    })
    // text for the bubble beside the floating core
    ipcMain.handle('haniel:say', (e, kind: unknown, text: unknown) => {
      if (fromOurPage(e) && isKind(kind) && typeof text === 'string' && text.trim()) ambient.say(kind, text.slice(0, 2000))
    })
    ipcMain.on('haniel:level', (e, v: unknown) => {
      if (e.sender === win?.webContents && typeof v === 'number' && Number.isFinite(v)) core.level(v)
    })
    ipcMain.handle('haniel:agents', (e, states: unknown) => {
      if (!fromOurPage(e) || !Array.isArray(states)) return
      ambient.agents(states.filter((s) => ['ASSIGNED', 'WORKING', 'WAITING', 'COMPLETED', 'FAILED'].includes(s)).slice(0, 6))
    })
    ipcMain.handle('haniel:open-app', async (e, name: unknown, choosing: unknown) => {
      if (!fromOurPage(e) || typeof name !== 'string') return { status: 'none' }
      return choosing === true ? launcher.choose(name) : launcher.open(name)
    })
    ipcMain.handle('haniel:media', async (e, action: unknown, spotify: unknown) =>
      fromOurPage(e) && isMediaAction(action) ? media.do(action, spotify === true) : { ok: false, why: 'failed' })
    ipcMain.handle('haniel:search-spotify', async (e, query: unknown) => {
      const url = fromOurPage(e) && typeof query === 'string' ? spotifySearch(query) : null
      return url ? shell.openExternal(url).then(() => true, () => false) : false
    })
    ipcMain.handle('haniel:look', async (e) => {
      if (!fromOurPage(e)) return { ok: false, why: '' }
      const look = await lookAtScreen([win, core.window])
      if (look.ok) ambient.screen(true) // set here, so no picture can be taken without the core showing it
      return look
    })
    ipcMain.handle('haniel:look-done', (e) => { if (fromOurPage(e)) ambient.screen(false) })
    ipcMain.handle('haniel:open', (e) => { if (fromOurPage(e)) showWindow() })

    buildTray()
    applyLoginItem()
    registerHotkeys()

    // Ambient Mode: nothing opens. The services start, and the hidden page gets ready to listen.
    core.prepare()
    if (STARTUP) await new Promise((r) => setTimeout(r, settings.serverDelaySeconds * 1000)) // let Windows finish starting
    else ambient.say('notice', greeting())
    await ensureServer(JARVIS_ROOT, API, OLLAMA, log)
    ensureWindow(false)
    serverWatched = true
    setInterval(checkServer, 60000)
    void launcher.refresh() // so the first "open …" doesn't wait for Windows' app list
  })

  app.on('before-quit', (e) => {
    if (quitting) return
    quitting = true
    globalShortcut.unregisterAll()
    localServer?.close()
    // leaving ends HANIEL completely: its server stops and the model leaves the graphics card
    e.preventDefault()
    void Promise.allSettled([unloadModel(), stopServer(JARVIS_ROOT, log)]).finally(() => app.exit(0))
  })
}
