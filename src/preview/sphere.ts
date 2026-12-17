// SPIKE: throwaway preview of the amber "sphere" look. Not tested, not wired to chat.
import { play, setIntensity, startAudio, toggleMute } from './sound'

type State = 'idle' | 'thinking' | 'skill' | 'answer'

const canvas = document.getElementById('c') as HTMLCanvasElement
const ctx = canvas.getContext('2d')!
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

let W = 0, H = 0
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2)
  W = innerWidth
  H = innerHeight
  canvas.width = W * dpr
  canvas.height = H * dpr
  canvas.style.width = `${W}px`
  canvas.style.height = `${H}px`
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}
addEventListener('resize', resize)
resize()

const rand = (a = 0, b = 1) => a + Math.random() * (b - a)

// ── Particles on and inside a sphere ────────────────────────────────
interface P { x: number; y: number; z: number; x2: number; y2: number; z2: number; streak: boolean; f: number; ph: number; hue: number }
const N = 2200
const parts: P[] = []
for (let i = 0; i < N; i++) {
  // fibonacci direction for even coverage
  const k = i + 0.5
  const phi = Math.acos(1 - (2 * k) / N)
  const th = Math.PI * (1 + Math.sqrt(5)) * k
  const shell = Math.random() < 0.78
  const r = shell ? 1 + rand(-0.05, 0.05) : Math.pow(Math.random(), 0.6) * 0.92
  const x = Math.cos(th) * Math.sin(phi) * r, y = Math.cos(phi) * r, z = Math.sin(th) * Math.sin(phi) * r
  // short streak along a random tangent → "fragment" look
  const len = shell ? rand(0.02, 0.11) : rand(0.01, 0.05)
  const tx = rand(-1, 1), ty = rand(-1, 1), tz = rand(-1, 1)
  const tl = Math.hypot(tx, ty, tz) || 1
  parts.push({
    x, y, z,
    x2: x + (tx / tl) * len, y2: y + (ty / tl) * len, z2: z + (tz / tl) * len,
    streak: Math.random() < 0.45, f: rand(1, 5), ph: rand(0, Math.PI * 2), hue: rand(24, 48),
  })
}

// ── Broken arc fragments around the sphere ──────────────────────────
interface Arc { r: number; tilt: number; spin: number; start: number; len: number; w: number; speed: number }
const arcs: Arc[] = Array.from({ length: 46 }, () => ({
  r: rand(1.08, 1.42), tilt: rand(-1.2, 1.2), spin: rand(0, Math.PI * 2),
  start: rand(0, Math.PI * 2), len: rand(0.15, 1.1), w: rand(0.6, 2.4), speed: rand(-0.25, 0.25),
}))

// ── Whole-screen dust and side glyph streams ────────────────────────
const dust = Array.from({ length: 320 }, () => ({ x: Math.random(), y: Math.random(), s: rand(0.5, 1.8), v: rand(0.004, 0.02), ph: rand(0, 6.28) }))
const STREAM_CHARS = 'ハニエルミカエル栄光之王正義天使守護均衡0123456789ABCDEF'
const streams = Array.from({ length: 22 }, (_, i) => ({
  side: i % 2, col: Math.floor(i / 2), offset: rand(0, 1000), speed: rand(18, 46),
  chars: Array.from({ length: 40 }, () => STREAM_CHARS[Math.floor(rand(0, STREAM_CHARS.length))]),
}))

// ── Glyphs ─────────────────────────────────────────────────────────
const RING_TEXT = 'ハニエル (Haniel) ✦ 栄光之王 (Lord of Glory) ✦ ミカエル (Michael) ✦ 正義之王 (Lord of Justice) ✦ '
const EMBER_CHARS = 'ハニエルミカエル栄光之王正義天使守護均衡'
interface Ember { ch: string; x: number; y: number; vy: number; vx: number; life: number; max: number; size: number }
const embers: Ember[] = []

// ── State & demo controls ───────────────────────────────────────────
let state: State = 'idle'
let energy = 0.3
let flare = 0
const pulses: { r: number; a: number }[] = []
const stateLabel = document.getElementById('state')!

function setState(s: State) {
  if (s === state && s !== 'answer' && s !== 'skill') return
  state = s
  setIntensity({ idle: 0, thinking: 1, skill: 0.8, answer: 0.3 }[s])
  if (s === 'skill') play('skill')
  if (s === 'answer') play('answer')
  stateLabel.textContent = { idle: 'IDLE', thinking: 'ANALYSING…', skill: 'SKILL [web_search]', answer: 'ANSWER' }[s]
  document.querySelectorAll<HTMLButtonElement>('.demo button').forEach((b) => b.classList.toggle('on', b.dataset.s === s))
  if (s === 'answer') {
    pulses.push({ r: 0.4, a: 1 }, { r: 0.2, a: 0.8 })
    setTimeout(() => state === 'answer' && setState('idle'), 2200)
  }
  if (s === 'skill') flare = 1
}
document.querySelectorAll<HTMLButtonElement>('.demo button').forEach(
  (b) => (b.onclick = () => { play('click', 0.6); setState(b.dataset.s as State) }),
)

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen()
  else document.documentElement.requestFullscreen().catch(() => {})
}
const muteBtn = document.getElementById('mute')!
muteBtn.onclick = () => { muteBtn.textContent = toggleMute() ? 'Sound: off' : 'Sound: on' }
document.getElementById('fs')!.onclick = () => { play('click', 0.6); toggleFullscreen() }

addEventListener('keydown', (e) => {
  const map: Record<string, State> = { '1': 'idle', '2': 'thinking', '3': 'skill', '4': 'answer' }
  if (map[e.key]) { play('click', 0.6); setState(map[e.key]) }
  if (e.key === 'f' || e.key === 'F') toggleFullscreen()
  if (e.key === 'm' || e.key === 'M') muteBtn.click()
})

// Awaken: the first click starts the sound and goes full screen.
const gate = document.getElementById('awaken')!
gate.onclick = async () => {
  gate.classList.add('gone')
  document.documentElement.requestFullscreen?.().catch(() => {})
  await startAudio()
  play('connect')
  pulses.push({ r: 0.2, a: 1 })
}

// ── Real vitals (best effort) ───────────────────────────────────────
async function loadVitals() {
  try {
    const s = await (await fetch('/v1/telemetry/stats')).json()
    const e = await (await fetch('/v1/telemetry/energy')).json()
    document.getElementById('gpu')!.textContent = `${s.avg_gpu_utilization_pct.toFixed(1)}%`
    document.getElementById('speed')!.textContent = `${s.avg_throughput_tok_per_sec.toFixed(1)} tok/s`
    document.getElementById('power')!.textContent = `${e.avg_power_w.toFixed(1)} W`
  } catch { /* server not up: keep dashes */ }
}
loadVitals()
setInterval(loadVitals, 5000)

// ── Drawing ─────────────────────────────────────────────────────────
const amber = (h: number, l: number, a: number) => `hsla(${h}, 100%, ${l}%, ${a})`

function project(x: number, y: number, z: number, rotY: number, tilt: number, R: number, cx: number, cy: number) {
  const cos = Math.cos(rotY), sin = Math.sin(rotY)
  const x1 = x * cos + z * sin
  const z1 = -x * sin + z * cos
  const ct = Math.cos(tilt), st = Math.sin(tilt)
  const y2 = y * ct - z1 * st
  const z2 = y * st + z1 * ct
  const s = 3.2 / (3.2 - z2)
  return { sx: cx + x1 * R * s, sy: cy + y2 * R * s, depth: (z2 + 1) / 2, s }
}

let last = performance.now()
let rot = 0
let ringRot = 0
let scan = 0

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now
  const target = { idle: 0.3, thinking: 1, skill: 0.85, answer: 0.7 }[state]
  energy += (target - energy) * Math.min(1, dt * 2.5)
  flare = Math.max(0, flare - dt * 0.6)
  if (state === 'skill' && flare < 0.25) flare = 0.6

  const speed = reduceMotion ? 0.02 : 0.08 + energy * 0.35
  rot += dt * speed
  ringRot += dt * (0.05 + energy * 0.12) * (reduceMotion ? 0.2 : 1)
  scan = (scan + dt * (0.15 + energy * 0.3)) % 1

  const cx = W / 2, cy = H / 2
  const R = Math.min(W * 0.62, H) * 0.3

  // fade previous frame → light trails
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = `rgba(0, 0, 0, ${reduceMotion ? 1 : 0.32})`
  ctx.fillRect(0, 0, W, H)

  ctx.globalCompositeOperation = 'lighter'

  // dust across the whole screen
  for (const d of dust) {
    d.y -= d.v * dt * (1 + energy * 2)
    if (d.y < 0) { d.y = 1; d.x = Math.random() }
    const a = 0.15 + 0.35 * Math.sin(now / 900 + d.ph) ** 2
    ctx.fillStyle = amber(36, 62, a * (0.6 + energy * 0.6))
    ctx.fillRect(d.x * W, d.y * H, d.s, d.s)
  }

  // glyph streams down both sides (fill wide screens)
  const streamFont = 13
  ctx.font = `${streamFont}px "Yu Gothic UI", "Yu Gothic", Meiryo, monospace`
  ctx.textAlign = 'center'
  const sideWidth = Math.max(0, cx - R * 2.25)
  if (sideWidth > 40) {
    const cols = Math.min(11, Math.floor(sideWidth / 34))
    for (const s of streams) {
      if (s.col >= cols) continue
      const x = s.side === 0 ? 40 + s.col * 34 : W - 40 - s.col * 34
      s.offset += dt * s.speed * (1 + energy * 1.5)
      for (let k = 0; k < s.chars.length; k++) {
        const y = (k * streamFont * 1.6 - s.offset) % (H + 200)
        const yy = y < -100 ? y + H + 200 : y
        const fade = 0.05 + 0.25 * Math.max(0, Math.sin((k / s.chars.length) * Math.PI))
        ctx.fillStyle = amber(38, 60, fade * (0.6 + energy * 0.5))
        ctx.fillText(s.chars[k], x, yy)
      }
    }
  }

  // wide orbital bands that reach the screen edges
  ctx.save()
  ctx.translate(cx, cy)
  for (const [k, band] of [[0, 0.16], [1, -0.1]] as const) {
    ctx.save()
    ctx.rotate(band)
    ctx.setLineDash(k === 0 ? [3, 9] : [60, 14, 6, 14])
    ctx.lineDashOffset = -ringRot * (k === 0 ? 400 : -260)
    ctx.strokeStyle = amber(34, 58, 0.22 + energy * 0.2)
    ctx.lineWidth = k === 0 ? 1 : 1.4
    ctx.beginPath()
    ctx.ellipse(0, 0, W * 0.47, R * (k === 0 ? 0.42 : 0.28), 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }
  ctx.setLineDash([])
  ctx.restore()

  // outer halo
  const halo = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.9)
  halo.addColorStop(0, amber(38, 55, 0.10 + energy * 0.08))
  halo.addColorStop(0.5, amber(28, 45, 0.05))
  halo.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, W, H)

  // particles
  const tilt = 0.38 + Math.sin(now / 9000) * 0.12
  for (const p of parts) {
    const a = project(p.x, p.y, p.z, rot, tilt, R, cx, cy)
    const flick = 0.55 + 0.45 * Math.sin(now / 1000 * p.f * (0.6 + energy) + p.ph)
    const alpha = (0.12 + 0.88 * a.depth) * flick * (0.55 + energy * 0.6)
    const light = 48 + a.depth * 30
    if (p.streak) {
      const b = project(p.x2, p.y2, p.z2, rot, tilt, R, cx, cy)
      ctx.strokeStyle = amber(p.hue, light, alpha * 0.9)
      ctx.lineWidth = 0.6 + a.depth * 1.1
      ctx.beginPath()
      ctx.moveTo(a.sx, a.sy)
      ctx.lineTo(b.sx, b.sy)
      ctx.stroke()
    } else {
      const sz = (0.6 + a.depth * 1.6) * a.s
      ctx.fillStyle = amber(p.hue, light, alpha)
      ctx.fillRect(a.sx - sz / 2, a.sy - sz / 2, sz, sz)
    }
  }

  // broken arcs
  for (const arc of arcs) {
    arc.spin += dt * arc.speed * (0.5 + energy)
    ctx.beginPath()
    const steps = 14
    for (let i = 0; i <= steps; i++) {
      const t = arc.start + (arc.len * i) / steps
      const x = Math.cos(t) * arc.r
      const y0 = Math.sin(t) * arc.r
      const y = y0 * Math.cos(arc.tilt)
      const z = y0 * Math.sin(arc.tilt)
      const q = project(x, y, z, rot * 0.6 + arc.spin, tilt, R, cx, cy)
      if (i === 0) ctx.moveTo(q.sx, q.sy)
      else ctx.lineTo(q.sx, q.sy)
    }
    ctx.strokeStyle = amber(32, 58, 0.18 + energy * 0.25)
    ctx.lineWidth = arc.w
    ctx.stroke()
  }

  // core
  const coreR = R * (0.42 + energy * 0.22 + Math.sin(now / 420) * 0.02 * (1 + energy))
  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR)
  core.addColorStop(0, `rgba(255, 252, 235, ${0.75 + energy * 0.25})`)
  core.addColorStop(0.18, amber(46, 70, 0.75))
  core.addColorStop(0.5, amber(36, 52, 0.28 + energy * 0.15))
  core.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = core
  ctx.beginPath()
  ctx.arc(cx, cy, coreR, 0, Math.PI * 2)
  ctx.fill()

  // rotating dashed rings (flat HUD rings)
  ctx.globalCompositeOperation = 'source-over'
  const rings = [
    { r: 1.5, dash: [2, 7], w: 1, dir: 1, a: 0.55 },
    { r: 1.58, dash: [40, 10, 4, 10], w: 1.6, dir: -0.6, a: 0.5 },
    { r: 1.92, dash: [1, 3], w: 6, dir: 0.35, a: 0.22 },
  ]
  for (const ring of rings) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(ringRot * ring.dir)
    ctx.setLineDash(ring.dash)
    ctx.strokeStyle = amber(36, 60, ring.a + energy * 0.15)
    ctx.lineWidth = ring.w
    ctx.shadowColor = amber(34, 55, 0.9)
    ctx.shadowBlur = 8
    ctx.beginPath()
    ctx.arc(0, 0, R * ring.r, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }
  ctx.setLineDash([])

  // glyph ring with english names
  const glyphR = R * 1.75
  const fontPx = Math.max(14, R * 0.075)
  ctx.font = `${fontPx}px "Yu Gothic UI", "Yu Gothic", Meiryo, "Segoe UI", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const chars = [...RING_TEXT]
  const step = (Math.PI * 2) / chars.length
  ctx.shadowBlur = 10 + flare * 20
  ctx.shadowColor = amber(40, 60, 1)
  for (let i = 0; i < chars.length; i++) {
    const ang = -ringRot * 0.7 + i * step
    const isJp = /[぀-ヿ一-鿿]/.test(chars[i])
    const glow = 0.55 + 0.45 * Math.sin(now / 600 + i * 0.4) * (0.4 + flare)
    ctx.save()
    ctx.translate(cx + Math.cos(ang) * glyphR, cy + Math.sin(ang) * glyphR)
    ctx.rotate(ang + Math.PI / 2)
    ctx.fillStyle = isJp ? amber(42, 72 + flare * 18, glow) : amber(32, 58, 0.7 * glow)
    ctx.fillText(chars[i], 0, 0)
    ctx.restore()
  }
  ctx.shadowBlur = 0

  // tick marks ring
  ctx.strokeStyle = amber(34, 55, 0.35)
  ctx.lineWidth = 1
  for (let i = 0; i < 120; i++) {
    const ang = i * ((Math.PI * 2) / 120) + ringRot * 0.25
    const r1 = R * 2.02, r2 = R * (i % 10 === 0 ? 2.12 : 2.06)
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1)
    ctx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2)
    ctx.stroke()
  }

  // answer pulses
  for (let i = pulses.length - 1; i >= 0; i--) {
    const p = pulses[i]
    p.r += dt * 1.6
    p.a -= dt * 0.7
    if (p.a <= 0) { pulses.splice(i, 1); continue }
    ctx.strokeStyle = amber(44, 75, p.a)
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(cx, cy, R * p.r, 0, Math.PI * 2)
    ctx.stroke()
  }

  // embers: drifting kana / kanji
  const spawn = reduceMotion ? 0 : (0.6 + energy * 4 + flare * 6) * dt
  if (Math.random() < spawn) {
    const ang = rand(0, Math.PI * 2)
    const d = R * rand(0.9, 1.6)
    embers.push({
      ch: EMBER_CHARS[Math.floor(rand(0, EMBER_CHARS.length))],
      x: cx + Math.cos(ang) * d, y: cy + Math.sin(ang) * d,
      vx: rand(-8, 8), vy: rand(-28, -12), life: 0, max: rand(2.5, 5), size: rand(11, 22),
    })
  }
  for (let i = embers.length - 1; i >= 0; i--) {
    const e = embers[i]
    e.life += dt
    if (e.life > e.max) { embers.splice(i, 1); continue }
    e.x += e.vx * dt
    e.y += e.vy * dt
    const t = e.life / e.max
    const a = Math.sin(t * Math.PI) * 0.8
    ctx.font = `${e.size}px "Yu Gothic UI", "Yu Gothic", Meiryo, sans-serif`
    ctx.fillStyle = amber(40, 68, a)
    ctx.shadowColor = amber(34, 55, a)
    ctx.shadowBlur = 8
    ctx.fillText(e.ch, e.x, e.y)
  }
  ctx.shadowBlur = 0

  // HUD frame: corner brackets + circling radar sweep
  ctx.strokeStyle = amber(34, 55, 0.55)
  ctx.lineWidth = 1.5
  const m = 18, L = 60
  const corners: [number, number, number, number][] = [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]
  for (const [x, y, sx, sy] of corners) {
    ctx.beginPath()
    ctx.moveTo(x + L * sx, y)
    ctx.lineTo(x, y)
    ctx.lineTo(x, y + L * sy)
    ctx.stroke()
  }
  // radar sweep: a soft beam of light circling the sphere, fading out behind its leading edge
  const sweepAng = scan * Math.PI * 2 - Math.PI / 2
  const inner = R * 1.02, outer = R * 2.1
  const tail = Math.PI * 0.45 // how far the glow trails behind the beam
  const cg = ctx.createConicGradient(sweepAng - tail, cx, cy)
  const strength = 0.10 + energy * 0.12
  cg.addColorStop(0, 'rgba(0,0,0,0)')
  cg.addColorStop(0.85 * (tail / (Math.PI * 2)), amber(38, 58, strength * 0.6))
  cg.addColorStop(tail / (Math.PI * 2), amber(42, 70, strength))
  cg.addColorStop(tail / (Math.PI * 2) + 0.001, 'rgba(0,0,0,0)')
  cg.addColorStop(1, 'rgba(0,0,0,0)')
  // draw the beam as thin bands whose brightness rises and falls across its width,
  // so it has no hard inner or outer edge
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.fillStyle = cg
  const bands = 14
  for (let i = 0; i < bands; i++) {
    const r0 = inner + ((outer - inner) * i) / bands
    const r1 = inner + ((outer - inner) * (i + 1)) / bands
    ctx.globalAlpha = Math.sin((Math.PI * (i + 0.5)) / bands)
    ctx.beginPath()
    ctx.arc(cx, cy, r1, 0, Math.PI * 2)
    ctx.arc(cx, cy, r0, 0, Math.PI * 2, true)
    ctx.fill()
  }
  ctx.restore()
  // the beam's bright leading edge, fading toward both ends
  const lg = ctx.createLinearGradient(
    cx + Math.cos(sweepAng) * inner, cy + Math.sin(sweepAng) * inner,
    cx + Math.cos(sweepAng) * outer, cy + Math.sin(sweepAng) * outer,
  )
  lg.addColorStop(0, 'rgba(0,0,0,0)')
  lg.addColorStop(0.5, amber(44, 75, 0.35 + energy * 0.3))
  lg.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.strokeStyle = lg
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.moveTo(cx + Math.cos(sweepAng) * inner, cy + Math.sin(sweepAng) * inner)
  ctx.lineTo(cx + Math.cos(sweepAng) * outer, cy + Math.sin(sweepAng) * outer)
  ctx.stroke()

  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
