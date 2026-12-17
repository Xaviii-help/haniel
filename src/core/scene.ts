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
const amber = (h: number, l: number, a: number) => `hsla(${h}, 100%, ${l}%, ${a})`
const rand = (a = 0, b = 1) => a + Math.random() * (b - a)

interface Particle { x: number; y: number; z: number; x2: number; y2: number; z2: number; streak: boolean; f: number; ph: number; hue: number }
interface Arc { r: number; tilt: number; spin: number; start: number; len: number; w: number; speed: number }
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
  private scan = 0
  private analysisRot = 0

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
    const energy = this.energy * (0.15 + 0.85 * this.bootLevel)
    const flare = this.flareAmt

    this.rot += dt * (rm ? 0.02 : 0.08 + energy * 0.35)
    this.ringRot += dt * 0.06 * this.ringSpeed * (rm ? 0.2 : 1)
    this.scan = (this.scan + dt * (0.15 + energy * 0.3) * (rm ? 0.2 : 1)) % 1
    this.analysisRot += dt * (0.6 + this.concentration * 1.6) * (rm ? 0.2 : 1)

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

    this.drawParticles(now, cx, cy, R, energy)
    this.drawArcs(dt, cx, cy, R, energy)
    this.drawCore(now, cx, cy, R, energy)
    if (this.concentration > 0.05) this.drawAnalysis(cx, cy, R)
    this.drawRings(cx, cy, R, energy)
    this.drawGlyphRing(now, cx, cy, R, flare)
    this.drawDial(cx, cy, R)
    this.drawPulses(dt, cx, cy, R)
    this.drawEmbers(dt, cx, cy, R, energy, flare)
    if (this.respondGlow > 0.02) this.drawOutput(cx, cy, R)
    this.drawFrame(W, H)
    this.drawSweep(cx, cy, R, energy)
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
    const tilt = 0.38 + Math.sin(now / 9000) * 0.12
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
    const coreR = R * (0.42 + energy * 0.22 + breathe + this.concentration * 0.08 + this.coreFlash * 0.12) * (0.4 + 0.6 * this.bootLevel)
    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR)
    core.addColorStop(0, `rgba(255, 252, 235, ${Math.min(1, 0.75 + energy * 0.25 + this.coreFlash * 0.3) * this.bootLevel})`)
    core.addColorStop(0.18, amber(46, 70 + this.coreFlash * 15, 0.75 * this.bootLevel))
    core.addColorStop(0.5, amber(36, 52, (0.28 + energy * 0.15) * this.bootLevel))
    core.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = core
    ctx.beginPath()
    ctx.arc(cx, cy, coreR, 0, Math.PI * 2)
    ctx.fill()
  }

  /** Processing: segmented arcs locked around the core, counter-rotating. */
  private drawAnalysis(cx: number, cy: number, R: number) {
    const { ctx } = this
    const a = this.concentration
    ctx.save()
    ctx.translate(cx, cy)
    ctx.lineCap = 'round'
    for (const [r, segs, dir, w] of [[1.14, 6, 1, 2], [1.22, 9, -1.4, 1.2], [1.3, 3, 0.7, 3]] as const) {
      const step = (Math.PI * 2) / segs
      for (let i = 0; i < segs; i++) {
        const start = this.analysisRot * dir + i * step
        ctx.strokeStyle = amber(42, 68, (0.25 + 0.35 * ((i % 2) + 0.5)) * a)
        ctx.lineWidth = w
        ctx.beginPath()
        ctx.arc(0, 0, R * r, start, start + step * 0.55)
        ctx.stroke()
      }
    }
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
      const glow = hot ? 1 : 0.55 + 0.45 * Math.sin(now / 600 + i * 0.4) * (0.4 + flare)
      ctx.shadowBlur = hot ? 22 : 10 + flare * 20
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(ang + Math.PI / 2)
      const l = hot ? 85 : isJp ? 72 + flare * 18 : 58
      ctx.fillStyle = amber(isJp || hot ? 42 : 32, l, (isJp || hot ? glow : 0.7 * glow) * this.bootLevel)
      ctx.fillText(ch, 0, 0)
      ctx.restore()
    }
    ctx.shadowBlur = 0
  }

  private drawDial(cx: number, cy: number, R: number) {
    const { ctx } = this
    const hot = this.hoverRing === 'dial'
    ctx.strokeStyle = amber(34, hot ? 70 : 55, (hot ? 0.75 : 0.35) * this.bootLevel)
    ctx.lineWidth = 1
    for (let i = 0; i < 120; i++) {
      const ang = i * ((Math.PI * 2) / 120) + this.ringRot * 0.25
      const r1 = R * DIAL_R1, r2 = R * (i % 10 === 0 ? DIAL_R2 : 2.06)
      ctx.beginPath()
      ctx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1)
      ctx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2)
      ctx.stroke()
    }
  }

  private drawPulses(dt: number, cx: number, cy: number, R: number) {
    const { ctx } = this
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i]
      p.r += dt * 1.6
      p.a -= dt * 0.7
      if (p.a <= 0) { this.pulses.splice(i, 1); continue }
      ctx.strokeStyle = amber(44, 75, p.a)
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(cx, cy, R * p.r, 0, Math.PI * 2)
      ctx.stroke()
    }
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

  private drawSweep(cx: number, cy: number, R: number, energy: number) {
    const { ctx } = this
    const sweepAng = this.scan * Math.PI * 2 - Math.PI / 2
    const inner = R * 1.02, outer = R * 2.1
    const tail = Math.PI * 0.45
    const frac = tail / (Math.PI * 2)
    const cg = ctx.createConicGradient(sweepAng - tail, cx, cy)
    const strength = (0.10 + energy * 0.12) * this.bootLevel
    cg.addColorStop(0, 'rgba(0,0,0,0)')
    cg.addColorStop(0.85 * frac, amber(38, 58, strength * 0.6))
    cg.addColorStop(frac, amber(42, 70, strength))
    cg.addColorStop(frac + 0.001, 'rgba(0,0,0,0)')
    cg.addColorStop(1, 'rgba(0,0,0,0)')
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
    const lg = ctx.createLinearGradient(
      cx + Math.cos(sweepAng) * inner, cy + Math.sin(sweepAng) * inner,
      cx + Math.cos(sweepAng) * outer, cy + Math.sin(sweepAng) * outer,
    )
    lg.addColorStop(0, 'rgba(0,0,0,0)')
    lg.addColorStop(0.5, amber(44, 75, (0.35 + energy * 0.3) * this.bootLevel))
    lg.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.strokeStyle = lg
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(sweepAng) * inner, cy + Math.sin(sweepAng) * inner)
    ctx.lineTo(cx + Math.cos(sweepAng) * outer, cy + Math.sin(sweepAng) * outer)
    ctx.stroke()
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
