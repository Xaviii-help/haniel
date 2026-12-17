import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import App from './App'

vi.mock('./lib/events', async (orig) => ({
  ...(await orig<typeof import('./lib/events')>()),
  connectEvents: () => () => {},
}))
vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('server down')))

test('shows HANIEL awakening with input disabled while the server is down', async () => {
  render(<App />)
  expect(screen.getAllByText('HANIEL').length).toBeGreaterThan(0)
  expect(await screen.findByText('Awakening…')).toBeInTheDocument()
  expect(screen.getByPlaceholderText('Speak, Master…')).toBeDisabled()
})
