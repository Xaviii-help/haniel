import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { makeEntry } from '../lib/conversation'
import { Transcript } from './chatView'

test('an empty conversation invites the user to speak', () => {
  render(<Transcript log={[]} elapsed={0} />)
  expect(screen.getByText('《 Speak, Master. HANIEL is listening. 》')).toBeInTheDocument()
})

test('renders the message, notices, answers and research reports', () => {
  const log = [
    makeEntry('user', 'hi'),
    makeEntry('notice', 'Skill [web_search] activated…'),
    makeEntry('answer', 'Hello **Master**'),
    makeEntry('answer', 'Report body', { label: 'Research Report' }),
    makeEntry('notice', 'Request failed: 500', { tone: 'error' }),
  ]
  render(<Transcript log={log} elapsed={0} />)
  expect(screen.getByText('hi')).toBeInTheDocument()
  expect(screen.getAllByText('《Notice》')).toHaveLength(2)
  expect(screen.getByText('《Answer》')).toBeInTheDocument()
  expect(screen.getByText('《Research Report》')).toBeInTheDocument()
  expect(screen.getByText('Master').tagName).toBe('STRONG')
  expect(screen.getByText('Request failed: 500').closest('.box')).toHaveClass('error')
})

test('the pending notice shows elapsed seconds', () => {
  render(<Transcript log={[makeEntry('notice', 'Analysing…', { pending: true })]} elapsed={12} />)
  expect(screen.getByText('Analysing… 12s')).toBeInTheDocument()
})

test('code and links render safely, long words wrap', () => {
  const long = 'x'.repeat(5000)
  render(<Transcript log={[makeEntry('answer', '```\ncode here\n```\n\n[site](https://example.com)\n\n' + long)]} elapsed={0} />)
  expect(screen.getByText('code here').closest('code')).toBeInTheDocument()
  const link = screen.getByRole('link', { name: 'site' })
  expect(link).toHaveAttribute('target', '_blank')
  expect(link).toHaveAttribute('rel', 'noreferrer')
  expect(screen.getByText(long).closest('.box-body')).toHaveClass('wrap-anywhere')
})

test('images in answers are never loaded; their description is shown instead', () => {
  const { container } = render(<Transcript log={[makeEntry('answer', 'look ![secret chart](https://evil.example/x.png?d=chat)')]} elapsed={0} />)
  expect(container.querySelector('img')).toBeNull()
  expect(screen.getByText('[image: secret chart]')).toBeInTheDocument()
})

test('clearing the chat does not crash in browsers where scrolling returns a promise', () => {
  const original = Element.prototype.scrollIntoView
  Element.prototype.scrollIntoView = (() => Promise.resolve()) as unknown as typeof original
  try {
    const { rerender, unmount } = render(<Transcript log={[makeEntry('user', 'hi')]} elapsed={0} />)
    expect(() => rerender(<Transcript log={[]} elapsed={0} />)).not.toThrow()
    expect(() => unmount()).not.toThrow()
  } finally {
    Element.prototype.scrollIntoView = original
  }
})
