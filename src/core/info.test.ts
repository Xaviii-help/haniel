import { expect, test } from 'vitest'
import { ringInfo, WORD_INFO, statusRows } from './info'
import type { SystemInfo } from './systemInfo'

const FULL: SystemInfo = {
  model: 'qwen3.5:9b', agent: 'orchestrator', avgResponseSeconds: 14.94, sessionSeconds: 3700, tokens: 9447,
  gpuAvgPct: 28.6, powerW: 33.2, tokPerSec: 10, memory: 'offline', memoryNote: 'Memory backend unavailable',
}
const EMPTY: SystemInfo = {
  model: null, agent: null, avgResponseSeconds: null, sessionSeconds: null, tokens: null,
  gpuAvgPct: null, powerW: null, tokPerSec: null, memory: 'unknown', memoryNote: null,
}

test('each ring has a Japanese title and real values', () => {
  expect(ringInfo('analysis', FULL, 0)).toEqual({
    title: 'Analysis Ring', jp: '解析環',
    lines: ['Core model: qwen3.5:9b', 'Agent: orchestrator', 'Avg response: 14.9 s'],
  })
  expect(ringInfo('memory', FULL, 0).lines).toEqual(['Memory: offline', 'Memory backend unavailable'])
  expect(ringInfo('halo', FULL, 0).lines).toEqual(['Tokens processed: 9,447', 'Speed: 10.0 tok/s', 'Power (avg): 33.2 W'])
  expect(ringInfo('dial', FULL, 125).lines).toEqual(['Server session: 1h 01m', 'This window: 2m 05s'])
})

test('missing values say unavailable instead of inventing numbers', () => {
  expect(ringInfo('analysis', EMPTY, 0).lines).toEqual(['Core model: unavailable', 'Agent: unavailable', 'Avg response: unavailable'])
  expect(ringInfo('memory', EMPTY, 0).lines).toEqual(['Memory: unknown'])
  expect(ringInfo('halo', EMPTY, 0).lines).toEqual(['Tokens processed: unavailable', 'Speed: unavailable', 'Power (avg): unavailable'])
})

test('status panel rows are the requested fields, with honest values', () => {
  const rows = statusRows(FULL, 'THINKING', 'Analysing input', 65)
  expect(rows.map((r) => r[0])).toEqual([
    'CORE STATE', 'ACTIVE MODEL', 'RESPONSE TIME', 'SESSION DURATION', 'TOKEN COUNT', 'MEMORY STATUS',
    'CURRENT OPERATION', 'GPU LOAD (AVG)', 'POWER (AVG)', 'SPEED',
  ])
  expect(Object.fromEntries(rows)).toMatchObject({
    'CORE STATE': 'THINKING', 'ACTIVE MODEL': 'qwen3.5:9b', 'RESPONSE TIME': '14.9 s avg',
    'SESSION DURATION': '1h 01m', 'TOKEN COUNT': '9,447', 'MEMORY STATUS': 'OFFLINE',
    'CURRENT OPERATION': 'Analysing input', 'GPU LOAD (AVG)': '28.6%', 'POWER (AVG)': '33.2 W', SPEED: '10.0 tok/s',
  })
  const empty = Object.fromEntries(statusRows(EMPTY, 'IDLE', 'Standing by', 5))
  expect(empty['ACTIVE MODEL']).toBe('—')
  expect(empty['SESSION DURATION']).toBe('—')
  expect(empty['MEMORY STATUS']).toBe('UNKNOWN')
})

test('every ring word has an explanation', () => {
  expect(WORD_INFO).toHaveLength(4)
  for (const w of WORD_INFO) expect(w.text.length).toBeGreaterThan(20)
  expect(WORD_INFO[0].title).toBe('ハニエル (Haniel)')
})
