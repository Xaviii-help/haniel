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

const pageHidden = (v: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => v })
  document.dispatchEvent(new Event('visibilitychange'))
}

test('in a browser, hidden and shown come from the page visibility', () => {
  const events: string[] = []
  const stop = watchVisibility({ hidden: () => events.push('hidden'), shown: () => events.push('shown') })
  pageHidden(true); pageHidden(true); pageHidden(false)
  expect(events).toEqual(['hidden', 'shown'])
  stop()
  pageHidden(true)
  expect(events).toEqual(['hidden', 'shown'])
  pageHidden(false)
})

test('in the app the page starts hidden and only the app says otherwise', () => {
  let shownCb = () => {}
  let hiddenCb = () => {}
  ;(window as { haniel?: unknown }).haniel = {
    isApp: true, hide: vi.fn(),
    onShown: (cb: () => void) => { shownCb = cb },
    onHidden: (cb: () => void) => { hiddenCb = cb },
  }
  const events: string[] = []
  watchVisibility({ hidden: () => events.push('hidden'), shown: () => events.push('shown') })
  pageHidden(true); pageHidden(false) // kept awake for voice: still hidden as far as we care
  hiddenCb()
  expect(events).toEqual([])
  shownCb(); shownCb(); hiddenCb()
  expect(events).toEqual(['shown', 'hidden'])
})
