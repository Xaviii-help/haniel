import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

// jsdom has no layout, so scrolling is a no-op here
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {}
