import { describe, expect, test } from 'vitest'
import { splitSentences, toSpeakable } from './speechText'

describe('toSpeakable', () => {
  test('removes markdown so symbols are not read aloud', () => {
    expect(toSpeakable('**Here is my command:** study _first_.')).toBe('Here is my command: study first.')
    expect(toSpeakable('# Plan\n\n- Tidy desk\n- Study 90 min')).toBe('Plan. Tidy desk. Study 90 min.')
    expect(toSpeakable('1. One\n2. Two')).toBe('One. Two.')
  })

  test('reads link text but never the address, and skips bare URLs', () => {
    expect(toSpeakable('See [Python.org](https://python.org) now.')).toBe('See Python.org now.')
    expect(toSpeakable('Source: https://example.com/a?b=1')).toBe('Source: a link.')
  })

  test('summarises code and tables instead of reading them', () => {
    expect(toSpeakable('Run this:\n```ps\nuv sync\n```\nDone.')).toBe('Run this: (code shown on screen.) Done.')
    expect(toSpeakable('| a | b |\n|---|---|\n| 1 | 2 |')).toBe('(table shown on screen.)')
    expect(toSpeakable('Use `uv sync` now.')).toBe('Use uv sync now.')
  })

  test('says the name HANIEL as a word, not letter by letter', () => {
    expect(toSpeakable('I am HANIEL, your assistant.')).toBe('I am Haniel, your assistant.')
    expect(toSpeakable("HANIEL's plan.")).toBe("Haniel's plan.")
    expect(toSpeakable('**HANIEL**')).toBe('Haniel.')
  })

  test('images become their description', () => {
    expect(toSpeakable('![a glowing sphere](x.png)')).toBe('a glowing sphere.')
  })
})

describe('splitSentences', () => {
  test('splits on sentence ends and keeps short sentences together', () => {
    expect(splitSentences('Hello, Master. The plan is ready. Shall I begin?')).toEqual([
      'Hello, Master.', 'The plan is ready. Shall I begin?',
    ])
  })

  test('the first chunk is short so speech starts quickly', () => {
    const chunks = splitSentences('First. ' + 'Second sentence is here. '.repeat(10))
    expect(chunks[0]).toBe('First.')
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(260)
  })

  test('a very long sentence is cut at commas or spaces, never mid-word', () => {
    const long = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ')
    const chunks = splitSentences(long)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.join(' ')).toBe(long)
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(260)
  })

  test('nothing to say gives no chunks', () => {
    expect(splitSentences('   ')).toEqual([])
  })
})
