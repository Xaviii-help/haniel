// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Ambient, type View } from './ambient.ts'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

function setup(over: Partial<{ idleOrb: 'hide' | 'show'; showBubble: boolean; bubbleSeconds: number }> = {}) {
  const s = { idleOrb: 'hide' as 'hide' | 'show', showBubble: true, bubbleSeconds: 8, ...over }
  const seen = { visible: false, view: null as View | null }
  const a = new Ambient({ show: () => { seen.visible = true }, hide: () => { seen.visible = false }, render: (v) => { seen.view = v } }, () => s)
  a.start()
  return { a, seen }
}

test('hidden at rest; appears for a whole question and answer, then goes away', () => {
  const { a, seen } = setup()
  expect(seen.visible).toBe(false)
  a.state('listening')
  expect(seen.visible).toBe(true)
  expect(seen.view!.state).toBe('listening')
  a.state('idle'); a.state('thinking') // the gap between steps must not make it blink
  a.say('heard', 'what is 2 plus 2')
  vi.advanceTimersByTime(60000)
  expect(seen.visible).toBe(true)
  a.say('answer', 'Four.')
  a.state('responding'); a.state('speaking')
  vi.advanceTimersByTime(60000)
  expect(seen.view!.bubble).toEqual({ kind: 'answer', text: 'Four.' }) // stays while speaking
  a.state('idle')
  vi.advanceTimersByTime(7900)
  expect(seen.view!.bubble).not.toBeNull()
  vi.advanceTimersByTime(1500)
  expect(seen.view!.bubble).toBeNull()
  expect(seen.visible).toBe(false)
})

test('idleOrb "show" keeps a calm orb on screen', () => {
  const { a, seen } = setup({ idleOrb: 'show' })
  expect(seen.visible).toBe(true)
  a.state('speaking'); a.state('idle')
  vi.advanceTimersByTime(60000)
  expect(seen.visible).toBe(true)
  expect(seen.view).toEqual({ state: 'idle', bubble: null })
})

test('errors show even with the answer bubble switched off, then clear', () => {
  const { a, seen } = setup({ showBubble: false })
  a.state('thinking'); a.say('answer', 'Four.')
  expect(seen.view!.bubble).toBeNull()
  a.say('error', 'Microphone unavailable.')
  expect(seen.view!.state).toBe('error') // at once, not only after HANIEL settles
  a.state('responding'); a.state('idle')
  expect(seen.view).toEqual({ state: 'error', bubble: { kind: 'error', text: 'Microphone unavailable.' } })
  vi.advanceTimersByTime(10000)
  expect(seen.visible).toBe(false)
  a.state('listening')
  expect(seen.view!.state).toBe('listening')
})

test('a new question clears the old bubble', () => {
  const { a, seen } = setup()
  a.say('answer', 'Four.'); a.state('listening')
  expect(seen.view!.bubble).toBeNull()
})

test('the core steps aside while the main interface is open, and returns if it closes mid-answer', () => {
  const { a, seen } = setup()
  a.state('speaking')
  a.gui(true)
  expect(seen.visible).toBe(false)
  a.state('thinking')
  expect(seen.visible).toBe(false)
  a.gui(false)
  expect(seen.visible).toBe(true)
  a.state('idle')
  vi.advanceTimersByTime(10000)
  expect(seen.visible).toBe(false)
})

test('the core says so for as long as a picture of the screen is in use', () => {
  const { a, seen } = setup()
  a.screen(true)
  expect(seen.visible).toBe(true)
  a.state('listening'); a.state('idle'); a.state('thinking')
  expect(seen.view!.screen).toBe(true)
  a.screen(false); a.state('speaking')
  expect(seen.view!.screen).toBeFalsy()
})

test('agents at work travel with the view and disappear when they are done', () => {
  const { a, seen } = setup()
  a.state('processing'); a.agents(['WORKING', 'WAITING'])
  expect(seen.view!.agents).toEqual(['WORKING', 'WAITING'])
  a.agents([])
  expect(seen.view!.agents).toBeUndefined()
})
