// HANIEL's core in miniature: glowing sphere of light, tilted rings, drifting motes. Small and cheap to draw.
import { approach, STATE_PARAMS, type CoreState } from '../core/states'

export type OrbState = CoreState | 'error'
const SIZE = 128
const TAU = Math.PI * 2
const rand = (a: number, b: number) => a + Math.random() * (b - a)

export class MiniOrb {
  private ctx: CanvasRenderingContext2D
  private state: OrbState = 'idle'
  private energy = 0.3
  private focus = 0.1
  private speed = 1
  private level = 0
  private levelTarget = 0
  private rot = 0
  private agents: string[] = []
  private raf = 0
  private last = 0
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches
  private dots = Array.from({ length: 150 }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / 150, r = Math.sqrt(1 - y * y), a = i * 2.39996
    return { x: Math.cos(a) * r, y, z: Math.sin(a) * r, s: rand(0.5, 1.3), hue: rand(28, 48) }
  })
  private motes = Array.from({ length: 34 }, () => ({ a: rand(0, TAU), r: rand(1.15, 1.75), v: rand(0.25, 0.8), tilt: rand(-0.9, 0.9), s: rand(0.5, 1.2) }))
  private rings = [{ r: 1.28, tilt: 1.12, turn: 0.5, v: 0.5 }, { r: 1.48, tilt: -0.95, turn: 2.1, v: -0.36 }, { r: 1.68, tilt: 0.45, turn: 4, v: 0.24 }]

  constructor(canvas: HTMLCanvasElement) {
    const dpr = Math.min(devicePixelRatio || 1, 2)
    canvas.width = canvas.height = SIZE * dpr
    this.ctx = canvas.getContext('2d')!
    this.ctx.scale(dpr, dpr)
  }

  setState(s: OrbState) { this.state = s }
  setAgents(states: string[]) { this.agents = states }
  setLevel(v: number) { this.levelTarget = Math.min(1, Math.max(0, v)) }

  /** Nothing at all is drawn while the core is off screen. */
  run(on: boolean) {
    if (on && !this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame) }
    if (!on) { cancelAnimationFrame(this.raf); this.raf = 0 }
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame)
    // 30 fps while busy, 12 at rest: smooth enough at this size, and light next to a game
    if (now - this.last < (this.state === 'idle' ? 80 : 30)) return
    const dt = Math.min(0.1, (now - this.last) / 1000)
    this.last = now
    this.draw(dt, now / 1000)
  }

  private draw(dt: number, t: number) {
    const err = this.state === 'error'
    const p = STATE_PARAMS[err ? 'idle' : (this.state as CoreState)]
    this.energy = approach(this.energy, p.energy, dt, 3)
    this.focus = approach(this.focus, p.concentration, dt, 2.5)
    this.speed = approach(this.speed, this.still ? 0.15 : p.ringSpeed, dt, 2.5)
    this.level = approach(this.level, this.levelTarget, dt, 14)
    this.rot += dt * 0.45 * this.speed
    const e = this.energy
    const listen = this.state === 'listening' && !this.still ? 0.05 * Math.sin(t * 4) : 0
    const R = 25 * (1 + listen + this.level * 0.22)
    const c = this.ctx
    const mid = SIZE / 2 - 3
    c.clearRect(0, 0, SIZE, SIZE)
    c.save()
    c.translate(mid + 3, mid)
    c.globalCompositeOperation = 'lighter'

    // glow and white-hot centre
    const glow = c.createRadialGradient(0, 0, 0, 0, 0, R * 2)
    const g = 0.2 + e * 0.42 + this.level * 0.3
    glow.addColorStop(0, err ? `rgba(255,120,50,${g})` : `rgba(255,196,92,${g})`)
    glow.addColorStop(0.45, err ? `rgba(200,60,10,${g * 0.45})` : `rgba(255,140,30,${g * 0.42})`)
    glow.addColorStop(1, 'rgba(255,110,0,0)')
    c.fillStyle = glow
    c.fillRect(-R * 2, -R * 2, R * 4, R * 4)
    const hot = R * (0.34 + this.focus * 0.16 + this.level * 0.2)
    const core = c.createRadialGradient(0, 0, 0, 0, 0, hot)
    core.addColorStop(0, `rgba(255,252,235,${0.55 + e * 0.45})`)
    core.addColorStop(1, 'rgba(255,190,80,0)')
    c.fillStyle = core
    c.beginPath(); c.arc(0, 0, hot, 0, TAU); c.fill()

    // the sphere of light
    const cos = Math.cos(this.rot), sin = Math.sin(this.rot)
    for (const d of this.dots) {
      const z = -d.x * sin + d.z * cos
      const depth = (z + 1) / 2
      c.fillStyle = `hsla(${err ? 16 : d.hue},100%,${58 + depth * 22}%,${(0.2 + depth * 0.65) * (0.45 + e * 0.55)})`
      const s = d.s * (0.7 + depth * 0.8)
      c.fillRect((d.x * cos + d.z * sin) * R - s / 2, d.y * R - s / 2, s, s)
    }

    // orbits
    for (const ring of this.rings) {
      ring.turn += dt * ring.v * this.speed * 0.5
      c.save()
      c.rotate(ring.turn)
      c.strokeStyle = `rgba(255,205,120,${0.16 + e * 0.3})`
      c.lineWidth = 0.8
      c.beginPath(); c.ellipse(0, 0, R * ring.r, R * ring.r * Math.abs(Math.cos(ring.tilt)), 0, 0, TAU); c.stroke()
      c.restore()
    }

    // motes: they stream inward while listening, and gather close while processing
    for (const m of this.motes) {
      m.a += dt * m.v * this.speed
      if (this.state === 'listening') { m.r -= dt * 0.55; if (m.r < 0.5) m.r = 1.85 }
      else if (m.r < 1.1) m.r += dt * 0.6
      const r = R * m.r * (1 - this.focus * 0.25)
      c.fillStyle = `rgba(255,214,130,${0.3 + e * 0.6})`
      const x = Math.cos(m.a) * r, y = Math.sin(m.a) * r * Math.cos(m.tilt)
      c.fillRect(x, y, m.s * 1.3, m.s * 1.3)
    }

    // agents at work: one node each, joined to the core; bright while working, steady when done
    this.agents.forEach((state, i) => {
      const a = -Math.PI / 2 + (i / this.agents.length) * TAU + (this.still ? 0 : t * 0.25)
      const x = Math.cos(a) * 49, y = Math.sin(a) * 46
      const busy = state === 'WORKING', done = state === 'COMPLETED'
      const glow = busy ? 0.75 + (this.still ? 0 : 0.25 * Math.sin(t * 6)) : done ? 0.7 : 0.3
      c.strokeStyle = `rgba(255,214,130,${glow * 0.5})`
      c.lineWidth = busy ? 1.2 : 0.7
      c.beginPath(); c.moveTo(x * 0.3, y * 0.3); c.lineTo(x, y); c.stroke()
      c.fillStyle = state === 'FAILED' ? `rgba(255,110,50,0.9)` : `rgba(255,232,170,${glow})`
      c.beginPath(); c.arc(x, y, busy ? 4 : 2.8, 0, TAU); c.fill()
    })
    c.restore()
  }
}
