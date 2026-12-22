import './core.css'
import { ringAt, glyphWordAt } from './geometry'
import { ringInfo, statusRows, WORD_INFO } from './info'
import { notify } from './notify'
import { createRadial } from './radial'
import { SphereScene, type RingId } from './scene'
import type { Skill } from './skills'
import { getVolumes, play, setIntensity, setVolume, startAudio, toggleMute } from './sound'
import type { Volumes } from './volume'
import { STATE_PARAMS, type CoreState } from './states'
import { fetchSystemInfo, runDiagnostics, type SystemInfo } from './systemInfo'
import { sendChat, streamResearch } from '../lib/api'
import { connectEvents } from '../lib/events'
import { ChatSession, type Activity } from './chat'
import { mountTranscript } from './chatView'
import { AGENTS } from '../agents/agents'
import { needsTeam } from '../agents/plan'
import { sourcesOf, Team, type Task } from '../agents/team'
import { AgentsView } from '../agents/view'
import { createDeps } from '../agents/work'
import { mightBeCommand, understand } from './understand'
import { IdleRelease } from './idleRelease'
import { lightModel, modelStatus, releaseModel, warmUp } from './model'
import { appBridge, watchVisibility } from './appBridge'
import { audioContext } from './sound'
import { Constellation } from './constellation'
import { fetchGraph, isKnown, learnFacts, mightHoldFacts, parseRemember, readNote, rememberFact, searchMemory, withMemory, type MemoryHit, type MemoryNode } from './memory'
import type { ChatMessage } from '../lib/conversation'
import { httpSynth, Recorder, Speaker, transcribe, voiceLevel, webAudioPlay } from './voice'
import { duckMusic, isMuted, setAmbient, setSpeaker } from './sound'
import { appCommand, asSpoken, directChat, fetchPersona, mediaRequest, openRequest, closeRequest, type MediaRequest, routeToAgent, wantsScreen } from './quick'

const app = appBridge()
/** the main interface is closed (in the app it starts that way: Ambient Mode) */
let pageHidden = app ? true : document.hidden
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = $<HTMLCanvasElement>('c')
const scene = new SphereScene(canvas)
const openedAt = Date.now()
const windowSeconds = () => (Date.now() - openedAt) / 1000

// ── core state ──────────────────────────────────────────────────────
type Mode = 'idle' | 'thinking' | 'skill' | 'answer'
let coreState: CoreState = 'idle'
let operation = 'Standing by'
let answerTimer: ReturnType<typeof setTimeout> | undefined

function setCore(s: CoreState, op: string) {
  // the core rests only when the agents do
  if (s === 'idle' && booted && team.active) { s = 'processing'; op = 'Agents at work' }
  coreState = s
  operation = op
  scene.setState(s)
  void appBridge()?.setState(s)
  if (booted) idleRelease.touch()
  setIntensity(STATE_PARAMS[s].sound)
  $('id-state').textContent = STATE_PARAMS[s].label
  renderSystem()
}

function setModeButton(mode: Mode) {
  document.querySelectorAll<HTMLButtonElement>('.modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode))
}

function setMode(mode: Mode) {
  clearTimeout(answerTimer)
  setModeButton(mode)
  if (mode !== 'skill') radial.close()
  if (mode === 'idle') setCore('idle', 'Standing by')
  if (mode === 'thinking') setCore('thinking', 'Analysing input')
  if (mode === 'skill') openSkills()
  if (mode === 'answer') respond('Response ready.')
}

/** Settle into responding, show the output marker, then return to idle. */
function respond(message: string | null, kind: 'Answer' | 'Notice' | 'Warning' = 'Answer') {
  clearTimeout(answerTimer)
  setModeButton('answer')
  setCore('responding', 'Delivering output')
  scene.pulse(0.9)
  play('answer')
  if (message) notify(kind, message, 5200)
  answerTimer = setTimeout(() => { setModeButton('idle'); setCore('idle', 'Standing by') }, 4500)
}

// ── system information (real values only) ───────────────────────────
let sys: SystemInfo = {
  model: null, agent: null, avgResponseSeconds: null, sessionSeconds: null, tokens: null,
  gpuAvgPct: null, powerW: null, tokPerSec: null, memory: 'unknown', memoryNote: null,
}

function renderSystem() {
  const rows = statusRows({ ...sys, model: fullModel }, STATE_PARAMS[coreState].label, operation, windowSeconds())
  const dl = $('sys-rows')
  dl.replaceChildren(
    ...rows.flatMap(([k, v]) => {
      const dt = document.createElement('dt')
      dt.textContent = k
      const dd = document.createElement('dd')
      dd.textContent = v
      return [dt, dd]
    }),
  )
  const mini = $('sys-mini')
  const get = (k: string) => rows.find((r) => r[0] === k)![1]
  mini.replaceChildren()
  if (dl.hidden) {
    for (const k of ['GPU LOAD (AVG)', 'SPEED', 'POWER (AVG)']) {
      const line = document.createElement('div')
      line.append(`${k} `)
      const b = document.createElement('b')
      b.textContent = get(k)
      line.append(b)
      mini.append(line)
    }
  }
  $('id-model').textContent = fullModel ?? '—'
}

/** the model with its vision part, for screen questions; `sys.model` is the lighter version of the same model */
let fullModel: string | null = null
let light: { of: string; name: string } | null = null
const modelNames = () => [sys.model, fullModel].filter((m): m is string => !!m)

let serverMisses = 0
async function refreshSystem() {
  const next = await fetchSystemInfo()
  if (next.model && light?.of !== next.model) {
    const name = await lightModel(next.model)
    light = name ? { of: next.model, name } : null
  }
  fullModel = next.model
  sys = next.model && light ? { ...next, model: light.name } : next
  renderSystem()
  // two missed checks in a row while waiting for a reply: the server is gone
  serverMisses = sys.model ? 0 : serverMisses + 1
  if (serverMisses >= 2) chat.serverLost()
  updateChatControls()
}

$('sys-toggle').addEventListener('click', () => {
  const dl = $('sys-rows')
  dl.hidden = !dl.hidden
  $('sys-toggle').setAttribute('aria-expanded', String(!dl.hidden))
  play('click', 0.5)
  renderSystem()
})

// ── skills ──────────────────────────────────────────────────────────
const radial = createRadial($('radial'), activateSkill, () => play('click', 0.25))

function openSkills() {
  setModeButton('skill')
  const { cx, cy, R } = scene.center
  radial.open(cx, cy, R)
  scene.flare()
  play('click', 0.6)
  notify('Notice', 'Skill interface deployed.', 2400)
}

async function activateSkill(s: Skill) {
  play('skill')
  scene.flare()
  setCore('processing', `${s.name} (${s.jp})`)
  const minTime = new Promise((r) => setTimeout(r, 2200))
  const result = skillResult(s)
  const [, message] = await Promise.all([minTime, result])
  radial.close()
  respond(message, s.status === 'sealed' ? 'Notice' : 'Answer')
}

async function skillResult(s: Skill): Promise<string> {
  switch (s.id) {
    case 'analysis':
    case 'reasoning':
      await refreshSystem()
      return sys.model
        ? `${s.name} runs on the core model ${sys.model} (agent ${sys.agent ?? 'unknown'}).`
        : `${s.name} needs the core model, but the server is not responding.`
    case 'retrieval':
      setDeepResearch(!deepResearch)
      return deepResearch
        ? 'Deep Research switched on. Your next questions get several rounds of searching and a report.'
        : 'Deep Research switched off. HANIEL answers directly again.'
    case 'web':
      return 'Web Search is equipped. HANIEL uses it automatically when a question needs current information.'
    case 'memory':
      await refreshSystem()
      return sys.memory === 'online'
        ? 'Memory is online.'
        : `Memory is ${sys.memory}.${sys.memoryNote ? ` ${sys.memoryNote}.` : ''}`
    case 'calculation':
      return 'The Analytical agent calculates exactly. Try: “Use your analytical agent to work out 18% of 2,450”.'
    case 'diagnostics': {
      const lines = await runDiagnostics()
      await refreshSystem()
      return lines.join(' · ')
    }
  }
}

// ── pointer: hover glyphs and rings, click rings and the core ──────
const tooltip = $('tooltip')
const holo = $('holo')
let hoverRing: RingId | null = null
let hoverWord = -1
let coreClicks: number[] = []

function hitTest(x: number, y: number) {
  const { cx, cy, R } = scene.center
  const onCore = Math.hypot(x - cx, y - cy) < R * 0.45
  const word = glyphWordAt(x, y, scene.glyphPositions(), scene.glyphReach())
  const ring = word >= 0 ? null : (ringAt(x, y, cx, cy, scene.ringSpecs()) as RingId | null)
  return { onCore, word, ring }
}

canvas.addEventListener('pointermove', (e) => {
  scene.setPointer(e.clientX, e.clientY)
  const { onCore, word, ring } = hitTest(e.clientX, e.clientY)
  if (word !== hoverWord || ring !== hoverRing) {
    if ((word >= 0 && word !== hoverWord) || (ring && ring !== hoverRing)) play('click', 0.15)
    hoverWord = word
    hoverRing = ring
    scene.setHover(ring, word)
  }
  canvas.classList.toggle('hot', onCore || word >= 0 || !!ring)
  if (word >= 0) {
    const info = WORD_INFO[word]
    tooltip.replaceChildren()
    const t = document.createElement('div')
    t.className = 't'
    t.textContent = info.title
    tooltip.append(t, info.text)
    tooltip.hidden = false
    tooltip.style.left = `${Math.min(e.clientX + 16, innerWidth - 300)}px`
    tooltip.style.top = `${e.clientY + 16}px`
  } else {
    tooltip.hidden = true
  }
})
canvas.addEventListener('pointerleave', () => {
  scene.clearPointer()
  scene.setHover(null, -1)
  hoverRing = null
  hoverWord = -1
  tooltip.hidden = true
})

canvas.addEventListener('click', (e) => {
  const { onCore, ring } = hitTest(e.clientX, e.clientY)
  if (onCore) return touchCore()
  if (ring) return showRing(ring, e.clientX, e.clientY)
  holo.hidden = true
})

function touchCore() {
  scene.pulse(0.7)
  play('click', 0.7)
  const now = Date.now()
  coreClicks = [...coreClicks.filter((t) => now - t < 2500), now]
  if (coreClicks.length >= 7) {
    coreClicks = []
    scene.pulse(1.4)
    scene.flare()
    play('connect')
    notify('Answer', 'Ultimate skill 栄光之王 (Lord of Glory) resonates with you, Master.', 5000)
  } else if (coreClicks.length === 1) {
    notify('Notice', 'Core resonance detected.', 1800)
  }
}

async function showRing(id: RingId, x: number, y: number) {
  play('click', 0.6)
  scene.pulse(0.35)
  renderRing(id, x, y)
  await refreshSystem()
  if (!holo.hidden && holo.dataset.ring === id) renderRing(id, x, y)
}

function renderRing(id: RingId, x: number, y: number) {
  holo.dataset.ring = id
  holo.classList.remove('note')
  const info = ringInfo(id, sys, windowSeconds())
  holo.replaceChildren()
  const t = document.createElement('div')
  t.className = 't'
  t.textContent = `${info.jp} · ${info.title}`
  const ul = document.createElement('ul')
  for (const line of info.lines) {
    const li = document.createElement('li')
    li.textContent = line
    ul.append(li)
  }
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'close'
  close.setAttribute('aria-label', 'Close')
  close.textContent = '×'
  close.onclick = () => { holo.hidden = true }
  holo.append(close, t, ul)
  holo.hidden = false
  holo.style.left = `${Math.min(x + 14, innerWidth - 300)}px`
  holo.style.top = `${Math.min(y + 14, innerHeight - 140)}px`
}

// ── controls: modes, keys, full screen, mute, easter eggs ─────────
document.querySelectorAll<HTMLButtonElement>('.modes button').forEach((b) =>
  b.addEventListener('click', () => { play('click', 0.6); setMode(b.dataset.mode as Mode) }),
)

function toggleFullscreen() {
  document.body.classList.add('fs-shift')
  setTimeout(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    else document.documentElement.requestFullscreen().catch(() => {})
  }, 120)
}
document.addEventListener('fullscreenchange', () => setTimeout(() => document.body.classList.remove('fs-shift'), 80))
$('fs').addEventListener('click', () => { play('click', 0.6); toggleFullscreen() })

const muteBtn = $('mute')
muteBtn.addEventListener('click', () => {
  const muted = toggleMute()
  muteBtn.textContent = muted ? 'Sound: off (M)' : 'Sound: on (M)'
  muteBtn.setAttribute('aria-pressed', String(muted))
})

// volume panel: three sliders, remembered between visits
const volPanel = $('vol-panel')
const volToggle = $('vol-toggle')
volPanel.querySelectorAll<HTMLInputElement>('input[data-vol]').forEach((input) => {
  const kind = input.dataset.vol as keyof Volumes
  const out = input.nextElementSibling as HTMLOutputElement
  const show = () => { out.textContent = `${input.value}%` }
  input.value = String(Math.round(getVolumes()[kind] * 100))
  show()
  input.addEventListener('input', () => { setVolume(kind, Number(input.value) / 100); show() })
  input.addEventListener('change', () => play('click', 0.5))
})
function toggleVolume() {
  volPanel.hidden = !volPanel.hidden
  volToggle.setAttribute('aria-expanded', String(!volPanel.hidden))
  if (!volPanel.hidden) { void listMics(); void listSpeakers() }
}

// microphones: names are only visible once the page has been allowed to use the mic
const micSelect = $<HTMLSelectElement>('mic-select')
// the language to listen for: guessing it from a short Filipino sentence goes wrong most of the time
const langSelect = $<HTMLSelectElement>('lang-select')
langSelect.value = localStorage.getItem('haniel-speech-language') ?? 'tl'
langSelect.addEventListener('change', () => localStorage.setItem('haniel-speech-language', langSelect.value))
async function listMics() {
  let mics: MediaDeviceInfo[] = []
  try { mics = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications') } catch { /* none listed */ }
  micSelect.replaceChildren(new Option('Microphone: system default', ''))
  mics.forEach((m, i) => micSelect.add(new Option(m.label || `Microphone ${i + 1}`, m.deviceId)))
  micSelect.value = mics.some((m) => m.deviceId === voicePrefs.mic) ? voicePrefs.mic : ''
}
// where HANIEL is heard: headphones, speakers, or whatever Windows uses
const speakerSelect = $<HTMLSelectElement>('speaker-select')
async function listSpeakers() {
  let outs: MediaDeviceInfo[] = []
  try { outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications') } catch { /* none listed */ }
  speakerSelect.replaceChildren(new Option('Speaker: system default', ''))
  outs.forEach((m, i) => speakerSelect.add(new Option(m.label || `Speaker ${i + 1}`, m.deviceId)))
  speakerSelect.value = outs.some((m) => m.deviceId === voicePrefs.speaker) ? voicePrefs.speaker : ''
}
async function applySpeaker() {
  if (await setSpeaker(voicePrefs.speaker)) return
  await setSpeaker('') // unplugged: use the Windows default rather than going silent
  notify('Warning', 'The chosen speaker is not available. Using the Windows default.', 4200)
}
speakerSelect.addEventListener('change', () => { voicePrefs.speaker = speakerSelect.value; saveVoicePrefs(); void applySpeaker() })
micSelect.addEventListener('change', () => { voicePrefs.mic = micSelect.value; saveVoicePrefs() })
volToggle.addEventListener('click', () => { play('click', 0.5); toggleVolume() })

let typed = ''
addEventListener('keydown', (e) => {
  if (!booted || e.ctrlKey || e.metaKey || e.altKey) return
  // typing in the chat or a slider never triggers shortcuts
  const t = e.target as HTMLElement | null
  if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) {
    if (e.key === 'Escape') t.blur()
    return
  }
  if (e.key === '/') { e.preventDefault(); chatText.focus(); return }
  if (e.key === 't' || e.key === 'T') { e.preventDefault(); toggleListening(); return }
  const keyModes: Record<string, Mode> = { '1': 'idle', '2': 'thinking', '3': 'skill', '4': 'answer' }
  if (keyModes[e.key]) { play('click', 0.6); setMode(keyModes[e.key]); return }
  if (e.key === 'Escape') {
    // in the desktop app, Esc with nothing open tucks HANIEL away into the tray
    const anythingOpen = coreState === 'speaking' || recorder.recording || radial.isOpen || !holo.hidden || constellation.isShown || agentsView.isOpen || !volPanel.hidden
    if (!anythingOpen && app) { void app.hide(); return }
    speaker.stop()
    if (agentsView.isOpen) { agentsView.toggle(false); agentsBtn.setAttribute('aria-pressed', 'false') }
    if (recorder.recording) { recorder.cancel(); endListening() }
    if (radial.isOpen) { radial.close(); setMode('idle') }
    holo.hidden = true
    if (constellation.isShown) toggleMemory()
    volPanel.hidden = true
    volToggle.setAttribute('aria-expanded', 'false')
    return
  }
  if (e.key === 'n' || e.key === 'N') return toggleMemory()
  if (e.key === 'a' || e.key === 'A') return toggleAgents()
  if (e.key === 'f' || e.key === 'F') return toggleFullscreen()
  if (e.key === 'm' || e.key === 'M') return muteBtn.click()
  if ((e.key === 'v' || e.key === 'V') && !(e.target instanceof HTMLInputElement)) return toggleVolume()
  if (e.key.length === 1) {
    typed = (typed + e.key.toLowerCase()).slice(-12)
    if (typed.endsWith('ciel')) {
      typed = ''
      scene.pulse(1.2)
      play('connect')
      notify('Answer', 'Affirmative. Though this one is named HANIEL.', 5000)
    } else if (typed.endsWith('rimuru')) {
      typed = ''
      scene.flare()
      notify('Notice', 'Master Rimuru is not present. HANIEL serves its own Master.', 5000)
    }
  }
})

// ── awaken & boot sequence ──────────────────────────────────────────
let booted = false
const gate = $('awaken')
const bootList = $('boot')

function bootLine(text: string, ok = false) {
  const li = document.createElement('li')
  li.textContent = text
  if (ok) li.className = 'ok'
  bootList.append(li)
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

scene.setBootLevel(0.25)
renderSystem()

gate.addEventListener('click', async () => {
  if (gate.classList.contains('booting')) return
  gate.classList.add('booting')
  document.documentElement.requestFullscreen?.().catch(() => {})
  await startAudio()
  if (pageHidden) setAmbient(true)
  else play('connect')
  void applySpeaker()

  bootLine('《Notice》 Initialising core…')
  for (let i = 1; i <= 20; i++) {
    scene.setBootLevel(0.25 + (0.75 * i) / 20)
    await wait(40)
  }
  const diag = await runDiagnostics()
  bootLine(diag[0], diag[0].startsWith('Server: online'))
  await refreshSystem()
  await wait(250)
  bootLine(`Core model: ${sys.model ?? 'unavailable'}`, !!sys.model)
  if (!pageHidden) warmModel() // start loading it into graphics memory now, while you get ready to ask
  await wait(250)
  bootLine(`Memory: ${sys.memory}`)
  await wait(300)
  bootLine(sys.model ? 'All systems ready.' : 'Running without the server: live data unavailable.', !!sys.model)
  await wait(700)

  scene.setBootLevel(1)
  scene.pulse(1)
  gate.classList.add('gone')
  booted = true
  void appBridge()?.ready()
  notify('Notice', sys.model ? 'Connection to HANIEL established.' : 'HANIEL server unreachable. Display only.', 3600)
  // while hidden, only check the server when a reply is on its way
  setInterval(() => { if (!pageHidden || chat.busy || team.active || !sys.model) void refreshSystem() }, 5000)
  setInterval(() => { if (!pageHidden) void refreshModel() }, 5000)
  refreshMemory()
  connectEvents((ev) => {
    if (ev.type === 'tool_call_start' && ev.data.tool === 'web_search') searchSeen = true
    chat.toolEvent(ev)
  })
  updateChatControls()
  if (!pageHidden) chatText.focus({ preventScroll: true })
})

// ── chat ────────────────────────────────────────────────────────────
const chatEl = $('chat')
const chatText = $<HTMLTextAreaElement>('chat-text')
const chatSend = $<HTMLButtonElement>('chat-send')
const chatDeep = $<HTMLButtonElement>('chat-deep')
const chatClear = $<HTMLButtonElement>('chat-clear')
const chatCollapse = $<HTMLButtonElement>('chat-collapse')
const renderTranscript = mountTranscript($('chat-log'))
let deepResearch = false
let elapsedTimer: ReturnType<typeof setInterval> | undefined

const TOOL_NAMES: Record<string, string> = { web_search: 'Web Search', research: 'Deep Research' }
const toolName = (t: string) => TOOL_NAMES[t] ?? t

function onActivity(a: Activity) {
  switch (a.type) {
    case 'start':
      clearTimeout(answerTimer)
      setModeButton('thinking')
      setCore('thinking', deepResearch ? 'Deep Research' : 'Analysing input')
      if (modelState === 'released') setModelState('loading') // the question loads it again
      elapsedTimer = setInterval(() => renderTranscript(chat.log, elapsed()), 1000)
      break
    case 'tool':
      if (a.phase === 'start') {
        setCore('processing', `Skill: ${toolName(a.tool)}`)
        scene.flare()
        play('skill')
        if (chatEl.classList.contains('collapsed')) notify('Notice', `Skill [${toolName(a.tool)}] activated.`, 2600)
      } else {
        setCore('thinking', 'Analysing results')
      }
      break
    case 'answer':
      clearInterval(elapsedTimer)
      refreshModel()
      learnInBackground(a.text)
      if (pageHidden) void app?.say('answer', a.text)
      respond(chatEl.classList.contains('collapsed') ? a.text.slice(0, 160) + (a.text.length > 160 ? '…' : '') : null)
      if (voicePrefs.on || replyByVoice) speakAloud(a.text)
      replyByVoice = false
      dropLook()
      break
    case 'error':
      clearInterval(elapsedTimer)
      respond(a.text, 'Warning')
      tellHidden(a.text, 'error')
      replyByVoice = false
      dropLook()
      break
  }
  updateChatControls()
}

const elapsed = () => (chat.busy ? Math.floor((Date.now() - chat.startedAt) / 1000) : 0)

const chat = new ChatSession({ sendChat: sendChatWithMemory, streamResearch, storage: localStorage }, onActivity, (log) => {
  renderTranscript(log, elapsed())
  updateChatControls()
})
renderTranscript(chat.log, 0)

function updateChatControls() {
  const ready = !!sys.model
  // looked up here: this runs before the voice section below has set up its constants
  ;(document.getElementById('chat-mic') as HTMLButtonElement).disabled = !ready || chat.busy
  chatSend.disabled = !ready || chat.busy || !chatText.value.trim()
  chatClear.disabled = chat.busy || chat.log.length === 0
  chatText.placeholder = !ready
    ? 'Waiting for HANIEL’s server…'
    : chat.busy
      ? 'HANIEL is analysing…'
      : screenShot ? 'Ask about your screen, Master…'
      : deepResearch ? 'Ask a research question, Master…' : 'Speak, Master…'
}

function setDeepResearch(on: boolean) {
  deepResearch = on
  chatDeep.setAttribute('aria-pressed', String(on))
  updateChatControls()
}

function autosize() {
  chatText.style.height = 'auto'
  chatText.style.height = `${chatText.scrollHeight}px`
}

// ── the screen: one picture, only when asked, used for one question, never saved ──
const chatScreen = $<HTMLButtonElement>('chat-screen')
let screenShot: string | null = null
let looking = false
chatScreen.hidden = !app

function renderLook() {
  chatScreen.setAttribute('aria-pressed', String(!!screenShot))
  updateChatControls()
}
async function takeLook(): Promise<boolean> {
  if (!app || looking) return false
  looking = true
  try {
    const look = await app.look()
    if (!look.ok) {
      notify('Warning', look.why, 5000)
      tellHidden(look.why, 'error')
      return false
    }
    screenShot = look.image
    notify('Notice', 'Picture of your screen taken. It stays on this PC and is used for this question only.', 3600)
    return true
  } finally {
    looking = false
    renderLook()
  }
}
function dropLook() {
  if (!screenShot) return
  screenShot = null
  void app?.lookDone()
  renderLook()
}
chatScreen.addEventListener('click', () => {
  play('click', 0.5)
  if (screenShot) dropLook()
  else void takeLook().then(() => chatText.focus({ preventScroll: true }))
})
async function lookAndTalk() {
  if (recorder.recording) return toggleListening(true)
  if (chat.busy || looking) { tellHidden('Still working on your last question.'); return }
  if (!(await takeLook())) return
  await toggleListening(true)
  if (!recorder.recording) dropLook() // the microphone did not start
}

// ── the agents: bigger jobs, done in the background while you carry on ──
let searchSeen = false
const team = new Team(
  createDeps({ model: () => sys.model, storage: localStorage, searchWatch: { begin: () => { searchSeen = false }, happened: () => searchSeen } }),
  { onChange: teamChanged, onDone: (t) => announce(t, t.result!), onFailed: (t) => announce(t, `I couldn't finish that task: ${t.error}.`) },
)
const agentsView = new AgentsView({
  host: $('agents'), panel: $('agent-panel'), tasks: $('agent-tasks'), team,
  center: () => scene.center, click: () => play('click', 0.5),
})
const agentsBtn = $<HTMLButtonElement>('agents-toggle')
function toggleAgents() {
  play('click', 0.5)
  agentsView.toggle()
  agentsBtn.setAttribute('aria-pressed', String(agentsView.isOpen))
}
agentsBtn.addEventListener('click', toggleAgents)
setInterval(() => { if (!pageHidden && team.active) agentsView.render() }, 1000) // elapsed seconds

let announcedPlan = ''
function teamChanged() {
  agentsView.render()
  void app?.agents(AGENTS.map((a) => team.agentState(a.id)).filter((x) => x !== 'IDLE'))
  const t = team.running
  if (team.active && coreState === 'idle') setCore('idle', '')
  if (!team.active && coreState === 'processing' && !chat.busy) setCore('idle', 'Standing by')
  if (t && t.state === 'working' && announcedPlan !== t.id) {
    announcedPlan = t.id
    const names = [...new Set(t.steps.map((x) => AGENTS.find((a) => a.id === x.agent)!.name))]
    const text = `On it: ${names.join(', ')} agent${names.length > 1 ? 's' : ''}. You can keep talking to me.`
    chat.add('notice', text)
    notify('Notice', text, 3600)
    tellHidden(text)
  }
  idleRelease.touch()
}

function startTask(request: string, byVoice: boolean) {
  chat.add('user', request)
  play('skill')
  scene.flare()
  team.start(request, byVoice)
  if (byVoice) speakAloud('On it. I will tell you when it is ready.')
}

/** Deliver a finished task, without talking over you or over another answer. */
function announce(t: Task, text: string) {
  if (recorder.recording || chat.busy || coreState === 'speaking' || (coreState === 'thinking' && !team.active)) { setTimeout(() => announce(t, text), 700); return }
  const sources = t.state === 'completed' ? sourcesOf(t.steps) : []
  const full = sources.length ? `${text}\n\n**Sources**\n${sources.map((u) => `- <${u}>`).join('\n')}` : text
  chat.add('answer', full, t.state === 'completed' ? 'Team Report' : undefined)
  if (pageHidden) void app?.say(t.state === 'completed' ? 'answer' : 'error', text)
  respond(chatEl.classList.contains('collapsed') ? 'Your task is ready.' : null)
  if (t.byVoice || voicePrefs.on) speakAloud(text)
}

/** "Open Discord": handled by the app itself, without the model. False when the message is something else. */
let choosingApp = false
let choosingClose = false
const listed = (names: string[], word: string) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${word} ${names.at(-1)}`

/** "Close Discord": asks it to close and says what really happened. False: not such a request. */
async function closeApps(asked: string, byVoice: boolean, request = closeRequest(asked)): Promise<boolean> {
  if (!app) return false
  let r: Awaited<ReturnType<typeof app.closeApp>> = { status: 'none' }
  if (choosingClose) r = await app.closeApp(asked, true)
  choosingClose = false
  if (r.status === 'none') {
    if (!request) return false
    r = await app.closeApp(request.query, false)
    if (r.status === 'none' && !request.sure) return false
  }
  let text = `I don't see ${request?.query} open in a window.`
  if (r.status === 'choose') { text = `Which one should I close: ${listed(r.names, 'or')}?`; choosingClose = true; choosingApp = false }
  if (r.status === 'done') text = [
    r.closed.length && `Closed ${listed(r.closed, 'and')}.`,
    r.background.length && `I closed the window of ${listed(r.background, 'and')}, but it's still running in the background.`,
    r.waiting.length && `I asked ${listed(r.waiting, 'and')} to close, but it's still open. It may be waiting for your answer, like whether to save.`,
  ].filter(Boolean).join(' ')
  answerDirectly(asked, text, byVoice)
  return true
}

async function openApps(asked: string, byVoice: boolean, request = openRequest(asked)): Promise<boolean> {
  if (!app) return false
  let result: Awaited<ReturnType<typeof app.openApp>> = { status: 'none' }
  if (choosingApp) result = await app.openApp(asked, true)
  choosingApp = false
  if (result.status === 'none') {
    if (!request) return false
    result = await app.openApp(request.query, false)
    if (result.status === 'none' && !request.sure) return false
  }
  let text = ''
  if (result.status === 'opened') text = `Opening ${listed(result.names, 'and')}.`
  if (result.status === 'failed') text = `Windows could not open ${listed(result.names, 'and')}.`
  if (result.status === 'choose') { text = `Which one: ${listed(result.names, 'or')}?`; choosingApp = true; choosingClose = false }
  if (result.status === 'none') text = / and /i.test(request!.query)
    ? 'I can open apps, but only in a request of their own. Ask me for one thing at a time.'
    : `I can't find an app called ${request!.query} in your Start menu.`
  answerDirectly(asked, text, byVoice)
  return true
}

/** An answer from the app itself, without the model. */
function answerDirectly(asked: string, text: string, byVoice: boolean) {
  // the model started loading when the talk key was pressed, but this doesn't need it
  if (warming) { warming.abort(); warming = null; void releaseAll().then((ok) => { if (ok) setModelState('released') }); idleRelease.touch() }
  chat.add('user', asked)
  chat.add('answer', text)
  if (pageHidden) void app?.say('answer', text)
  respond(chatEl.classList.contains('collapsed') ? text : null)
  if (byVoice || voicePrefs.on) speakAloud(text)
}

/** "Pause", "next song", "play … on Spotify". */
async function controlMusic(asked: string, m: MediaRequest, byVoice: boolean) {
  if (!app) return
  if (m.action === 'search') {
    setCore('processing', `Finding ${m.query}`)
    const r = await app.playSong(m.query)
    return answerDirectly(asked, r.ok ? `Playing ${r.title || m.query}${r.artist ? ` by ${r.artist}` : ''}.`
      : r.why === 'notfound' ? `I searched Spotify for ${m.query}, but could not find a song to start.`
      : r.why === 'refused' ? `I found ${m.query} and pressed play, but Spotify did not start it.` : 'I could not reach Spotify.', byVoice)
  }
  const r = await app.media(m.action, m.spotify)
  let text: string
  if (r.ok) {
    const song = r.title ? `${r.title}${r.artist ? ` by ${r.artist}` : ''}` : ''
    if (m.action === 'pause') text = `Paused${r.app ? ` ${r.app}` : ''}.`
    else if (m.action === 'play') text = `Playing ${song || r.app || 'now'}.`
    else if (r.changed && song) text = `Now playing ${song}.`
    else text = m.action === 'next' ? 'I asked for the next one, but the song did not change.' : 'Back to the start of this one. Ask again for the song before it.'
  } else {
    text = { none: 'Nothing is open that I can control. Say “play music” and I will open Spotify.', refused: `The player did not ${m.action === 'pause' ? 'pause' : m.action === 'play' ? 'start playing' : 'skip'}.`, failed: 'I could not reach the music controls.', notfound: 'I could not find that.' }[r.why]
  }
  answerDirectly(asked, text, byVoice)
}

/** Works out what a messy request wants, and does it. False: it was not a command after all. */
let deciding: AbortController | null = null
async function followWish(asked: string, byVoice: boolean): Promise<boolean> {
  const ctrl = new AbortController()
  deciding = ctrl
  setCore('thinking', 'Understanding')
  const earlier = chat.log.filter((e) => e.kind === 'user').slice(-3).map((e) => e.text)
  const wanted = await understand(sys.model!, asked, earlier, ctrl.signal).catch(() => null)
  deciding = null
  if (ctrl.signal.aborted) return true // cancelled: nothing more to do
  if (wanted?.kind === 'music') { await controlMusic(asked, wanted.request, byVoice); return true }
  if (wanted?.kind === 'close' && await closeApps(asked, byVoice, { query: wanted.name, sure: true })) return true
  if (wanted?.kind === 'open' && await openApps(asked, byVoice, { query: wanted.name, sure: true })) return true
  setCore('idle', 'Standing by')
  return false
}

async function submit(byVoice = false) {
  if (looking || deciding) return
  speaker.stop()
  const asked = chatText.value.trim()
  const music = app && asked && !screenShot && !chat.busy ? mediaRequest(asked) : null
  if (asked && !screenShot && !chat.busy && (choosingApp || choosingClose || music || closeRequest(asked) || openRequest(asked))) {
    chatText.value = '' // taken now, so a second Enter can't do it twice
    // "play Valheim" is a game before it is a song
    const done = music?.sure ? (await controlMusic(asked, music, byVoice), true)
      : await closeApps(asked, byVoice) || await openApps(asked, byVoice) || (music ? (await controlMusic(asked, music, byVoice), true) : false)
    if (done) { autosize(); updateChatControls(); return }
    chatText.value = asked
  }
  if (app && asked && sys.model && !screenShot && !deepResearch && !chat.busy && mightBeCommand(asked) && !needsTeam(asked) && !wantsScreen(asked)) {
    chatText.value = ''
    if (await followWish(asked, byVoice)) { autosize(); updateChatControls(); return }
    chatText.value = asked
  }
  if (!screenShot && !deepResearch && sys.model && !chat.busy && needsTeam(asked) && !wantsScreen(asked)) {
    if (byVoice) { setModeButton('idle'); setCore('idle', 'Standing by') }
    chatText.value = ''
    autosize()
    updateChatControls()
    startTask(asked, byVoice)
    return
  }
  if (app && !screenShot && sys.model && !chat.busy && wantsScreen(chatText.value) && !(await takeLook())) {
    if (byVoice) { setModeButton('idle'); setCore('idle', 'Standing by') }
    return
  }
  replyByVoice = byVoice // set first: the request is built while it is being sent
  if (!chat.send(chatText.value, sys.model, deepResearch && !screenShot)) { replyByVoice = false; dropLook(); return }
  play('click', 0.6)
  chatText.value = ''
  autosize()
  if (chatEl.classList.contains('collapsed')) toggleCollapse()
}

$('chat-form').addEventListener('submit', (e) => { e.preventDefault(); submit() })
chatText.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit() }
})
chatText.addEventListener('input', () => { idleRelease.touch(); autosize(); updateChatControls() })
chatDeep.addEventListener('click', () => {
  play('click', 0.5)
  setDeepResearch(!deepResearch)
  notify('Notice', deepResearch ? 'Deep Research switched on.' : 'Deep Research switched off.', 2200)
})
chatClear.addEventListener('click', () => { play('click', 0.4); chat.clear() })

function toggleCollapse() {
  const collapsed = chatEl.classList.toggle('collapsed')
  chatCollapse.textContent = collapsed ? 'Show ▴' : 'Hide ▾'
  chatCollapse.setAttribute('aria-expanded', String(!collapsed))
}
chatCollapse.addEventListener('click', () => { play('click', 0.4); toggleCollapse() })
updateChatControls()

// ── voice: talk to HANIEL (Whisper) and hear it answer (Kokoro), both on this PC ──
const VOICE_KEY = 'haniel-voice-v1'
const VOICES = ['bf_emma', 'bf_isabella', 'af_heart', 'af_bella', 'bm_george']
const voicePrefs: { on: boolean; voice: string; mic: string; speaker: string } = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(VOICE_KEY) ?? '{}')
    return { on: v.on === true, voice: VOICES.includes(v.voice) ? v.voice : 'bf_emma', mic: typeof v.mic === 'string' ? v.mic : '', speaker: typeof v.speaker === 'string' ? v.speaker : '' }
  } catch {
    return { on: false, voice: 'bf_emma', mic: '', speaker: '' }
  }
})()
const saveVoicePrefs = () => { try { localStorage.setItem(VOICE_KEY, JSON.stringify(voicePrefs)) } catch { /* not remembered */ } }
let replyByVoice = false

const chatVoice = $<HTMLButtonElement>('chat-voice')
const chatMic = $<HTMLButtonElement>('chat-mic')
const voiceSelect = $<HTMLSelectElement>('voice-select')

const speaker = new Speaker({ synth: httpSynth, play: webAudioPlay }, {
  onStart: () => {
    clearTimeout(answerTimer)
    setModeButton('answer')
    setCore('speaking', 'Speaking')
    duckMusic(true)
  },
  onEnd: () => {
    duckMusic(false)
    if (coreState === 'speaking') { setModeButton('idle'); setCore('idle', 'Standing by') }
  },
  onError: (m) => { notify('Warning', `Voice unavailable: ${m}`, 4000); tellHidden(`Voice unavailable: ${m}`, 'error') },
})
const recorder = new Recorder()

/** Speak, but say so when nothing would be heard: a silent voice looks exactly like a broken one. */
function speakAloud(text: string) {
  const v = getVolumes()
  if (pageHidden && (isMuted() || v.voice === 0 || v.master === 0)) tellHidden('My sound is muted. Open the main interface to turn it up.')
  if (isMuted()) notify('Warning', 'Sound is muted, so HANIEL’s voice is silent. Press M to unmute.', 4200)
  else if (v.voice === 0 || v.master === 0) notify('Warning', 'Voice volume is at 0. Raise it in ♪ Volume (V).', 4200)
  speaker.speak(text, voicePrefs.voice)
}

function renderVoiceToggle() {
  chatVoice.setAttribute('aria-pressed', String(voicePrefs.on))
  chatVoice.textContent = voicePrefs.on ? '🔊 Voice' : '🔈 Voice'
}
renderVoiceToggle()
voiceSelect.value = voicePrefs.voice

chatVoice.addEventListener('click', () => {
  play('click', 0.5)
  voicePrefs.on = !voicePrefs.on
  if (!voicePrefs.on) speaker.stop()
  saveVoicePrefs()
  renderVoiceToggle()
  notify('Notice', voicePrefs.on ? 'Voice output enabled. HANIEL will speak its answers.' : 'Voice output disabled.', 2400)
})
voiceSelect.addEventListener('change', () => {
  voicePrefs.voice = voiceSelect.value
  saveVoicePrefs()
})
$('voice-test').addEventListener('click', () => {
  speakAloud('Notice. Analysis complete, Master. This is the voice I will use.')
})

function endListening() {
  chatMic.setAttribute('aria-pressed', 'false')
  if (coreState === 'listening') { setModeButton('idle'); setCore('idle', 'Standing by') }
}

async function finishListening() {
  try { await finishRecording() } finally { if (!chat.busy) dropLook() }
}
async function finishRecording() {
  const blob = await recorder.stop()
  endListening()
  console.info('[haniel] recording finished:', blob?.size ?? 0, 'bytes')
  if (!blob || blob.size < 1000) {
    notify('Notice', 'That recording was empty. Try again, Master.', 2600)
    tellHidden('That recording was empty. Try again.')
    return
  }
  setModeButton('thinking')
  setCore('thinking', 'Transcribing speech')
  let text = ''
  let failed = false
  try {
    text = await transcribe(blob, langSelect.value)
  } catch (err) {
    const why = `Could not transcribe: ${err instanceof Error ? err.message : 'unknown error'}`
    notify('Warning', why, 4200)
    tellHidden(why, 'error')
    failed = true
  }
  if (!text) {
    if (coreState === 'thinking' && !chat.busy) { setModeButton('idle'); setCore('idle', 'Standing by') }
    if (failed) return
    notify('Notice', 'I did not catch that, Master.', 2600)
    tellHidden('I did not catch that.')
    return
  }
  const command = app && appCommand(text)
  if (command) {
    setModeButton('idle')
    setCore('idle', 'Standing by')
    if (command === 'open') void app.open()
    if (command === 'close') void app.hide()
    if (command === 'repeat') repeatLast()
    return
  }
  if (pageHidden) void app?.say('heard', text)
  chatText.value = text
  autosize()
  updateChatControls()
  await submit(true)
}

async function toggleListening(manual = false) {
  console.info('[haniel] talk toggle:', recorder.recording ? 'stop' : 'start', manual ? '(hotkey)' : '(button)', 'hidden:', pageHidden)
  if (recorder.recording) return finishListening()
  if (chat.busy || deciding) { tellHidden('Still working on your last question.'); return }
  if (!sys.model) await refreshSystem()
  if (!sys.model) { tellHidden('HANIEL’s server is not ready yet. Try again in a moment.', 'error'); return }
  if (recorder.recording) return // a second press while the server was being checked
  speaker.stop()
  try {
    await recorder.start(() => { finishListening() }, { manual, deviceId: voicePrefs.mic, onDead: micSilent })
  } catch {
    notify('Warning', 'Microphone unavailable. Allow microphone access for this page and try again.', 5000)
    tellHidden('Microphone unavailable.', 'error')
    return
  }
  void warmModel() // loads while you are still talking
  play('click', 0.5)
  chatMic.setAttribute('aria-pressed', 'true')
  clearTimeout(answerTimer)
  setModeButton('idle')
  setCore('listening', 'Listening')
}
chatMic.addEventListener('click', () => { toggleListening() })

// the core swells with whichever voice is sounding
;(function meter() {
  const level = recorder.recording ? recorder.level : voiceLevel()
  if (!pageHidden) { scene.setAudioLevel(level); requestAnimationFrame(meter); return }
  // main interface closed: only the floating core needs it, and only while someone is talking
  const talking = recorder.recording || (coreState as CoreState) === 'speaking'
  if (talking) app?.level(level)
  setTimeout(meter, talking ? 50 : 300)
})()

// ── the core model in graphics memory: load early, release for games ──
type ModelState = 'unknown' | 'loading' | 'loaded' | 'released'
let modelState: ModelState = 'unknown'
let modelInfo = ''
let warming: AbortController | null = null
const modelBtn = $<HTMLButtonElement>('model-btn')
const modelLine = $('model-line')

function setModelState(state: ModelState, info = modelInfo) {
  modelState = state
  modelInfo = info
  const label = { unknown: '—', loading: 'LOADING…', loaded: 'LOADED', released: 'RELEASED' }[state]
  modelLine.replaceChildren('MODEL')
  const b = document.createElement('b')
  b.textContent = state === 'loaded' && info ? `${label} · ${info}` : label
  modelLine.append(b)
  modelBtn.textContent = state === 'released' ? '⚡ Load model' : '⏏ Release GPU'
  modelBtn.disabled = state === 'unknown' || state === 'loading' || !sys.model
  modelBtn.title = state === 'released'
    ? 'Load the core model into graphics memory now'
    : 'Unload the core model now to free graphics memory for games'
}

async function refreshModel() {
  if (!sys.model || warming) return
  const st = await modelStatus(modelNames())
  if (!st) return setModelState('unknown')
  if (st.loaded) setModelState('loaded', `${st.vramGb} GB · ${st.gpuPct}% GPU`)
  else if (!chat.busy) setModelState('released')
}

/** Games get the graphics card back 10 seconds after HANIEL is done (Ollama alone would wait 5 minutes). */
const idleRelease = new IdleRelease(
  10,
  () => coreState !== 'idle' || team.active || chat.busy || recorder.recording || !!learning || !!warming || !!chatText.value.trim(),
  () => { void releaseIdle() },
)
async function releaseIdle() {
  if (!sys.model || !(await modelStatus(modelNames()))?.loaded) return
  if (chat.busy || recorder.recording || warming) return // used again while checking
  if (await releaseAll()) setModelState('released')
}

async function releaseAll(): Promise<boolean> {
  const done = await Promise.all([...new Set(modelNames())].map(releaseModel))
  return done.length > 0 && done.every(Boolean)
}

async function warmModel() {
  const want = screenShot ? fullModel : sys.model
  if (!want || warming) return
  const st = await modelStatus(want)
  if (st?.loaded) { idleRelease.touch(); return refreshModel() }
  const ctrl = new AbortController()
  warming = ctrl
  setModelState('loading')
  const started = Date.now()
  const ok = await warmUp(want, ctrl.signal)
  if (warming !== ctrl) return // released meanwhile
  warming = null
  idleRelease.touch()
  await refreshModel()
  if (ok && Date.now() - started > 3000) notify('Notice', 'Core model loaded. Ready, Master.', 2600)
}

modelBtn.addEventListener('click', async () => {
  if (!sys.model) return
  play('click', 0.5)
  if (modelState === 'released') return warmModel()
  if (chat.busy || team.active) return notify('Notice', 'HANIEL is working. Release the graphics memory once it finishes.', 3200)
  warming?.abort()
  warming = null
  modelBtn.disabled = true
  const ok = await releaseAll()
  if (ok) {
    setModelState('released')
    notify('Notice', 'Graphics memory released. The core model will reload on your next question.', 3600)
  } else {
    notify('Warning', 'Could not release the model: Ollama did not respond.', 3600)
    refreshModel()
  }
})

// ── memory: the Obsidian vault, recalled before each message and drawn as a constellation ──
const memoryBtn = $<HTMLButtonElement>('memory-toggle')
const constellation = new Constellation($<HTMLCanvasElement>('memory-canvas'), () => scene.center, { onSelect: openNote })

async function refreshMemory() {
  const g = await fetchGraph()
  if (!g) return
  constellation.setGraph(g)
  memoryBtn.textContent = `✧ Memory · ${g.nodes.length} (N)`
}

function toggleMemory() {
  const on = !constellation.isShown
  if (on) refreshMemory()
  constellation.show(on)
  memoryBtn.setAttribute('aria-pressed', String(on))
  memoryBtn.classList.toggle('on', on)
  if (!on && holo.classList.contains('note')) holo.hidden = true
  play('click', 0.5)
}
memoryBtn.addEventListener('click', toggleMemory)

async function openNote(node: MemoryNode, x: number, y: number) {
  play('click', 0.5)
  const text = (await readNote(node.id)) ?? '(this note could not be read)'
  const body = text.replace(/^---\n[\s\S]*?\n---\n?/, '').trim()
  holo.dataset.ring = ''
  holo.classList.add('note')
  holo.replaceChildren()
  const close = document.createElement('button')
  close.className = 'close'
  close.textContent = '×'
  close.onclick = () => { holo.hidden = true; holo.classList.remove('note') }
  const t = document.createElement('div')
  t.className = 't'
  t.textContent = `${node.kind === 'memory' ? '✦ Memory' : '◇ Note'} · ${node.title}`
  const b = document.createElement('div')
  b.className = 'note-body'
  b.textContent = body.length > 1200 ? body.slice(0, 1200) + '…' : body || '(empty)'
  const p = document.createElement('div')
  p.className = 'note-path'
  p.textContent = `HANIEL Vault / ${node.id}`
  holo.append(close, t, b, p)
  holo.hidden = false
  holo.style.left = `${Math.min(x + 14, innerWidth - 380)}px`
  holo.style.top = `${Math.min(y + 14, innerHeight - 340)}px`
}

/** Every chat request goes through here: save "remember …" facts, then recall the notes that match. */
async function sendChatWithMemory(model: string, messages: ChatMessage[], signal?: AbortSignal): Promise<string> {
  const shot = screenShot
  const last = messages.at(-1)
  let hits: MemoryHit[] = []
  let saved: string | null = null
  if (last?.role === 'user') {
    learning?.abort() // the new question goes first
    // what is on the screen is never turned into memories
    toLearn = !shot && mightHoldFacts(last.content) ? last.content : null
    const fact = parseRemember(last.content)
    let savedId = ''
    if (fact) {
      const node = await rememberFact(fact)
      if (node) {
        saved = fact
        savedId = node.id
        await refreshMemory()
        constellation.light([node.id])
        notify('Notice', `Memory saved: ${node.title}`, 3200)
      } else {
        notify('Warning', 'Could not save that to memory: the vault did not respond.', 3600)
      }
    }
    hits = (await searchMemory(last.content)).filter((h) => h.id !== savedId)
    if (hits.length) {
      constellation.light(hits.map((h) => h.id))
      setCore(coreState, `Recalling: ${hits[0].title}`)
    }
  }
  // simple questions: straight to the model. Live information: the agent, which can search the web.
  const prompt = withMemory(replyByVoice ? asSpoken(messages) : messages, hits, saved)
  // a picture of the screen only ever goes to the model on this PC
  if (shot) return directChat(fullModel ?? model, prompt, signal, await fetchPersona(), shot)
  if (routeToAgent(messages)) return sendChat(model, prompt, signal)
  return directChat(model, prompt, signal, await fetchPersona())
}

/** After an answer: ask the model, in a separate request, what is worth remembering, and save new facts. */
let toLearn: string | null = null
let learning: AbortController | null = null
async function learnInBackground(answer: string) {
  const said = toLearn
  toLearn = null
  if (!said || !sys.model || learning) return
  const ctrl = new AbortController()
  learning = ctrl
  try {
    const facts = await learnFacts(sys.model, said, answer, ctrl.signal)
    const saved: MemoryNode[] = []
    for (const fact of facts) {
      if (ctrl.signal.aborted) break
      if (isKnown(fact, await searchMemory(fact))) continue
      const node = await rememberFact(fact)
      if (node) saved.push(node)
    }
    if (saved.length) {
      await refreshMemory()
      constellation.light(saved.map((n) => n.id))
      notify('Notice', `Learned: ${saved.map((n) => n.title).join(' · ')}`, 4200)
    }
  } finally {
    if (learning === ctrl) learning = null
    idleRelease.touch()
  }
}

// ── desktop app: no click to awaken, and rest completely while hidden ──
function restAudio() {
  // music stops while hidden; a sentence being spoken, or the mic, is allowed to finish first
  if (pageHidden && coreState !== 'speaking' && !recorder.recording) void audioContext()?.suspend()
}
watchVisibility({
  hidden: () => {
    pageHidden = true
    setAmbient(true)
    scene.setPaused(true)
    constellation.setPaused(true)
    restAudio()
  },
  shown: () => {
    pageHidden = false
    setAmbient(false)
    scene.setPaused(false)
    constellation.setPaused(false)
    if (booted) void warmModel()
    void audioContext()?.resume()
    if (booted) { void refreshSystem(); void refreshModel(); chatText.focus({ preventScroll: true }) }
  },
})
if (pageHidden) { scene.setPaused(true); constellation.setPaused(true) }
setInterval(restAudio, 2000) // catches the end of a sentence spoken while hidden
if (app) {
  document.body.classList.add('in-app')
  const drag = document.createElement('div')
  drag.className = 'app-drag'
  drag.setAttribute('aria-hidden', 'true')
  document.body.append(drag)
  setTimeout(() => gate.click(), 0) // not an animation frame: a hidden window gets none, and would never boot
}

// ── voice hotkeys (desktop app): talk to HANIEL without showing the window ──
/** While the main interface is closed, short messages appear beside the floating core instead. */
function tellHidden(text: string, kind: 'notice' | 'error' = 'notice') {
  if (pageHidden) void app?.say(kind, text)
}
/** Say the last answer again, from the conversation itself. */
function repeatLast() {
  if (recorder.recording || chat.busy) return
  const last = [...chat.log].reverse().find((e) => e.kind === 'answer')
  if (!last) { notify('Notice', 'There is no answer to repeat yet.', 2400); tellHidden('There is no answer to repeat yet.'); return }
  speaker.stop()
  if (pageHidden) void app?.say('answer', last.text)
  speakAloud(last.text)
}
function cancelAll() {
  if (deciding) { deciding.abort(); setModeButton('idle'); setCore('idle', 'Standing by'); tellHidden('Cancelled.'); return }
  if (recorder.recording) { recorder.cancel(); endListening(); dropLook(); tellHidden('Cancelled.'); return }
  speaker.stop()
  if (chat.busy) { chat.cancel(); dropLook(); tellHidden('Cancelled.'); return }
  if (team.running) { team.cancel(team.running.id); tellHidden('Task cancelled.') }
}
if (app) {
  // report the state afterwards, so a refused press never leaves the hidden window awake
  app.onVoiceToggle(() => { if (booted) void toggleListening(true).finally(() => app.setState(coreState)); else void app.setState(coreState) })
  app.onCancel(() => cancelAll())
  app.onStopSpeech(() => speaker.stop())
  app.onLookAndTalk(() => { if (booted) void lookAndTalk().finally(() => app.setState(coreState)); else void app.setState(coreState) })
  app.onRepeat(() => { if (booted) repeatLast() })
}

/** The mic sends nothing at all: stop, and say which mic and where to pick another. */
function micSilent(name: string) {
  console.info('[haniel] microphone silent:', name)
  if (!recorder.recording) return
  recorder.cancel()
  endListening()
  dropLook()
  const text = `${name} isn't sending any sound (another program may be holding it). Pick another microphone in ♪ Volume → Microphone.`
  notify('Warning', text, 8000)
  tellHidden(text, 'error')
}
