// The memory constellation: HANIEL's notes as golden stars around the core, linked by threads of light.
import type { MemoryGraph, MemoryLink, MemoryNode } from './memory'

export interface Pos { x: number; y: number }

/** Stable pseudo-random from a string, so a note keeps its place between refreshes. */
function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return (h >>> 0) / 4294967296
}

/** Force layout in unit space: linked notes pull together, all notes push apart, everything stays in the unit circle. */
export function layoutGraph(nodes: MemoryNode[], links: MemoryLink[], iterations = 220): Map<string, Pos> {
  const pos = new Map<string, Pos>()
  if (!nodes.length) return pos
  if (nodes.length === 1) { pos.set(nodes[0].id, { x: 0, y: 0 }); return pos }
  const ids = nodes.map((n) => n.id).sort()
  ids.forEach((id) => {
    const a = hash(id) * Math.PI * 2
    const r = 0.25 + hash(id + '#r') * 0.6
    pos.set(id, { x: Math.cos(a) * r, y: Math.sin(a) * r })
  })
  const edges = links.filter((l) => pos.has(l.source) && pos.has(l.target) && l.source !== l.target)
  const k = 0.9 / Math.sqrt(ids.length) // ideal spacing
  for (let it = 0; it < iterations; it++) {
    const temp = 0.08 * (1 - it / iterations) + 0.002
    const force = new Map(ids.map((id) => [id, { x: 0, y: 0 }]))
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const p = pos.get(ids[i])!, q = pos.get(ids[j])!
        let dx = p.x - q.x, dy = p.y - q.y
        let d = Math.hypot(dx, dy)
        if (d < 1e-6) { dx = 1e-3; dy = 0; d = 1e-3 }
        const rep = (k * k) / d
        const fi = force.get(ids[i])!, fj = force.get(ids[j])!
        fi.x += (dx / d) * rep; fi.y += (dy / d) * rep
        fj.x -= (dx / d) * rep; fj.y -= (dy / d) * rep
      }
    }
    for (const e of edges) {
      const p = pos.get(e.source)!, q = pos.get(e.target)!
      const dx = p.x - q.x, dy = p.y - q.y
      const d = Math.max(Math.hypot(dx, dy), 1e-6)
      const att = (d * d) / k
      const fs = force.get(e.source)!, ft = force.get(e.target)!
      fs.x -= (dx / d) * att; fs.y -= (dy / d) * att
      ft.x += (dx / d) * att; ft.y += (dy / d) * att
    }
    for (const id of ids) {
      const p = pos.get(id)!, f = force.get(id)!
      f.x -= p.x * 0.6; f.y -= p.y * 0.6 // gentle pull to the centre
      const m = Math.hypot(f.x, f.y)
      if (m > 0) { p.x += (f.x / m) * Math.min(m, temp); p.y += (f.y / m) * Math.min(m, temp) }
      const r = Math.hypot(p.x, p.y)
      if (r > 1) { p.x /= r; p.y /= r }
    }
  }
  return pos
}

export interface ConstellationEvents {
  onSelect: (node: MemoryNode, x: number, y: number) => void
}

/** Draws the constellation on its own canvas over the core. */
export class Constellation {
  private ctx: CanvasRenderingContext2D
  private graph: MemoryGraph = { nodes: [], links: [] }
  private pos = new Map<string, Pos>()
  private degree = new Map<string, number>()
  private glow = new Map<string, number>() // recalled notes: id → time they lit up
  private hover: string | null = null
  private shown = false
  private fade = 0
  private raf = 0
  private paused = false
  private canvas: HTMLCanvasElement
  private events: ConstellationEvents
  private center: () => { cx: number; cy: number; R: number }

  constructor(canvas: HTMLCanvasElement, center: () => { cx: number; cy: number; R: number }, events: ConstellationEvents) {
    this.canvas = canvas
    this.center = center
    this.events = events
    this.ctx = canvas.getContext('2d')!
    canvas.addEventListener('pointermove', (e) => {
      const id = this.hit(e.clientX, e.clientY)
      if (id !== this.hover) { this.hover = id; canvas.style.cursor = id ? 'pointer' : 'default' }
    })
    canvas.addEventListener('pointerleave', () => { this.hover = null })
    canvas.addEventListener('click', (e) => {
      const id = this.hit(e.clientX, e.clientY)
      const node = id && this.graph.nodes.find((n) => n.id === id)
      if (node) this.events.onSelect(node, e.clientX, e.clientY)
    })
  }

  get isShown() { return this.shown }
  get size() { return this.graph.nodes.length }

  setGraph(graph: MemoryGraph) {
    this.graph = graph
    this.pos = layoutGraph(graph.nodes, graph.links)
    this.degree = new Map()
    for (const l of graph.links) {
      this.degree.set(l.source, (this.degree.get(l.source) ?? 0) + 1)
      this.degree.set(l.target, (this.degree.get(l.target) ?? 0) + 1)
    }
  }

  /** Draw nothing while the main interface is closed. */
  setPaused(on: boolean) {
    this.paused = on
    cancelAnimationFrame(this.raf)
    this.raf = on ? 0 : requestAnimationFrame(this.frame)
  }

  /** Light up notes HANIEL just recalled or saved. */
  light(ids: string[]) {
    const now = performance.now()
    for (const id of ids) this.glow.set(id, now)
  }

  show(on: boolean) {
    this.shown = on
    this.canvas.style.pointerEvents = on ? 'auto' : 'none'
    if (!this.raf && !this.paused) this.raf = requestAnimationFrame(this.frame)
  }

  private radius() {
    const { R } = this.center()
    return Math.min(innerWidth * 0.44, innerHeight * 0.4, R * 2.6)
  }

  private screen(id: string): Pos | null {
    const p = this.pos.get(id)
    if (!p) return null
    const { cx, cy } = this.center()
    const r = this.radius()
    return { x: cx + p.x * r, y: cy + p.y * r }
  }

  private hit(x: number, y: number): string | null {
    let best: string | null = null
    let bestD = 18
    for (const n of this.graph.nodes) {
      const s = this.screen(n.id)
      if (!s) continue
      const d = Math.hypot(s.x - x, s.y - y)
      if (d < bestD) { bestD = d; best = n.id }
    }
    return best
  }

  private frame = (t: number) => {
    this.raf = 0
    const dpr = Math.min(devicePixelRatio || 1, 2)
    const w = innerWidth, h = innerHeight
    if (this.canvas.width !== Math.round(w * dpr)) { this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr) }
    const c = this.ctx
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, w, h)
    this.fade += ((this.shown ? 1 : 0) - this.fade) * 0.12
    const now = performance.now()
    for (const [id, at] of this.glow) if (now - at > 6000) this.glow.delete(id)
    const lit = (id: string) => { const at = this.glow.get(id); return at === undefined ? 0 : Math.max(0, 1 - (now - at) / 6000) }

    // while hidden, only recalled notes flash briefly over the core
    const base = this.fade
    if (base < 0.01 && !this.glow.size) {
      if (this.shown) this.raf = requestAnimationFrame(this.frame)
      return
    }

    const { cx, cy } = this.center()
    if (base > 0.01) {
      const veil = c.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.7)
      veil.addColorStop(0, `rgba(10, 4, 0, ${0.55 * base})`)
      veil.addColorStop(1, `rgba(0, 0, 0, ${0.8 * base})`)
      c.fillStyle = veil
      c.fillRect(0, 0, w, h)
    }

    c.lineWidth = 1
    for (const l of this.graph.links) {
      const a = this.screen(l.source), b = this.screen(l.target)
      if (!a || !b) continue
      const g = Math.max(lit(l.source), lit(l.target))
      const alpha = base * (this.hover && (l.source === this.hover || l.target === this.hover) ? 0.75 : 0.22) + g * 0.7
      if (alpha < 0.01) continue
      c.strokeStyle = `rgba(255, 196, 92, ${alpha})`
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke()
    }

    c.textAlign = 'center'
    for (const n of this.graph.nodes) {
      const s = this.screen(n.id)
      if (!s) continue
      const g = lit(n.id)
      const alpha = Math.max(base, g)
      if (alpha < 0.01) continue
      const twinkle = 0.85 + 0.15 * Math.sin(t / 700 + hash(n.id) * 20)
      const mem = n.kind === 'memory'
      const size = (mem ? 3.2 : 2.4) + Math.min(this.degree.get(n.id) ?? 0, 8) * 0.45 + g * 4
      const hov = this.hover === n.id
      const halo = c.createRadialGradient(s.x, s.y, 0, s.x, s.y, size * (hov ? 6 : 4.5))
      const col = mem ? '255, 214, 120' : '255, 158, 60'
      halo.addColorStop(0, `rgba(${col}, ${0.55 * alpha * twinkle + g * 0.4})`)
      halo.addColorStop(1, `rgba(${col}, 0)`)
      c.fillStyle = halo
      c.beginPath(); c.arc(s.x, s.y, size * (hov ? 6 : 4.5), 0, Math.PI * 2); c.fill()
      c.fillStyle = mem ? `rgba(255, 246, 214, ${alpha})` : `rgba(255, 196, 110, ${alpha * 0.9})`
      c.beginPath(); c.arc(s.x, s.y, size * 0.55, 0, Math.PI * 2); c.fill()
      if (hov || g > 0.05 || (base > 0.5 && (this.graph.nodes.length <= 24 || mem))) {
        c.font = `${hov ? 13 : 11}px "Noto Sans JP", ui-monospace, monospace`
        c.fillStyle = `rgba(255, 220, 150, ${Math.min(1, alpha * (hov || g > 0.05 ? 1 : 0.6))})`
        c.fillText(n.title.length > 28 ? n.title.slice(0, 27) + '…' : n.title, s.x, s.y - size * 2 - 6)
      }
    }
    this.raf = requestAnimationFrame(this.frame)
  }
}
