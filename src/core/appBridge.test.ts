import { afterEach, expect, test, vi } from 'vitest'
import { appBridge, watchVisibility } from './appBridge'

afterEach(() => { delete (window as { haniel?: unknown }).haniel })

test('in a browser there is no app bridge', () => {
  expect(appBridge()).toBeNull()
})

test('inside the desktop app the bridge is found', () => {
  const bridge = { isApp: true, hide: vi.fn(), onShown: vi.fn(), onHidden: vi.fn() }
  ;(window as { haniel?: unknown }).haniel = bridge
  expect(appBridge()).toBe(bridge)
})

test('hidden and shown are reported once each from the page visibility, and again from the app', () => {
  let shownCb = () => {}
  let hiddenCb = () => {}
  ;(window as { haniel?: unknown }).haniel = {
    isApp: true, hide: vi.fn(),
    onShown: (cb: () => void) => { shownCb = cb },
    onHidden: (cb: () => void) => { hiddenCb = cb },
  }
  const events: string[] = []
  const stop = watchVisibility({ hidden: () => events.push('hidden'), shown: () => events.push('shown') })

  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
  document.dispatchEvent(new Event('visibilitychange'))
  hiddenCb() // the app reports the same change: not counted twice
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
  document.dispatchEvent(new Event('visibilitychange'))
  shownCb()
  expect(events).toEqual(['hidden', 'shown'])

  stop()
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
  document.dispatchEvent(new Event('visibilitychange'))
  expect(events).toEqual(['hidden', 'shown'])
})
