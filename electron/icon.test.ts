// @vitest-environment node
import { inflateSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { orbPng } from './icon.ts'

test('the orb icon is a valid PNG of the requested size, transparent at the corners and bright gold in the middle', () => {
  const png = orbPng(32)
  expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  expect(png.readUInt32BE(16)).toBe(32) // width
  expect(png.readUInt32BE(20)).toBe(32) // height
  const idat = png.indexOf('IDAT')
  const len = png.readUInt32BE(idat - 4)
  const raw = inflateSync(png.subarray(idat + 4, idat + 4 + len))
  const px = (x: number, y: number) => raw.subarray(y * (32 * 4 + 1) + 1 + x * 4, y * (32 * 4 + 1) + 1 + x * 4 + 4)
  expect(px(0, 0)[3]).toBe(0) // corner fully transparent
  const c = px(16, 16)
  expect(c[3]).toBeGreaterThan(200)
  expect(c[0]).toBeGreaterThan(c[2]) // warm: more red than blue
})

import { orbIco } from './icon.ts'

test('the Windows icon wraps the orb PNG in an .ico container', () => {
  const ico = orbIco(256)
  expect(ico.readUInt16LE(0)).toBe(0) // reserved
  expect(ico.readUInt16LE(2)).toBe(1) // type: icon
  expect(ico.readUInt16LE(4)).toBe(1) // one image
  expect(ico[6]).toBe(0) // 256 px is stored as 0
  const size = ico.readUInt32LE(14)
  const offset = ico.readUInt32LE(18)
  expect(offset).toBe(22)
  expect([...ico.subarray(offset, offset + 4)]).toEqual([137, 80, 78, 71])
  expect(ico.length).toBe(offset + size)
})
