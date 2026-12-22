// Synthesized, ethereal sound engine for the HANIEL core.
// Everything is generated in the browser: soft glassy sine tones, airy noise and a long
// reverb. No samples, no pitch-shifting (that made the old hum sound like an engine).
import { loadVolumes, saveVolumes, toGain, type Volumes } from './volume'

type OneShot = 'skill' | 'answer' | 'click' | 'connect'
type Group = 'music' | 'effects' | 'voice'

let ac: AudioContext | null = null
let master: GainNode | null = null
let dry: GainNode | null = null
let wet: GainNode | null = null
let padGain: GainNode | null = null
let intensity = 0
let muted = false
let shimmerTimer: ReturnType<typeof setTimeout> | undefined
let volumes: Volumes = loadVolumes()
// per-group levels, applied on both the dry and the reverb path
const groupNodes: Record<Group, GainNode[]> = { music: [], effects: [], voice: [] }
let ducked = false
let ambient = false
const groupLevel = (g: Group) => toGain(volumes[g]) * (g !== 'music' ? 1 : ambient ? 0 : ducked ? 0.35 : 1)
const groupWet: Partial<Record<Group, GainNode>> = {}
const groupDry: Partial<Record<Group, GainNode>> = {}
const masterLevel = () => (muted ? 0 : toGain(volumes.master))

// A-minor-ish "suspended" colour: calm, a little mysterious.
// high, pure tones a fifth and an octave apart: no low drone, no detuning, so nothing pulses or rumbles
const AMBIENT_NOTES = [440, 659.25, 880] // A4 E5 A5
const GLASS_SCALE = [880, 987.77, 1318.51, 1479.98, 1760, 1975.53] // A5 B5 E6 F#6 A6 B6

function impulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay)
  }
  return buf
}

function noiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const d = buf.getChannelData(0)
  let b = 0
  for (let i = 0; i < len; i++) {
    b = 0.97 * b + 0.03 * (Math.random() * 2 - 1) // soft (brownish) noise
    d[i] = b * 3
  }
  return buf
}

/** Output bus for a voice: mostly reverb, a little dry. */
function bus(wetAmount: number, group: Group = 'effects'): GainNode {
  const g = ac!.createGain()
  const toWet = ac!.createGain()
  const toDry = ac!.createGain()
  toWet.gain.value = wetAmount
  toDry.gain.value = 1 - wetAmount
  g.connect(toWet).connect(groupWet[group]!)
  g.connect(toDry).connect(groupDry[group]!)
  return g
}

/** One soft glass/bell tone: sine + quiet octave partial, fast attack, long ring. */
function glass(freq: number, when: number, level: number, ring = 2.5, wetAmount = 0.75, group: Group = 'effects') {
  const out = bus(wetAmount, group)
  const env = ac!.createGain()
  env.gain.setValueAtTime(0, when)
  env.gain.linearRampToValueAtTime(level, when + 0.012)
  env.gain.exponentialRampToValueAtTime(0.0001, when + ring)
  env.connect(out)
  for (const [mult, amp] of [[1, 1], [2.01, 0.18], [3.98, 0.05]] as const) {
    const o = ac!.createOscillator()
    const g = ac!.createGain()
    o.type = 'sine'
    o.frequency.value = freq * mult
    g.gain.value = amp
    o.connect(g).connect(env)
    o.start(when)
    o.stop(when + ring + 0.1)
  }
}

/** Airy whoosh: filtered noise swelling in and out. */
function air(when: number, dur: number, level: number, fromHz: number, toHz: number) {
  const src = ac!.createBufferSource()
  src.buffer = noiseBuffer(ac!, dur + 0.2)
  const bp = ac!.createBiquadFilter()
  bp.type = 'bandpass'
  bp.Q.value = 0.8
  bp.frequency.setValueAtTime(fromHz, when)
  bp.frequency.exponentialRampToValueAtTime(toHz, when + dur)
  const env = ac!.createGain()
  env.gain.setValueAtTime(0, when)
  env.gain.linearRampToValueAtTime(level, when + dur * 0.6)
  env.gain.linearRampToValueAtTime(0, when + dur)
  src.connect(bp).connect(env).connect(bus(0.85))
  src.start(when)
  src.stop(when + dur + 0.2)
}

/** Deep soft swell under an answer. */
function swell(freq: number, when: number, level: number, dur: number) {
  const o = ac!.createOscillator()
  o.type = 'sine'
  o.frequency.value = freq
  const env = ac!.createGain()
  env.gain.setValueAtTime(0, when)
  env.gain.linearRampToValueAtTime(level, when + dur * 0.35)
  env.gain.exponentialRampToValueAtTime(0.0001, when + dur)
  o.connect(env).connect(bus(0.6))
  o.start(when)
  o.stop(when + dur + 0.1)
}

function startPad() {
  padGain = ac!.createGain()
  padGain.gain.value = 0
  padGain.connect(bus(0.85, 'music'))

  // pure sine tones that slowly fade in and out on their own long cycles, like distant light
  AMBIENT_NOTES.forEach((f, i) => {
    const o = ac!.createOscillator()
    o.type = 'sine'
    o.frequency.value = f
    const g = ac!.createGain()
    const base = [0.022, 0.012, 0.007][i]
    g.gain.value = base
    // a very slow swell (19 to 31 seconds per breath), never fast enough to sound like a pulse
    const lfo = ac!.createOscillator()
    lfo.frequency.value = 1 / (19 + i * 6)
    const depth = ac!.createGain()
    depth.gain.value = base * 0.8
    lfo.connect(depth).connect(g.gain)
    lfo.start()
    o.connect(g).connect(padGain!)
    o.start()
  })

  padGain.gain.linearRampToValueAtTime(0.5, ac!.currentTime + 6)
}

/** Faint crystalline "data" pings while thinking; density follows intensity. */
function shimmerLoop() {
  if (!ac) return
  if (!muted && intensity > 0.05) {
    const f = GLASS_SCALE[Math.floor(Math.random() * GLASS_SCALE.length)] * (Math.random() < 0.3 ? 2 : 1)
    glass(f, ac.currentTime + 0.01, 0.018 + intensity * 0.02, 1.8, 0.9, 'music')
  }
  const gap = intensity > 0.05 ? 900 - intensity * 650 : 1200
  shimmerTimer = setTimeout(shimmerLoop, gap * (0.6 + Math.random() * 0.8))
}

/** Must be called from a user click (browsers block audio before one). */
export async function startAudio(): Promise<void> {
  if (ac) return
  try {
    ac = new AudioContext()
  } catch {
    return // no audio available: the interface works silently
  }
  master = ac.createGain()
  master.gain.value = masterLevel()
  master.connect(ac.destination)
  dry = ac.createGain()
  dry.connect(master)
  const reverb = ac.createConvolver()
  reverb.buffer = impulse(ac, 5.5, 2.6)
  wet = ac.createGain()
  wet.gain.value = 0.9
  wet.connect(reverb).connect(master)
  for (const group of ['music', 'effects', 'voice'] as const) {
    const w = ac.createGain()
    const d = ac.createGain()
    w.gain.value = d.gain.value = groupLevel(group)
    w.connect(wet)
    d.connect(dry)
    groupWet[group] = w
    groupDry[group] = d
    groupNodes[group] = [w, d]
  }
  startPad()
  shimmerLoop()
}

export function play(name: OneShot, volume = 1): void {
  if (!ac || muted) return
  const t = ac.currentTime + 0.02
  const v = volume
  switch (name) {
    case 'click': // a tiny, distant glass tick
      glass(2637, t, 0.035 * v, 0.35, 0.5)
      break
    case 'skill': // a soft announcement: air rising into two ringing glass tones
      air(t, 0.7, 0.05 * v, 400, 3200)
      glass(1318.51, t + 0.45, 0.07 * v, 3.2)
      glass(1975.53, t + 0.58, 0.05 * v, 3.6)
      break
    case 'answer': // a deep, calm bloom with a quiet glass chord on top
      swell(110, t, 0.12 * v, 3.5)
      swell(164.81, t + 0.05, 0.06 * v, 3.2)
      glass(659.25, t + 0.1, 0.04 * v, 4)
      glass(987.77, t + 0.22, 0.035 * v, 4.2)
      glass(1318.51, t + 0.34, 0.03 * v, 4.4)
      break
    case 'connect': // awakening: a long breath in, then a slow rising glass arpeggio
      air(t, 1.6, 0.06 * v, 200, 2400)
      ;[440, 659.25, 880, 1318.51].forEach((f, i) => glass(f, t + 1.0 + i * 0.22, 0.05 * v, 4))
      swell(55, t + 0.8, 0.12 * v, 4)
      break
  }
}

/** 0 = calm idle, 1 = working hard. Only the faint glass pings get denser; the background itself never changes. */
export function setIntensity(level: number): void {
  intensity = level
}

export function toggleMute(): boolean {
  muted = !muted
  if (ac && master) master.gain.setTargetAtTime(masterLevel(), ac.currentTime, 0.15)
  return muted
}

// keep the timer from leaking during hot reloads
if (import.meta.hot) import.meta.hot.dispose(() => clearTimeout(shimmerTimer))

export function getVolumes(): Volumes {
  return { ...volumes }
}

/** Change one level (0..1); takes effect smoothly and is remembered. */
export function setVolume(kind: keyof Volumes, value: number): void {
  volumes = { ...volumes, [kind]: Math.min(1, Math.max(0, value)) }
  saveVolumes(volumes)
  if (!ac) return
  const t = ac.currentTime
  if (kind === 'master') master?.gain.setTargetAtTime(masterLevel(), t, 0.08)
  else for (const n of groupNodes[kind]) n.gain.setTargetAtTime(groupLevel(kind), t, 0.08)
}

/** Where HANIEL's voice plays: a nearly dry path with a touch of the same reverb, plus a level meter. */
export function voiceOutput(): { ctx: AudioContext; input: AudioNode; analyser: AnalyserNode } | null {
  if (!ac) return null
  const analyser = ac.createAnalyser()
  analyser.fftSize = 512
  analyser.connect(bus(0.12, 'voice'))
  return { ctx: ac, input: analyser, analyser }
}

/** Ambient Mode (main interface closed): voice and cues only, never music over a game. */
export function setAmbient(on: boolean): void {
  ambient = on
  if (!ac) return
  for (const n of groupNodes.music) n.gain.setTargetAtTime(groupLevel('music'), ac.currentTime, on ? 0.05 : 0.6)
}

/** Play everything through this device ('' = the Windows default). False if it is not available. */
export async function setSpeaker(deviceId: string): Promise<boolean> {
  const ctx = ac as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null
  if (!ctx?.setSinkId) return !deviceId
  try { await ctx.setSinkId(deviceId); return true } catch { return false }
}

/** Lower the background music while HANIEL speaks. */
export function duckMusic(on: boolean): void {
  ducked = on
  if (!ac) return
  for (const n of groupNodes.music) n.gain.setTargetAtTime(groupLevel('music'), ac.currentTime, 0.4)
}

export function audioContext(): AudioContext | null {
  return ac
}

export function isMuted(): boolean {
  return muted
}
