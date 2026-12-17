import { describe, expect, test } from 'vitest'
import { buildHistory, loadLog, LOG_KEY, makeEntry, saveLog, type LogEntry } from './conversation'

describe('buildHistory', () => {
  test('skips notices and maps kinds to roles', () => {
    const log = [makeEntry('user', 'a'), makeEntry('notice', 'n'), makeEntry('answer', 'b')]
    expect(buildHistory(log, 'c')).toEqual([
      { role: 'user', content: 'a' },
      { role: 'assistant', content: 'b' },
      { role: 'user', content: 'c' },
    ])
  })

  test('keeps only the last 10 exchanges plus the new message', () => {
    const log: LogEntry[] = []
    for (let i = 1; i <= 15; i++) {
      log.push(makeEntry('user', `q${i}`), makeEntry('answer', `a${i}`))
    }
    const history = buildHistory(log, 'new')
    expect(history).toHaveLength(21)
    expect(history[0]).toEqual({ role: 'user', content: 'q6' })
    expect(history[20]).toEqual({ role: 'user', content: 'new' })
  })
})

describe('loadLog', () => {
  test.each([[null], ['{bad'], ['{"a":1}']])('returns [] for stored value %s', (stored) => {
    if (stored !== null) localStorage.setItem(LOG_KEY, stored)
    expect(loadLog()).toEqual([])
  })

  test('drops entries without id, kind or text', () => {
    const good = makeEntry('user', 'hi')
    localStorage.setItem(LOG_KEY, JSON.stringify([good, { id: 'x' }, { kind: 'user', text: 'y' }, null]))
    expect(loadLog()).toEqual([good])
  })

  test('does not persist transient notices', () => {
    const a = makeEntry('user', 'hi')
    saveLog([makeEntry('notice', 'Connection to HANIEL established.', { transient: true }), a])
    expect(loadLog()).toEqual([a])
  })

  test('round-trips through saveLog without pending entries', () => {
    const a = makeEntry('user', 'hi')
    const pending = makeEntry('notice', 'Analysing…', { pending: true })
    const b = makeEntry('answer', 'hello', { label: 'Research Report' })
    saveLog([a, pending, b])
    expect(loadLog()).toEqual([a, b])
  })
})
