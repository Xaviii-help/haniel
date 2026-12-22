// @vitest-environment node
import { expect, test } from 'vitest'
import { fitSize, looksBlank } from './screenLook.ts'

test('the picture keeps its shape and is never enlarged', () => {
  expect(fitSize(3840, 2160)).toEqual({ width: 1920, height: 1080 })
  expect(fitSize(1366, 768)).toEqual({ width: 1366, height: 768 })
  expect(fitSize(1080, 1920)).toEqual({ width: 1080, height: 1920 })
})

test('an all-black picture (protected video, some games) is noticed; a dark screen with content is not', () => {
  const black = Buffer.alloc(4 * 10000)
  expect(looksBlank(black)).toBe(true)
  const dark = Buffer.alloc(4 * 10000, 30)
  expect(looksBlank(dark)).toBe(false)
  for (let i = 0; i < 4 * 1000; i++) black[i] = 200
  expect(looksBlank(black)).toBe(false)
})
