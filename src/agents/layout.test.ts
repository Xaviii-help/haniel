import { expect, test } from 'vitest'
import { placeAgents } from './layout'

test('no agent sits under the chat, on the buttons, off the screen or on another agent', () => {
  for (const [w, h] of [[1536, 826], [1920, 1040], [2560, 1400], [1100, 700]]) {
    const R = Math.min(w * 0.62, h) * 0.3
    const p = placeAgents(6, w / 2, h / 2, R, w)
    p.forEach((a, i) => {
      const where = `${w}x${h} #${i}`
      expect(Math.abs(a.x - w / 2), where).toBeGreaterThanOrEqual(a.y > h * 0.4 ? 350 + 40 : 0) // chat is 700 wide
      expect(a.y, where).toBeGreaterThan(200) // below the buttons at the top right
      expect(a.y, where).toBeLessThan(h - 90)
      expect(a.x > 35 && a.x < w - 35, where).toBe(true)
      for (const b of p.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y), where).toBeGreaterThan(95)
    })
  }
})
