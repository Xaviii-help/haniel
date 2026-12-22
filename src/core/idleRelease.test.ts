import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { IdleRelease } from './idleRelease'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

test('releases once, 30 seconds after the last activity', () => {
  const release = vi.fn()
  const r = new IdleRelease(30, () => false, release)
  vi.advanceTimersByTime(100000)
  expect(release).not.toHaveBeenCalled() // nothing was used yet
  r.touch(); vi.advanceTimersByTime(20000)
  r.touch(); vi.advanceTimersByTime(29000)
  expect(release).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1000)
  expect(release).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(100000)
  expect(release).toHaveBeenCalledTimes(1)
})

test('never releases while HANIEL is in use, however long that takes', () => {
  let busy = true
  const release = vi.fn()
  const r = new IdleRelease(30, () => busy, release)
  r.touch(); vi.advanceTimersByTime(95000)
  expect(release).not.toHaveBeenCalled()
  busy = false; r.touch(); vi.advanceTimersByTime(30000)
  expect(release).toHaveBeenCalledTimes(1)
})
