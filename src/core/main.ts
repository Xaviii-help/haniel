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
  coreState = s
  operation = op
  scene.setState(s)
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
function respond(message: string | null, kind: 'Answer' | 'Notice' = 'Answer') {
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
  const rows = statusRows(sys, STATE_PARAMS[coreState].label, operation, windowSeconds())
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
  $('id-model').textContent = sys.model ?? '—'
}

async function refreshSystem() {
  sys = await fetchSystemInfo()
  renderSystem()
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
      return 'Deep Research is available on the server. It runs when a question is asked with Deep Research switched on.'
    case 'web':
      return 'Web Search is equipped. HANIEL uses it automatically when a question needs current information.'
    case 'memory':
      await refreshSystem()
      return sys.memory === 'online'
        ? 'Memory is online.'
        : `Memory is ${sys.memory}.${sys.memoryNote ? ` ${sys.memoryNote}.` : ''}`
    case 'calculation':
      return 'Calculation is sealed: the calculator tool is not enabled on HANIEL’s server.'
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
}
volToggle.addEventListener('click', () => { play('click', 0.5); toggleVolume() })

let typed = ''
addEventListener('keydown', (e) => {
  if (!booted || e.ctrlKey || e.metaKey || e.altKey) return
  const keyModes: Record<string, Mode> = { '1': 'idle', '2': 'thinking', '3': 'skill', '4': 'answer' }
  if (keyModes[e.key]) { play('click', 0.6); setMode(keyModes[e.key]); return }
  if (e.key === 'Escape') {
    if (radial.isOpen) { radial.close(); setMode('idle') }
    holo.hidden = true
    volPanel.hidden = true
    volToggle.setAttribute('aria-expanded', 'false')
    return
  }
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
  play('connect')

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
  await wait(250)
  bootLine(`Memory: ${sys.memory}`)
  await wait(300)
  bootLine(sys.model ? 'All systems ready.' : 'Running without the server: live data unavailable.', !!sys.model)
  await wait(700)

  scene.setBootLevel(1)
  scene.pulse(1)
  gate.classList.add('gone')
  booted = true
  notify('Notice', sys.model ? 'Connection to HANIEL established.' : 'HANIEL server unreachable. Display only.', 3600)
  setInterval(refreshSystem, 5000)
})
