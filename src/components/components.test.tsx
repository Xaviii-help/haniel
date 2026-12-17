import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { makeEntry } from '../lib/conversation'
import { Dialogue } from './Dialogue'
import { Header } from './Header'
import { InputBar } from './InputBar'
import { SkillsPanel } from './SkillsPanel'
import { VitalStats } from './VitalStats'

describe('Header', () => {
  test('shows identity, model and connection state', () => {
    const { rerender } = render(<Header connection="awakening" model={null} />)
    expect(screen.getAllByText('HANIEL')).toHaveLength(2)
    for (const t of ['Manas (Local AI)', 'Special S', 'Awakening…']) {
      expect(screen.getByText(t)).toBeInTheDocument()
    }
    rerender(<Header connection="online" model="qwen3.5:9b" />)
    expect(screen.getByText('qwen3.5:9b')).toBeInTheDocument()
    expect(screen.getByText('Online')).toBeInTheDocument()
    rerender(<Header connection="offline" model="qwen3.5:9b" />)
    expect(screen.getByText('Offline')).toBeInTheDocument()
  })
})

describe('SkillsPanel', () => {
  test('lists the skills and reveals ultimate skill traits', async () => {
    render(<SkillsPanel deepResearch={false} onToggleDeepResearch={() => {}} />)
    expect(screen.getByText('Web Search')).toBeInTheDocument()
    expect(screen.getByText('Equipped')).toBeInTheDocument()
    expect(screen.getByText('Voice')).toBeInTheDocument()
    expect(screen.getByText('Sealed')).toBeInTheDocument()
    expect(screen.queryByText('Perception')).not.toBeInTheDocument()
    await userEvent.click(screen.getByText('Haniel, Lord of Glory'))
    for (const t of ['Balance', 'Protection', 'Perception', 'Recovery']) expect(screen.getByText(t)).toBeInTheDocument()
    await userEvent.click(screen.getByText('Michael, Lord of Justice'))
    for (const t of ['Justice', 'Decisiveness', 'Command', 'Guardian']) expect(screen.getByText(t)).toBeInTheDocument()
  })

  test('deep research is a switch that reports toggles', async () => {
    const onToggle = vi.fn()
    render(<SkillsPanel deepResearch={true} onToggleDeepResearch={onToggle} />)
    const sw = screen.getByRole('switch', { name: /deep research/i })
    expect(sw).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(sw)
    expect(onToggle).toHaveBeenCalledOnce()
  })
})

describe('VitalStats', () => {
  test('shows dashes before data', () => {
    render(<VitalStats vitals={null} />)
    expect(screen.getByText('GPU load (avg)')).toBeInTheDocument()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4)
  })

  test('formats values', () => {
    render(
      <VitalStats vitals={{ gpuAvgPct: 29.88, powerW: 6.14, tokPerSec: 11.31, totalTokens: 7525, savedUsd: 0.2, savedVs: 'X' }} />,
    )
    for (const t of ['29.9%', '6.1 W', '11.3 tok/s', '7,525', '$0.20 vs X']) expect(screen.getByText(t)).toBeInTheDocument()
  })
})

describe('Dialogue', () => {
  test('renders notice, answer and research boxes', () => {
    const log = [
      makeEntry('user', 'hi'),
      makeEntry('notice', 'Skill [web_search] activated…'),
      makeEntry('answer', 'Hello **Master**'),
      makeEntry('answer', 'Report body', { label: 'Research Report' }),
      makeEntry('notice', 'Request failed: 500', { tone: 'error' }),
    ]
    render(<Dialogue log={log} elapsed={0} onClear={() => {}} />)
    expect(screen.getByText('hi')).toBeInTheDocument()
    expect(screen.getAllByText('《Notice》')).toHaveLength(2)
    expect(screen.getByText('《Answer》')).toBeInTheDocument()
    expect(screen.getByText('《Research Report》')).toBeInTheDocument()
    expect(screen.getByText('Master').tagName).toBe('STRONG')
    expect(screen.getByText('Request failed: 500').closest('.box')).toHaveClass('error')
  })

  test('pending notice shows elapsed seconds', () => {
    render(<Dialogue log={[makeEntry('notice', 'Analysing…', { pending: true })]} elapsed={12} onClear={() => {}} />)
    expect(screen.getByText('Analysing… 12s')).toBeInTheDocument()
  })

  test('markdown code and links render safely, long words wrap', () => {
    const long = 'x'.repeat(5000)
    const log = [makeEntry('answer', '```\ncode here\n```\n\n[site](https://example.com)\n\n' + long)]
    render(<Dialogue log={log} elapsed={0} onClear={() => {}} />)
    expect(screen.getByText('code here').closest('code')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'site' })
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noreferrer')
    expect(screen.getByText(long).closest('.box-body')).toHaveClass('wrap-anywhere')
  })

  test('markdown images are never loaded; alt text is shown instead', () => {
    const log = [makeEntry('answer', 'look ![secret chart](https://evil.example/x.png?d=chat)')]
    const { container } = render(<Dialogue log={log} elapsed={0} onClear={() => {}} />)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('[image: secret chart]')).toBeInTheDocument()
  })

  test('clear log button calls onClear', async () => {
    const onClear = vi.fn()
    const { rerender } = render(<Dialogue log={[]} elapsed={0} onClear={onClear} />)
    expect(screen.getByRole('button', { name: 'Clear log' })).toBeDisabled()
    rerender(<Dialogue log={[makeEntry('user', 'hi')]} elapsed={0} onClear={onClear} />)
    await userEvent.click(screen.getByRole('button', { name: 'Clear log' }))
    expect(onClear).toHaveBeenCalledOnce()
  })
})

describe('InputBar', () => {
  test('Enter sends trimmed text and clears; Shift+Enter adds a line', async () => {
    const onSend = vi.fn()
    render(<InputBar disabled={false} onSend={onSend} />)
    const box = screen.getByPlaceholderText('Speak, Master…')
    await userEvent.type(box, 'line one{Shift>}{Enter}{/Shift}line two')
    expect(box).toHaveValue('line one\nline two')
    await userEvent.type(box, '  {Enter}')
    expect(onSend).toHaveBeenCalledWith('line one\nline two')
    expect(box).toHaveValue('')
  })

  test('disabled blocks typing and sending', () => {
    render(<InputBar disabled={true} onSend={() => {}} />)
    expect(screen.getByPlaceholderText('Speak, Master…')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })
})
