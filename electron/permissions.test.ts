// @vitest-environment node
import { expect, test } from 'vitest'
import { sameOrigin } from './permissions.ts'

const ORIGIN = 'http://127.0.0.1:5199'

test('our page counts as our origin however Chromium writes it', () => {
  expect(sameOrigin('http://127.0.0.1:5199', ORIGIN)).toBe(true)
  expect(sameOrigin('http://127.0.0.1:5199/', ORIGIN)).toBe(true)
  expect(sameOrigin('http://127.0.0.1:5199/index.html?x=1', ORIGIN)).toBe(true)
})

test('anything else is refused', () => {
  expect(sameOrigin('http://localhost:5199', ORIGIN)).toBe(false)
  expect(sameOrigin('http://127.0.0.1:5200/', ORIGIN)).toBe(false)
  expect(sameOrigin('https://evil.example/', ORIGIN)).toBe(false)
  expect(sameOrigin('', ORIGIN)).toBe(false)
  expect(sameOrigin('not a url', ORIGIN)).toBe(false)
})
