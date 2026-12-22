// @vitest-environment node
import { expect, test } from 'vitest'
import { OVERLAY, placeOverlay } from './overlay.ts'

const area = { x: 0, y: 0, width: 1920, height: 1040 }
const inside = (b: { x: number; y: number; width: number; height: number }) =>
  b.x >= area.x && b.y >= area.y && b.x + b.width <= area.x + area.width && b.y + b.height <= area.y + area.height

test('each corner puts the orb there, with the bubble growing toward the middle of the screen', () => {
  const br = placeOverlay(null, 'bottom-right', area)
  expect([br.h, br.v]).toEqual(['right', 'bottom'])
  expect(br.center.x).toBeGreaterThan(1750)
  expect(br.center.y).toBeGreaterThan(900)
  const tl = placeOverlay(null, 'top-left', area)
  expect([tl.h, tl.v]).toEqual(['left', 'top'])
  for (const c of ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const) expect(inside(placeOverlay(null, c, area).bounds)).toBe(true)
})

test('a dragged position is kept, and pulled back on screen when it no longer fits', () => {
  const p = placeOverlay({ x: 500, y: 300 }, 'bottom-right', area)
  expect(p.center).toEqual({ x: 500, y: 300 })
  expect([p.h, p.v]).toEqual(['left', 'top'])
  const off = placeOverlay({ x: 9000, y: -50 }, 'bottom-right', area)
  expect(inside(off.bounds)).toBe(true)
  expect(off.bounds.width).toBe(OVERLAY.width)
})
