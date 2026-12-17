import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as api from '../lib/api'
import { useServerStatus } from './useServerStatus'

vi.mock('../lib/api', () => ({ checkHealth: vi.fn(), fetchInfo: vi.fn() }))
const health = vi.mocked(api.checkHealth)
const info = vi.mocked(api.fetchInfo)
const INFO = { model: 'qwen3.5:9b', agent: 'orchestrator', engine: 'multi' }

beforeEach(() => {
  vi.useFakeTimers()
  info.mockResolvedValue(INFO)
})
afterEach(() => {
  vi.useRealTimers()
  health.mockReset()
  info.mockReset()
})

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

test('starts awakening and comes online without a remount', async () => {
  health.mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValue(true)
  const { result } = renderHook(() => useServerStatus())
  await flush()
  expect(result.current.connection).toBe('awakening')
  await tick(3000)
  expect(result.current.connection).toBe('awakening')
  await tick(3000)
  expect(result.current.connection).toBe('online')
  expect(result.current.info).toEqual(INFO)
  expect(result.current.justConnected).toBe(true)
  expect(info).toHaveBeenCalledTimes(1)
})

test('goes offline after 5 failures, keeps polling, and recovers', async () => {
  health.mockResolvedValue(false)
  const { result } = renderHook(() => useServerStatus())
  await flush()
  await tick(3000 * 4)
  expect(result.current.connection).toBe('offline')
  health.mockResolvedValue(true)
  await tick(3000)
  expect(result.current.connection).toBe('online')
})
