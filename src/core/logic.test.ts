import { describe, expect, test } from 'vitest'
import { avgResponseSeconds, formatDuration, formatSeconds, formatTokens } from './format'
import { angleOf, glyphWordAt, ringAt, slotAt } from './geometry'
import { SKILLS } from './skills'
import { approach, STATE_PARAMS, type CoreState } from './states'

describe('states', () => {
  test('energy rises from idle to thinking to processing; responding calms down', () => {
    const e = (s: CoreState) => STATE_PARAMS[s].energy
    expect(e('idle')).toBeLessThan(e('thinking'))
    expect(e('thinking')).toBeLessThan(e('processing'))
    expect(e('responding')).toBeLessThan(e('thinking'))
    expect(STATE_PARAMS.processing.concentration).toBeGreaterThan(STATE_PARAMS.thinking.concentration)
  })

  test('listening is calm and attentive; speaking sits between idle and thinking', () => {
    const e = (s: CoreState) => STATE_PARAMS[s].energy
    expect(e('listening')).toBeGreaterThan(e('idle'))
    expect(e('listening')).toBeLessThan(e('thinking'))
    expect(e('speaking')).toBeGreaterThan(e('idle'))
    expect(e('speaking')).toBeLessThan(e('thinking'))
    expect(STATE_PARAMS.listening.label).toBe('LISTENING')
    expect(STATE_PARAMS.speaking.label).toBe('SPEAKING')
  })

  test('approach eases toward the target without overshooting', () => {
    const v = approach(0, 1, 0.1, 2.5)
    expect(v).toBeGreaterThan(0)
    expect(v).toBeLessThan(1)
    expect(approach(0, 1, 10, 2.5)).toBe(1)
    expect(approach(1, 0, 10, 2.5)).toBe(0)
  })
})

describe('format', () => {
  test('durations', () => {
    expect(formatDuration(null)).toBe('—')
    expect(formatDuration(42)).toBe('42s')
    expect(formatDuration(3 * 60 + 5)).toBe('3m 05s')
    expect(formatDuration(3700)).toBe('1h 01m')
  })
  test('average response time from totals, never divides by zero', () => {
    expect(avgResponseSeconds(119.5, 8)).toBeCloseTo(14.94, 2)
    expect(avgResponseSeconds(10, 0)).toBeNull()
    expect(avgResponseSeconds(null, 3)).toBeNull()
    expect(formatSeconds(14.94)).toBe('14.9 s')
    expect(formatSeconds(null)).toBe('—')
  })
  test('tokens', () => {
    expect(formatTokens(9447)).toBe('9,447')
    expect(formatTokens(null)).toBe('—')
  })
})

describe('geometry', () => {
  const rings = [
    { id: 'analysis', r: 150, band: 8 },
    { id: 'memory', r: 158, band: 8 },
    { id: 'halo', r: 192, band: 10 },
  ]
  test('ringAt finds the closest ring within its band, else null', () => {
    expect(ringAt(400 + 150, 300, 400, 300, rings)).toBe('analysis')
    expect(ringAt(400, 300 - 193, 400, 300, rings)).toBe('halo')
    expect(ringAt(400 + 175, 300, 400, 300, rings)).toBeNull()
    expect(ringAt(400, 300, 400, 300, rings)).toBeNull()
  })

  test('angleOf measures clockwise from the top, 0..2π', () => {
    expect(angleOf(0, -10)).toBeCloseTo(0)
    expect(angleOf(10, 0)).toBeCloseTo(Math.PI / 2)
    expect(angleOf(0, 10)).toBeCloseTo(Math.PI)
    expect(angleOf(-10, 0)).toBeCloseTo((3 * Math.PI) / 2)
  })

  test('slotAt maps a point in the menu annulus to one of n slots', () => {
    // 4 slots, slot 0 centred at the top
    expect(slotAt(400, 300 - 100, 400, 300, 80, 130, 4)).toBe(0)
    expect(slotAt(400 + 100, 300, 400, 300, 80, 130, 4)).toBe(1)
    expect(slotAt(400 - 100, 300, 400, 300, 80, 130, 4)).toBe(3)
    expect(slotAt(400 + 50, 300, 400, 300, 80, 130, 4)).toBe(-1) // inside the hole
    expect(slotAt(400 + 200, 300, 400, 300, 80, 130, 4)).toBe(-1) // outside
  })

  test('glyphWordAt returns the word of the nearest glyph within reach', () => {
    const glyphs = [
      { x: 10, y: 10, word: 0 },
      { x: 30, y: 10, word: 0 },
      { x: 90, y: 10, word: 1 },
    ]
    expect(glyphWordAt(28, 12, glyphs, 14)).toBe(0)
    expect(glyphWordAt(92, 8, glyphs, 14)).toBe(1)
    expect(glyphWordAt(60, 60, glyphs, 14)).toBe(-1)
  })
})

describe('skills', () => {
  test('the seven capabilities each have a symbol, description and honest status', () => {
    expect(SKILLS.map((s) => s.id)).toEqual([
      'analysis', 'retrieval', 'web', 'memory', 'calculation', 'reasoning', 'diagnostics',
    ])
    for (const s of SKILLS) {
      expect(s.symbol).toMatch(/^\p{Script=Han}$/u)
      expect(s.description.length).toBeGreaterThan(10)
      expect(['equipped', 'available', 'sealed']).toContain(s.status)
    }
    expect(SKILLS.find((s) => s.id === 'web')!.status).toBe('equipped')
    expect(SKILLS.find((s) => s.id === 'calculation')!.status).toBe('sealed')
  })
})
