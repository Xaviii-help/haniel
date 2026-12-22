import { expect, test } from 'vitest'
import { bubbleText } from './bubble'

test('short text is shown as is, without markdown marks', () => {
  expect(bubbleText('That is **900**.')).toBe('That is 900.')
})

test('long text is cut at a word with an ellipsis', () => {
  const t = bubbleText('word '.repeat(200))
  expect(t.length).toBeLessThanOrEqual(261)
  expect(t.endsWith('word…')).toBe(true)
})
