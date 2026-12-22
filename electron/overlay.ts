// Where the floating core sits: a small transparent window with the orb in one corner of it and
// room for the text bubble on the side that faces the middle of the screen.
export interface Point { x: number; y: number }
export interface Rect extends Point { width: number; height: number }
export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
export interface Placement { bounds: Rect; center: Point; h: 'left' | 'right'; v: 'top' | 'bottom' }

/** `inset`: distance from the orb's centre to the two window edges it sits against. */
export const OVERLAY = { width: 390, height: 250, inset: 64, margin: 8, hitRadius: 42 }

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

export function placeOverlay(saved: Point | null, corner: Corner, area: Rect): Placement {
  const { width, height, inset, margin } = OVERLAY
  const [cv, ch] = corner.split('-') as ['top' | 'bottom', 'left' | 'right']
  const reach = inset + margin
  const want = saved ?? {
    x: ch === 'left' ? area.x + reach : area.x + area.width - reach,
    y: cv === 'top' ? area.y + reach : area.y + area.height - reach,
  }
  const center = {
    x: Math.round(clamp(want.x, area.x + inset, area.x + area.width - inset)),
    y: Math.round(clamp(want.y, area.y + inset, area.y + area.height - inset)),
  }
  const h = center.x < area.x + area.width / 2 ? 'left' : 'right'
  const v = center.y < area.y + area.height / 2 ? 'top' : 'bottom'
  return {
    center, h, v,
    bounds: { x: h === 'left' ? center.x - inset : center.x + inset - width, y: v === 'top' ? center.y - inset : center.y + inset - height, width, height },
  }
}

export function overOrb(cursor: Point, center: Point): boolean {
  return Math.hypot(cursor.x - center.x, cursor.y - center.y) <= OVERLAY.hitRadius
}
