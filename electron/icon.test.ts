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

import { trayLook } from './icon.ts'

function pixel(png: Buffer, size: number, x: number, y: number) {
  const idat = png.indexOf('IDAT')
  const raw = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)))
  const at = y * (size * 4 + 1) + 1 + x * 4
  return [...raw.subarray(at, at + 4)]
}

test('while listening the tray orb carries a red recording dot in its lower-right corner', () => {
  const plain = pixel(orbPng(32), 32, 26, 26)
  const rec = pixel(orbPng(32, 'listening'), 32, 26, 26)
  expect(rec[0]).toBeGreaterThan(200) // red
  expect(rec[1]).toBeLessThan(90)
  expect(rec[3]).toBe(255)
  expect(rec).not.toEqual(plain)
})

test('page states map to a tray look and tooltip; anything unknown is ignored', () => {
  expect(trayLook('listening')).toMatchObject({ look: 'listening', tip: 'HANIEL · listening' })
  expect(trayLook('thinking')).toMatchObject({ look: 'busy', tip: 'HANIEL · thinking' })
  expect(trayLook('processing')).toMatchObject({ look: 'busy', tip: 'HANIEL · working' })
  expect(trayLook('speaking')).toMatchObject({ look: 'busy', tip: 'HANIEL · speaking' })
  expect(trayLook('idle')).toMatchObject({ look: 'idle', tip: 'HANIEL' })
  expect(trayLook('responding')).toMatchObject({ look: 'idle', tip: 'HANIEL' })
  expect(trayLook('<script>')).toBeNull()
  expect(trayLook(42)).toBeNull()
})

test('the hidden window stays fully awake only while HANIEL is active, so hidden recording and speech work', () => {
  expect(trayLook('listening')!.awake).toBe(true)
  expect(trayLook('thinking')!.awake).toBe(true)
  expect(trayLook('speaking')!.awake).toBe(true)
  expect(trayLook('idle')!.awake).toBe(false)
  expect(trayLook('responding')!.awake).toBe(false)
})
