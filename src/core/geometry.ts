export interface RingSpec {
  id: string
  /** radius in px */
  r: number
  /** half-width of the clickable band in px */
  band: number
}

/** The ring whose band contains the point, closest first; null if none. */
export function ringAt(x: number, y: number, cx: number, cy: number, rings: RingSpec[]): string | null {
  const d = Math.hypot(x - cx, y - cy)
  let best: RingSpec | null = null
  for (const ring of rings) {
    const off = Math.abs(d - ring.r)
    if (off <= ring.band && (!best || off < Math.abs(d - best.r))) best = ring
  }
  return best ? best.id : null
}

/** Angle of a vector, clockwise from straight up, in [0, 2π). */
export function angleOf(dx: number, dy: number): number {
  const a = Math.atan2(dx, -dy)
  return a < 0 ? a + Math.PI * 2 : a
}

/** Which of `n` equal slots (slot 0 centred at the top, clockwise) a point falls in, within the annulus; -1 otherwise. */
export function slotAt(x: number, y: number, cx: number, cy: number, inner: number, outer: number, n: number): number {
  const d = Math.hypot(x - cx, y - cy)
  if (d < inner || d > outer) return -1
  const step = (Math.PI * 2) / n
  return Math.floor(((angleOf(x - cx, y - cy) + step / 2) % (Math.PI * 2)) / step)
}

export interface GlyphPos {
  x: number
  y: number
  /** index of the word this glyph belongs to; -1 for separators */
  word: number
}

/** Word index of the nearest glyph within `reach` px, or -1. */
export function glyphWordAt(x: number, y: number, glyphs: GlyphPos[], reach: number): number {
  let best = -1
  let bestD = reach
  for (const g of glyphs) {
    const d = Math.hypot(g.x - x, g.y - y)
    if (d <= bestD) {
      bestD = d
      best = g.word
    }
  }
  return best
}
