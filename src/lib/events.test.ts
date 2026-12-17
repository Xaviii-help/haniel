import { expect, test } from 'vitest'
import { noticeForEvent } from './events'

const ev = (type: string, data: Record<string, unknown> = {}) => ({ type, timestamp: 1, data })

test('tool start becomes an activation notice', () => {
  expect(noticeForEvent(ev('tool_call_start', { tool: 'web_search' }))).toBe('Skill [web_search] activated…')
})

test('tool end becomes a completion notice', () => {
  expect(noticeForEvent(ev('tool_call_end', { tool: 'web_search' }))).toBe('Skill [web_search] complete.')
})

test('other events and tool events without a name give no notice', () => {
  expect(noticeForEvent(ev('inference_start', { model: 'm' }))).toBeNull()
  expect(noticeForEvent(ev('tool_call_start'))).toBeNull()
})
