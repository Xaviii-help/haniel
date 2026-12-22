// The amber sphere: a 2D-canvas renderer driven by state, pointer and one-off cues.
import type { GlyphPos, RingSpec } from './geometry'
import { approach, STATE_PARAMS, type CoreState } from './states'

export interface RingWord {
  jp: string
  en: string
}

/** The name ring, in order. Hover tooltips use the same indices. */
export const RING_WORDS: RingWord[] = [
  { jp: 'ハニエル', en: 'Haniel' },
  { jp: '栄光之王', en: 'Lord of Glory' },
  { jp: 'ミカエル', en: 'Michael' },
  { jp: '正義之王', en: 'Lord of Justice' },
]

export type RingId = 'analysis' | 'memory' | 'halo' | 'dial'

const EMBER_CHARS = 'ハニエルミカエル栄光之王正義天使守護均衡解析演算記憶'
const STREAM_CHARS = 'ハニエルミカエル栄光之王正義天使守護均衡0123456789ABCDEF'
const FONT = '"Yu Gothic UI", "Yu Gothic", Meiryo, "Segoe UI", sans-serif'
const xyz = (p: { x: number; y: number; z: number }): [number, number, number] => [p.x, p.y, p.z]
const amber = (h: number, l: number, a: number) => `hsla(${h}, 100%, ${l}%, ${a})`
const rand = (a = 0, b = 1) => a + Math.random() * (b - a)

interface Particle { x: number; y: number; z: number; x2: number; y2: number; z2: number; streak: boolean; f: number; ph: number; hue: number }
interface Arc { r: number; tilt: number; spin: number; start: number; len: number; w: number; speed: number }
interface Orbiter { r: number; inc: number; node: number; th: number; speed: number; size: number; hue: number }
interface NetNode { r: number; inc: number; node: number; th: number; speed: number; glow: number; shape: number; sx: number; sy: number; depth: number }
interface Packet { a: number; b: number; t: number; speed: number }
interface CelestialRing { r: number; inc: number; node: number; spin: number; spinSpeed: number; precess: number; a: number; beads: number[] }

/** A point on a circular orbit of radius r, tilted by `inc` and turned by `node`. */
function orbit3(r: number, inc: number, node: number, th: number) {
  const x0 = Math.cos(th) * r
  const z0 = Math.sin(th) * r
  const y = -z0 * Math.sin(inc)
  const z1 = z0 * Math.cos(inc)
  return { x: x0 * Math.cos(node) + z1 * Math.sin(node), y, z: -x0 * Math.sin(node) + z1 * Math.cos(node) }
}

interface Ember { ch: string; x: number; y: number; vy: number; vx: number; life: number; max: number; size: number }

const RINGS: { id: RingId; r: number; dash: number[]; w: number; dir: number; a: number }[] = [
  { id: 'analysis', r: 1.5, dash: [2, 7], w: 1, dir: 1, a: 0.55 },
  { id: 'memory', r: 1.58, dash: [40, 10, 4, 10], w: 1.6, dir: -0.6, a: 0.5 },
  { id: 'halo', r: 1.92, dash: [1, 3], w: 6, dir: 0.35, a: 0.22 },
]
const GLYPH_R = 1.75
const DIAL_R1 = 2.02, DIAL_R2 = 2.12

function buildRingChars(): { ch: string; word: number }[] {
  const out: { ch: string; word: number }[] = []
  RING_WORDS.forEach((w, i) => {
    for (const ch of `${w.jp} (${w.en})`) out.push({ ch, word: i })
    for (const ch of ' ✦ ') out.push({ ch, word: -1 })
  })
  return out
}

export class SphereScene {
  private ctx: CanvasRenderingContext2D
  private W = 0
  private H = 0
  private raf = 0
  private last = performance.now()
  private reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

  private parts: Particle[] = []
  private arcs: Arc[] = []
  private embers: Ember[] = []
  private dust = Array.from({ length: 320 }, () => ({ x: Math.random(), y: Math.random(), s: rand(0.5, 1.8), v: rand(0.004, 0.02), ph: rand(0, 6.28) }))
  private streams = Array.from({ length: 22 }, (_, i) => ({
    side: i % 2, col: Math.floor(i / 2), offset: rand(0, 1000), speed: rand(18, 46),
    chars: Array.from({ length: 40 }, () => STREAM_CHARS[Math.floor(rand(0, STREAM_CHARS.length))]),
  }))
  private ringChars = buildRingChars()
  private glyphs: GlyphPos[] = this.ringChars.map(() => ({ x: 0, y: 0, word: -1 }))

  private state: CoreState = 'idle'
  private energy = STATE_PARAMS.idle.energy
  private concentration = 0
  private ringSpeed = 1
  private respondGlow = 0
  private flareAmt = 0
  private coreFlash = 0
  private bootLevel = 1
  private pulses: { r: number; a: number }[] = []
  private rot = 0
  private ringRot = 0
  private tilt = 0.38
  private audio = 0
  private audioTarget = 0
  private orbiters: Orbiter[] = []
  private nodes: NetNode[] = []
  private packets: Packet[] = []
  private cRings: CelestialRing[] = []
  private lit: Float32Array = new Float32Array(0)
  private jpGlyphs: number[] = []

  private pointer: { x: number; y: number } | null = null
  private hoverRing: RingId | null = null
  private hoverWord = -1

  private canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
    this.build()
    this.resize()
    addEventListener('resize', this.resize)
    this.raf = requestAnimationFrame(this.frame)
  }

  /** Draw nothing at all while the main interface is closed. */
  setPaused(on: boolean): void {
    cancelAnimationFrame(this.raf)
    if (on) return
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.frame)
  }

  destroy(): void {
    cancelAnimationFrame(this.raf)
    removeEventListener('resize', this.resize)
  }

  // ── public controls ────────────────────────────────────────────────
  setState(s: CoreState): void { this.state = s }
  setPointer(x: number, y: number): void { this.pointer = { x, y } }
  clearPointer(): void { this.pointer = null }
  setHover(ring: RingId | null, word: number): void { this.hoverRing = ring; this.hoverWord = word }
  pulse(strength = 1): void {
    this.pulses.push({ r: 0.35, a: strength }, { r: 0.2, a: strength * 0.8 })
    this.coreFlash = Math.max(this.coreFlash, strength)
  }
  flare(): void { this.flareAmt = 1 }
  /** Live loudness of HANIEL's voice or the microphone, 0..1: the core swells with it. */
  setAudioLevel(level: number): void { this.audioTarget = level }
  /** Start dark and brighten over the boot sequence (0 = dark, 1 = full). */
  setBootLevel(level: number): void { this.bootLevel = level }

  get center(): { cx: number; cy: number; R: number } {
    return { cx: this.W / 2, cy: this.H / 2, R: this.radius() }
  }
  ringSpecs(): RingSpec[] {
    const R = this.radius()
    return [
      ...RINGS.map((r) => ({ id: r.id, r: R * r.r, band: Math.max(6, R * 0.035) })),
      { id: 'dial', r: R * ((DIAL_R1 + DIAL_R2) / 2), band: Math.max(7, R * 0.06) },
    ]
  }
  glyphPositions(): GlyphPos[] { return this.glyphs }
  glyphReach(): number { return Math.max(12, this.radius() * 0.06) }

  // ── setup ─────────────────────────────────────────────────────────
  private radius(): number { return Math.min(this.W * 0.62, this.H) * 0.3 }

  private resize = (): void => {
    const dpr = Math.min(devicePixelRatio || 1, 2)
    this.W = innerWidth
    this.H = innerHeight
    this.canvas.width = this.W * dpr
    this.canvas.height = this.H * dpr
    this.canvas.style.width = `${this.W}px`
    this.canvas.style.height = `${this.H}px`
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  private build(): void {
    const N = 2200
    for (let i = 0; i < N; i++) {
      const k = i + 0.5
      const phi = Math.acos(1 - (2 * k) / N)
      const th = Math.PI * (1 + Math.sqrt(5)) * k
      const shell = Math.random() < 0.78
      const r = shell ? 1 + rand(-0.05, 0.05) : Math.pow(Math.random(), 0.6) * 0.92
      const x = Math.cos(th) * Math.sin(phi) * r, y = Math.cos(phi) * r, z = Math.sin(th) * Math.sin(phi) * r
      const len = shell ? rand(0.02, 0.11) : rand(0.01, 0.05)
      const tx = rand(-1, 1), ty = rand(-1, 1), tz = rand(-1, 1)
      const tl = Math.hypot(tx, ty, tz) || 1
      this.parts.push({
        x, y, z, x2: x + (tx / tl) * len, y2: y + (ty / tl) * len, z2: z + (tz / tl) * len,
        streak: Math.random() < 0.45, f: rand(1, 5), ph: rand(0, Math.PI * 2), hue: rand(24, 48),
      })
    }
    this.orbiters = Array.from({ length: 460 }, () => {
      const r = 1.05 + Math.pow(Math.random(), 1.6) * 0.95
      return {
        r, inc: rand(-0.95, 0.95), node: rand(0, Math.PI * 2), th: rand(0, Math.PI * 2),
        speed: (rand(0.12, 0.45) / r) * (Math.random() < 0.85 ? 1 : -1), size: rand(0.6, 1.8), hue: rand(30, 50),
      }
    })
    this.nodes = Array.from({ length: 16 }, (_, i) => ({
      r: rand(1.12, 1.62), inc: rand(-0.7, 0.7), node: rand(0, Math.PI * 2), th: rand(0, Math.PI * 2),
      speed: rand(0.03, 0.08) * (i % 2 ? 1 : -1), glow: 0, shape: i % 4 === 0 ? (i % 8 === 0 ? 6 : 3) : 0, sx: 0, sy: 0, depth: 0,
    }))
    this.cRings = [
      { r: 1.24, inc: 1.15, node: 0.3, spin: 0, spinSpeed: 0.35, precess: 0.02, a: 0.2, beads: [0, Math.PI] },
      { r: 1.42, inc: -0.9, node: 1.9, spin: 1, spinSpeed: -0.25, precess: -0.015, a: 0.17, beads: [0, Math.PI * 0.66, Math.PI * 1.33] },
      { r: 1.64, inc: 0.5, node: 4.0, spin: 2, spinSpeed: 0.18, precess: 0.01, a: 0.14, beads: [0] },
      { r: 1.86, inc: 1.35, node: 5.2, spin: 3, spinSpeed: -0.12, precess: -0.008, a: 0.12, beads: [0, Math.PI] },
    ]
    this.lit = new Float32Array(this.ringChars.length)
    this.jpGlyphs = this.ringChars.flatMap((c, i) => (/[\u3040-\u30ff\u4e00-\u9fff]/.test(c.ch) ? [i] : []))
    this.arcs = Array.from({ length: 46 }, () => ({
      r: rand(1.08, 1.42), tilt: rand(-1.2, 1.2), spin: rand(0, Math.PI * 2),
      start: rand(0, Math.PI * 2), len: rand(0.15, 1.1), w: rand(0.6, 2.4), speed: rand(-0.25, 0.25),
    }))
  }

  private project(x: number, y: number, z: number, rotY: number, tilt: number, R: number, cx: number, cy: number) {
    const cos = Math.cos(rotY), sin = Math.sin(rotY)
    const x1 = x * cos + z * sin
    const z1 = -x * sin + z * cos
    const ct = Math.cos(tilt), st = Math.sin(tilt)
    const y2 = y * ct - z1 * st
    const z2 = y * st + z1 * ct
    const s = 3.2 / (3.2 - z2)
    return { sx: cx + x1 * R * s, sy: cy + y2 * R * s, depth: (z2 + 1) / 2, s }
  }

  // ── frame ─────────────────────────────────────────────────────────
  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame)
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    const { ctx, W, H } = this
    const rm = this.reduceMotion
    const p = STATE_PARAMS[this.state]

    // smooth transitions between states
    this.energy = approach(this.energy, p.energy, dt, 2.2)
    this.concentration = approach(this.concentration, p.concentration, dt, 1.8)
    this.ringSpeed = approach(this.ringSpeed, p.ringSpeed, dt, 1.5)
    this.respondGlow = approach(this.respondGlow, this.state === 'responding' ? 1 : 0, dt, 2)
    this.flareAmt = Math.max(0, this.flareAmt - dt * 0.6)
    this.coreFlash = Math.max(0, this.coreFlash - dt * 1.4)
    this.audio = approach(this.audio, this.reduceMotion ? 0 : this.audioTarget, dt, 14)
    const energy = this.energy * (0.15 + 0.85 * this.bootLevel)
    const flare = this.flareAmt

    this.rot += dt * (rm ? 0.02 : 0.08 + energy * 0.35)
    this.ringRot += dt * 0.06 * this.ringSpeed * (rm ? 0.2 : 1)
    this.tilt = 0.38 + Math.sin(now / 9000) * 0.12
    const orbitSpeed = (rm ? 0.1 : 1) * (0.35 + energy * 1.6)
    this.updateLitGlyphs(dt)

    const cx = W / 2, cy = H / 2
    const R = this.radius()

    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    ctx.fillStyle = `rgba(0, 0, 0, ${rm ? 1 : 0.32})`
    ctx.fillRect(0, 0, W, H)
    ctx.globalCompositeOperation = 'lighter'

    this.drawDust(dt, now, energy)
    this.drawStreams(dt, cx, R, energy)
    this.drawBands(cx, cy, R, energy)

    // outer halo
    const halo = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.9)
    halo.addColorStop(0, amber(38, 55, (0.10 + energy * 0.08) * this.bootLevel))
    halo.addColorStop(0.5, amber(28, 45, 0.05 * this.bootLevel))
    halo.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = halo
    ctx.fillRect(0, 0, W, H)

    this.drawCelestialRings(dt, cx, cy, R, energy, orbitSpeed)
    this.drawParticles(now, cx, cy, R, energy)
    this.drawOrbiters(dt, cx, cy, R, energy, orbitSpeed)
    this.drawArcs(dt, cx, cy, R, energy)
    this.drawCore(now, cx, cy, R, energy)
    this.drawBlooms(dt, cx, cy, R)
    this.drawNetwork(dt, now, cx, cy, R, energy, orbitSpeed)
    this.drawRings(cx, cy, R, energy)
    this.drawGlyphRing(now, cx, cy, R, flare)
    this.drawStars(now, cx, cy, R)
    this.drawEmbers(dt, cx, cy, R, energy, flare)
    if (this.respondGlow > 0.02) this.drawOutput(cx, cy, R)
    this.drawFrame(W, H)
    if (this.pointer && !rm) this.drawCursorGlow()
  }

  private drawDust(dt: number, now: number, energy: number) {
    const { ctx, W, H } = this
    for (const d of this.dust) {
      d.y -= d.v * dt * (1 + energy * 2) * (this.reduceMotion ? 0.1 : 1)
      if (d.y < 0) { d.y = 1; d.x = Math.random() }
      let a = 0.15 + 0.35 * Math.sin(now / 900 + d.ph) ** 2
      // ambient dust near the cursor glows
      if (this.pointer) {
        const dd = Math.hypot(d.x * W - this.pointer.x, d.y * H - this.pointer.y)
        if (dd < 140) a += (1 - dd / 140) * 0.6
      }
      ctx.fillStyle = amber(36, 62, a * (0.6 + energy * 0.6))
      ctx.fillRect(d.x * W, d.y * H, d.s, d.s)
    }
  }

  private drawStreams(dt: number, cx: number, R: number, energy: number) {
    const { ctx, W, H } = this
    const streamFont = 13
    ctx.font = `${streamFont}px ${FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    const sideWidth = Math.max(0, cx - R * 2.25)
    if (sideWidth <= 40) return
    const cols = Math.min(11, Math.floor(sideWidth / 34))
    for (const s of this.streams) {
      if (s.col >= cols) continue
      const x = s.side === 0 ? 40 + s.col * 34 : W - 40 - s.col * 34
      s.offset += dt * s.speed * (1 + energy * 1.5) * (this.reduceMotion ? 0.1 : 1)
      for (let k = 0; k < s.chars.length; k++) {
        const y = (k * streamFont * 1.6 - s.offset) % (H + 200)
        const yy = y < -100 ? y + H + 200 : y
        const fade = 0.05 + 0.25 * Math.max(0, Math.sin((k / s.chars.length) * Math.PI))
        ctx.fillStyle = amber(38, 60, fade * (0.6 + energy * 0.5))
        ctx.fillText(s.chars[k], x, yy)
      }
    }
  }

  private drawBands(cx: number, cy: number, R: number, energy: number) {
    const { ctx, W } = this
    ctx.save()
    ctx.translate(cx, cy)
    for (const [k, band] of [[0, 0.16], [1, -0.1]] as const) {
      ctx.save()
      ctx.rotate(band)
      ctx.setLineDash(k === 0 ? [3, 9] : [60, 14, 6, 14])
      ctx.lineDashOffset = -this.ringRot * (k === 0 ? 400 : -260)
      ctx.strokeStyle = amber(34, 58, 0.22 + energy * 0.2)
      ctx.lineWidth = k === 0 ? 1 : 1.4
      ctx.beginPath()
      ctx.ellipse(0, 0, W * 0.47, R * (k === 0 ? 0.42 : 0.28), 0, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }
    ctx.setLineDash([])
    ctx.restore()
  }

  private drawParticles(now: number, cx: number, cy: number, R: number, energy: number) {
    const { ctx } = this
    const tilt = this.tilt
    const ptr = this.pointer
    const reach = Math.max(90, R * 0.45)
    const conc = this.concentration
    for (const p of this.parts) {
      // concentration pulls particles inward in breathing waves
      const pull = 1 - conc * 0.28 * (0.5 + 0.5 * Math.sin(now / 280 + p.ph))
      const a = this.project(p.x * pull, p.y * pull, p.z * pull, this.rot, tilt, R, cx, cy)
      let sx = a.sx, sy = a.sy, boost = 0
      if (ptr) {
        const dx = sx - ptr.x, dy = sy - ptr.y
        const d = Math.hypot(dx, dy)
        if (d < reach && d > 0.001) {
          const f = (1 - d / reach) ** 2
          sx += (dx / d) * f * 22
          sy += (dy / d) * f * 22
          boost = f * 0.6
        }
      }
      const flick = 0.55 + 0.45 * Math.sin((now / 1000) * p.f * (0.6 + energy) + p.ph)
      const alpha = Math.min(1, ((0.12 + 0.88 * a.depth) * flick * (0.55 + energy * 0.6) + boost) * this.bootLevel)
      const light = 48 + a.depth * 30 + boost * 20
      if (p.streak) {
        const b = this.project(p.x2 * pull, p.y2 * pull, p.z2 * pull, this.rot, tilt, R, cx, cy)
        ctx.strokeStyle = amber(p.hue, light, alpha * 0.9)
        ctx.lineWidth = 0.6 + a.depth * 1.1
        ctx.beginPath()
        ctx.moveTo(sx, sy)
        ctx.lineTo(b.sx + (sx - a.sx), b.sy + (sy - a.sy))
        ctx.stroke()
      } else {
        const sz = (0.6 + a.depth * 1.6) * a.s
        ctx.fillStyle = amber(p.hue, light, alpha)
        ctx.fillRect(sx - sz / 2, sy - sz / 2, sz, sz)
      }
    }
  }

  private drawArcs(dt: number, cx: number, cy: number, R: number, energy: number) {
    const { ctx } = this
    const tilt = 0.38
    for (const arc of this.arcs) {
      arc.spin += dt * arc.speed * (0.5 + energy) * (1 + this.concentration) * (this.reduceMotion ? 0.1 : 1)
      ctx.beginPath()
      const steps = 14
      for (let i = 0; i <= steps; i++) {
        const t = arc.start + (arc.len * i) / steps
        const x = Math.cos(t) * arc.r
        const y0 = Math.sin(t) * arc.r
        const q = this.project(x, y0 * Math.cos(arc.tilt), y0 * Math.sin(arc.tilt), this.rot * 0.6 + arc.spin, tilt, R, cx, cy)
        if (i === 0) ctx.moveTo(q.sx, q.sy)
        else ctx.lineTo(q.sx, q.sy)
      }
      ctx.strokeStyle = amber(32, 58, (0.18 + energy * 0.25) * this.bootLevel)
      ctx.lineWidth = arc.w
      ctx.stroke()
    }
  }

  private drawCore(now: number, cx: number, cy: number, R: number, energy: number) {
    const { ctx } = this
    const breathe = Math.sin(now / 420) * 0.02 * (1 + energy)
    const coreR = R * (0.42 + energy * 0.22 + breathe + this.concentration * 0.08 + this.coreFlash * 0.12 + this.audio * 0.22) * (0.4 + 0.6 * this.bootLevel)
    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR)
    core.addColorStop(0, `rgba(255, 252, 235, ${Math.min(1, 0.75 + energy * 0.25 + this.coreFlash * 0.3 + this.audio * 0.3) * this.bootLevel})`)
    core.addColorStop(0.18, amber(46, 70 + this.coreFlash * 15, 0.75 * this.bootLevel))
    core.addColorStop(0.5, amber(36, 52, (0.28 + energy * 0.15) * this.bootLevel))
    core.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = core
    ctx.beginPath()
    ctx.arc(cx, cy, coreR, 0, Math.PI * 2)
    ctx.fill()
  }

  /** Glyphs in the name ring light up one by one while HANIEL works. */
  private updateLitGlyphs(dt: number) {
    for (let i = 0; i < this.lit.length; i++) this.lit[i] = Math.max(0, this.lit[i] - dt * 0.7)
    if (this.state !== 'thinking' && this.state !== 'processing') return
    const rate = (this.state === 'processing' ? 9 : 3.5) * dt
    if (this.jpGlyphs.length && Math.random() < rate) {
      this.lit[this.jpGlyphs[Math.floor(Math.random() * this.jpGlyphs.length)]] = 1
    }
  }

  /** Transparent orbital rings, each tilted its own way, slowly precessing, with light beads travelling on them. */
  private drawCelestialRings(dt: number, cx: number, cy: number, R: number, energy: number, orbitSpeed: number) {
    const { ctx } = this
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    const seg = 72
    for (const ring of this.cRings) {
      ring.node += dt * ring.precess * orbitSpeed
      ring.spin += dt * ring.spinSpeed * orbitSpeed
      let prev = this.project(...xyz(orbit3(ring.r, ring.inc, ring.node, 0)), 0, this.tilt, R, cx, cy)
      for (let k = 1; k <= seg; k++) {
        const q = this.project(...xyz(orbit3(ring.r, ring.inc, ring.node, (k / seg) * Math.PI * 2)), 0, this.tilt, R, cx, cy)
        const depth = (prev.depth + q.depth) / 2
        ctx.strokeStyle = amber(38, 62, ring.a * (0.3 + 0.7 * depth) * (0.8 + energy * 0.5) * this.bootLevel)
        ctx.lineWidth = 0.6 + depth * 0.8
        ctx.beginPath()
        ctx.moveTo(prev.sx, prev.sy)
        ctx.lineTo(q.sx, q.sy)
        ctx.stroke()
        prev = q
      }
      for (const b of ring.beads) {
        const q = this.project(...xyz(orbit3(ring.r, ring.inc, ring.node, ring.spin + b)), 0, this.tilt, R, cx, cy)
        const rad = (3 + energy * 3) * q.s
        const g = ctx.createRadialGradient(q.sx, q.sy, 0, q.sx, q.sy, rad * 3)
        g.addColorStop(0, `rgba(255, 246, 220, ${(0.5 + 0.5 * q.depth) * this.bootLevel})`)
        g.addColorStop(0.3, amber(42, 66, 0.45 * q.depth * this.bootLevel))
        g.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = g
        ctx.fillRect(q.sx - rad * 3, q.sy - rad * 3, rad * 6, rad * 6)
      }
    }
    ctx.restore()
  }

  /** Hundreds of motes orbiting the core on tilted paths, each leaving a short trail. */
  private drawOrbiters(dt: number, cx: number, cy: number, R: number, energy: number, orbitSpeed: number) {
    const { ctx } = this
    const ptr = this.pointer
    const reach = Math.max(80, R * 0.4)
    const trail = 0.03 + energy * 0.05
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.lineCap = 'round'
    for (const o of this.orbiters) {
      o.th += dt * o.speed * orbitSpeed
      const a = this.project(...xyz(orbit3(o.r, o.inc, o.node, o.th)), this.rot * 0.25, this.tilt, R, cx, cy)
      const b = this.project(...xyz(orbit3(o.r, o.inc, o.node, o.th - Math.sign(o.speed) * trail)), this.rot * 0.25, this.tilt, R, cx, cy)
      let dx = 0, dy = 0, boost = 0
      if (ptr) {
        const ex = a.sx - ptr.x, ey = a.sy - ptr.y
        const d = Math.hypot(ex, ey)
        if (d < reach && d > 0.001) {
          const f = (1 - d / reach) ** 2
          dx = (ex / d) * f * 18
          dy = (ey / d) * f * 18
          boost = f * 0.5
        }
      }
      const alpha = Math.min(1, ((0.12 + 0.7 * a.depth) * (0.45 + energy * 0.55) + boost) * this.bootLevel)
      ctx.strokeStyle = amber(o.hue, 50 + a.depth * 16, alpha * 0.85)
      ctx.lineWidth = o.size * (0.5 + a.depth * 0.7)
      ctx.beginPath()
      ctx.moveTo(b.sx + dx, b.sy + dy)
      ctx.lineTo(a.sx + dx, a.sy + dy)
      ctx.stroke()
    }
    ctx.restore()
  }

  /** Floating nodes joined by fine lines; energy packets travel between them when HANIEL processes. */
  private drawNetwork(dt: number, now: number, cx: number, cy: number, R: number, energy: number, orbitSpeed: number) {
    const { ctx } = this
    const nodes = this.nodes
    for (const n of nodes) {
      n.th += dt * n.speed * orbitSpeed
      const q = this.project(...xyz(orbit3(n.r, n.inc, n.node, n.th)), this.rot * 0.25, this.tilt, R, cx, cy)
      n.sx = q.sx; n.sy = q.sy; n.depth = q.depth
      n.glow = Math.max(0, n.glow - dt * 1.4)
    }
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    const maxD = R * 0.68
    const edges: [number, number][] = []
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const d = Math.hypot(nodes[i].sx - nodes[j].sx, nodes[i].sy - nodes[j].sy)
        if (d > maxD) continue
        edges.push([i, j])
        const depth = Math.min(nodes[i].depth, nodes[j].depth)
        ctx.strokeStyle = amber(38, 62, (1 - d / maxD) * (0.16 + energy * 0.22 + this.concentration * 0.15) * (0.4 + 0.6 * depth) * this.bootLevel)
        ctx.lineWidth = 0.7
        ctx.beginPath()
        ctx.moveTo(nodes[i].sx, nodes[i].sy)
        ctx.lineTo(nodes[j].sx, nodes[j].sy)
        ctx.stroke()
      }
    }

    // energy packets: rare at rest, a steady flow while processing
    const rate = (this.reduceMotion ? 0 : 0.15 + energy * 1.5 + this.concentration * 10) * dt
    if (edges.length && Math.random() < rate) {
      const [a, b] = edges[Math.floor(Math.random() * edges.length)]
      this.packets.push(Math.random() < 0.5 ? { a, b, t: 0, speed: rand(0.8, 1.5) } : { a: b, b: a, t: 0, speed: rand(0.8, 1.5) })
    }
    for (let k = this.packets.length - 1; k >= 0; k--) {
      const p = this.packets[k]
      p.t += dt * p.speed * (1 + this.concentration)
      const A = nodes[p.a], B = nodes[p.b]
      if (p.t >= 1) {
        B.glow = 1
        this.packets.splice(k, 1)
        // while processing, energy keeps flowing on to a neighbour
        if (this.concentration > 0.3 && Math.random() < 0.65) {
          const next = edges.filter(([i, j]) => (i === p.b && j !== p.a) || (j === p.b && i !== p.a))
          if (next.length) {
            const [i, j] = next[Math.floor(Math.random() * next.length)]
            this.packets.push({ a: p.b, b: i === p.b ? j : i, t: 0, speed: p.speed })
          }
        }
        continue
      }
      const x = A.sx + (B.sx - A.sx) * p.t, y = A.sy + (B.sy - A.sy) * p.t
      const tx = A.sx + (B.sx - A.sx) * Math.max(0, p.t - 0.18), ty = A.sy + (B.sy - A.sy) * Math.max(0, p.t - 0.18)
      const lg = ctx.createLinearGradient(tx, ty, x, y)
      lg.addColorStop(0, 'rgba(0,0,0,0)')
      lg.addColorStop(1, amber(44, 78, 0.9 * this.bootLevel))
      ctx.strokeStyle = lg
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.moveTo(tx, ty)
      ctx.lineTo(x, y)
      ctx.stroke()
      ctx.fillStyle = `rgba(255, 248, 225, ${this.bootLevel})`
      ctx.fillRect(x - 1.3, y - 1.3, 2.6, 2.6)
    }

    // the nodes themselves, some wearing small rotating geometric frames
    nodes.forEach((n, i) => {
      const beat = 0.5 + 0.5 * Math.sin(now / 340 + i * 1.3)
      const a = Math.min(1, (0.3 + 0.5 * n.depth + n.glow * 0.6 + energy * beat * 0.3) * this.bootLevel)
      const size = 1.4 + n.depth * 1.2 + n.glow * 2.5
      const g = ctx.createRadialGradient(n.sx, n.sy, 0, n.sx, n.sy, size * 4)
      g.addColorStop(0, `rgba(255, 244, 214, ${a})`)
      g.addColorStop(0.35, amber(42, 64, a * 0.5))
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(n.sx - size * 4, n.sy - size * 4, size * 8, size * 8)
      if (n.shape) {
        const rad = 7 + n.glow * 5 + n.depth * 3
        const rot = now / 2600 * (i % 2 ? 1 : -1) * (1 + energy)
        ctx.strokeStyle = amber(40, 64, (0.25 + n.glow * 0.5 + energy * 0.15) * this.bootLevel)
        ctx.lineWidth = 0.8
        ctx.beginPath()
        for (let k = 0; k <= n.shape; k++) {
          const t = rot + (k / n.shape) * Math.PI * 2
          const px = n.sx + Math.cos(t) * rad, py = n.sy + Math.sin(t) * rad
          if (k === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        }
        ctx.stroke()
      }
    })
    ctx.restore()
  }

  private drawRings(cx: number, cy: number, R: number, energy: number) {
    const { ctx } = this
    ctx.globalCompositeOperation = 'source-over'
    for (const ring of RINGS) {
      const hot = this.hoverRing === ring.id
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(this.ringRot * ring.dir)
      ctx.setLineDash(ring.dash)
      ctx.strokeStyle = amber(36, hot ? 75 : 60, Math.min(1, (ring.a + energy * 0.15 + (hot ? 0.4 : 0)) * this.bootLevel))
      ctx.lineWidth = ring.w + (hot ? 1.2 : 0)
      ctx.shadowColor = amber(34, 55, 0.9)
      ctx.shadowBlur = hot ? 16 : 8
      ctx.beginPath()
      ctx.arc(0, 0, R * ring.r, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }
    ctx.setLineDash([])
  }

  private drawGlyphRing(now: number, cx: number, cy: number, R: number, flare: number) {
    const { ctx } = this
    const glyphR = R * GLYPH_R
    ctx.font = `${Math.max(14, R * 0.075)}px ${FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const n = this.ringChars.length
    const step = (Math.PI * 2) / n
    ctx.shadowColor = amber(40, 60, 1)
    for (let i = 0; i < n; i++) {
      const { ch, word } = this.ringChars[i]
      const ang = -this.ringRot * 0.7 + i * step
      const x = cx + Math.cos(ang) * glyphR
      const y = cy + Math.sin(ang) * glyphR
      const g = this.glyphs[i]
      g.x = x; g.y = y; g.word = word
      const isJp = /[぀-ヿ一-鿿]/.test(ch)
      const hot = word >= 0 && word === this.hoverWord
      const lit = this.lit[i] ?? 0
      const glow = hot ? 1 : Math.min(1, 0.55 + 0.45 * Math.sin(now / 600 + i * 0.4) * (0.4 + flare) + lit * 0.6)
      ctx.shadowBlur = hot ? 22 : 10 + flare * 20 + lit * 18
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(ang + Math.PI / 2)
      const l = hot ? 85 : isJp ? 72 + flare * 18 + lit * 18 : 58
      ctx.fillStyle = amber(isJp || hot ? 42 : 32, l, (isJp || hot ? glow : 0.7 * glow) * this.bootLevel)
      ctx.fillText(ch, 0, 0)
      ctx.restore()
    }
    ctx.shadowBlur = 0
  }

  /** A slowly turning ring of twinkling stars (clickable: the chronometer). */
  private drawStars(now: number, cx: number, cy: number, R: number) {
    const { ctx } = this
    const hot = this.hoverRing === 'dial'
    const r = R * ((DIAL_R1 + DIAL_R2) / 2)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (let i = 0; i < 72; i++) {
      const ang = i * ((Math.PI * 2) / 72) + this.ringRot * 0.25
      const tw = 0.35 + 0.65 * Math.sin(now / 900 + i * 1.7) ** 2
      const big = i % 6 === 0
      const s = big ? 2.2 : 1.1
      ctx.fillStyle = amber(42, big ? 80 : 66, Math.min(1, (hot ? 0.95 : 0.55) * tw * this.bootLevel))
      ctx.fillRect(cx + Math.cos(ang) * r - s / 2, cy + Math.sin(ang) * r - s / 2, s, s)
    }
    ctx.restore()
  }

  /** Interaction and answer pulses: a soft bloom of light from the core, no hard edge. */
  private drawBlooms(dt: number, cx: number, cy: number, R: number) {
    const { ctx } = this
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i]
      p.r += dt * 1.4
      p.a -= dt * 0.8
      if (p.a <= 0) { this.pulses.splice(i, 1); continue }
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * p.r)
      g.addColorStop(0, amber(44, 72, p.a * 0.22))
      g.addColorStop(0.6, amber(38, 58, p.a * 0.1))
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(cx - R * p.r, cy - R * p.r, R * p.r * 2, R * p.r * 2)
    }
    ctx.restore()
  }

  private drawEmbers(dt: number, cx: number, cy: number, R: number, energy: number, flare: number) {
    const { ctx } = this
    const spawn = this.reduceMotion ? 0 : (0.6 + energy * 4 + flare * 6) * dt * this.bootLevel
    if (Math.random() < spawn) {
      const ang = rand(0, Math.PI * 2)
      const d = R * rand(0.9, 1.6)
      this.embers.push({
        ch: EMBER_CHARS[Math.floor(rand(0, EMBER_CHARS.length))],
        x: cx + Math.cos(ang) * d, y: cy + Math.sin(ang) * d,
        vx: rand(-8, 8), vy: rand(-28, -12), life: 0, max: rand(2.5, 5), size: rand(11, 22),
      })
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (let i = this.embers.length - 1; i >= 0; i--) {
      const e = this.embers[i]
      e.life += dt
      if (e.life > e.max) { this.embers.splice(i, 1); continue }
      e.x += e.vx * dt
      e.y += e.vy * dt
      const a = Math.sin((e.life / e.max) * Math.PI) * 0.8
      ctx.font = `${e.size}px ${FONT}`
      ctx.fillStyle = amber(40, 68, a)
      ctx.shadowColor = amber(34, 55, a)
      ctx.shadowBlur = 8
      ctx.fillText(e.ch, e.x, e.y)
    }
    ctx.shadowBlur = 0
  }

  /** Responding: a calm output marker under the core. */
  private drawOutput(cx: number, cy: number, R: number) {
    const { ctx } = this
    const a = this.respondGlow
    const y = cy + R * 1.34
    const g = ctx.createLinearGradient(cx, cy + R * 0.5, cx, y)
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(1, amber(44, 72, 0.35 * a))
    ctx.strokeStyle = g
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(cx, cy + R * 0.5)
    ctx.lineTo(cx, y - 10)
    ctx.stroke()
    ctx.font = `${Math.max(11, R * 0.05)}px "Cascadia Mono", Consolas, monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = amber(42, 75, 0.85 * a)
    ctx.fillText('《 OUTPUT 》', cx, y)
  }

  private drawFrame(W: number, H: number) {
    const { ctx } = this
    ctx.globalCompositeOperation = 'source-over'
    ctx.strokeStyle = amber(34, 55, 0.55)
    ctx.lineWidth = 1.5
    const m = 18, L = 60
    for (const [x, y, sx, sy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) {
      ctx.beginPath()
      ctx.moveTo(x + L * sx, y)
      ctx.lineTo(x, y)
      ctx.lineTo(x, y + L * sy)
      ctx.stroke()
    }
  }

  private drawCursorGlow() {
    const { ctx } = this
    const { x, y } = this.pointer!
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    const g = ctx.createRadialGradient(x, y, 0, x, y, 70)
    g.addColorStop(0, amber(44, 70, 0.22))
    g.addColorStop(0.4, amber(36, 55, 0.08))
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - 70, y - 70, 140, 140)
    ctx.restore()
  }
}
