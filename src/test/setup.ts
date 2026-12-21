import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// server-side tests (vault) run without a browser; only browser tests need the rest
const browser = typeof window !== 'undefined'

afterEach(() => {
  if (!browser) return
  cleanup()
  localStorage.clear()
})

// jsdom has no layout, so scrolling is a no-op here
if (browser && !Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {}
