import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import App from './App'

test('shows the HANIEL name', () => {
  render(<App />)
  expect(screen.getAllByText('HANIEL').length).toBeGreaterThan(0)
})
