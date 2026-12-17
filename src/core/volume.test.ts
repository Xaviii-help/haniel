import { expect, test } from 'vitest'
import { DEFAULT_VOLUMES, parseVolumes, toGain } from './volume'

test('defaults when nothing is saved or the saved data is broken', () => {
  expect(parseVolumes(null)).toEqual(DEFAULT_VOLUMES)
  expect(parseVolumes('not json')).toEqual(DEFAULT_VOLUMES)
  expect(parseVolumes('[1,2]')).toEqual(DEFAULT_VOLUMES)
})

test('keeps saved values, clamps them to 0..1 and fills in missing ones', () => {
  expect(parseVolumes('{"master":0.3,"music":2,"effects":-1,"voice":0.4}')).toEqual({ master: 0.3, music: 1, effects: 0, voice: 0.4 })
  expect(parseVolumes('{"music":0.1}')).toEqual({ ...DEFAULT_VOLUMES, music: 0.1 })
  expect(parseVolumes('{"master":"loud"}')).toEqual(DEFAULT_VOLUMES)
})

test('older saved settings without a voice level get the default voice level', () => {
  expect(parseVolumes('{"master":0.5,"music":0.5,"effects":0.5}').voice).toBe(DEFAULT_VOLUMES.voice)
  expect(DEFAULT_VOLUMES.voice).toBeGreaterThan(0.5)
})

test('slider position maps to a gain that feels even to the ear', () => {
  expect(toGain(0)).toBe(0)
  expect(toGain(1)).toBe(1)
  expect(toGain(0.5)).toBeCloseTo(0.25)
})
