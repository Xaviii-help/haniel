import { DASH, formatDuration, formatSeconds, formatTokens } from './format'
import type { RingId } from './scene'
import type { SystemInfo } from './systemInfo'

const NA = 'unavailable'
const or = (v: string | null | undefined, fallback = NA) => (v == null || v === DASH ? fallback : v)
const pct = (v: number | null) => (v == null ? null : `${v.toFixed(1)}%`)
const watts = (v: number | null) => (v == null ? null : `${v.toFixed(1)} W`)
const speed = (v: number | null) => (v == null ? null : `${v.toFixed(1)} tok/s`)

export interface RingInfo {
  title: string
  jp: string
  lines: string[]
}

export function ringInfo(id: RingId, s: SystemInfo, windowSeconds: number): RingInfo {
  switch (id) {
    case 'analysis':
      return {
        title: 'Analysis Ring', jp: '解析環',
        lines: [
          `Core model: ${or(s.model)}`,
          `Agent: ${or(s.agent)}`,
          `Avg response: ${or(s.avgResponseSeconds == null ? null : formatSeconds(s.avgResponseSeconds))}`,
        ],
      }
    case 'memory':
      return {
        title: 'Memory Ring', jp: '記憶環',
        lines: [`Memory: ${s.memory}`, ...(s.memoryNote ? [s.memoryNote] : [])],
      }
    case 'halo':
      return {
        title: 'Data Halo', jp: '情報環',
        lines: [
          `Tokens processed: ${or(s.tokens == null ? null : formatTokens(s.tokens))}`,
          `Speed: ${or(speed(s.tokPerSec))}`,
          `Power (avg): ${or(watts(s.powerW))}`,
        ],
      }
    case 'dial':
      return {
        title: 'Chronometer', jp: '時計環',
        lines: [`Server session: ${or(formatDuration(s.sessionSeconds))}`, `This window: ${formatDuration(windowSeconds)}`],
      }
  }
}

export function statusRows(s: SystemInfo, coreState: string, operation: string, _windowSeconds: number): [string, string][] {
  return [
    ['CORE STATE', coreState],
    ['ACTIVE MODEL', s.model ?? DASH],
    ['RESPONSE TIME', s.avgResponseSeconds == null ? DASH : `${formatSeconds(s.avgResponseSeconds)} avg`],
    ['SESSION DURATION', formatDuration(s.sessionSeconds)],
    ['TOKEN COUNT', formatTokens(s.tokens)],
    ['MEMORY STATUS', s.memory.toUpperCase()],
    ['CURRENT OPERATION', operation],
    ['GPU LOAD (AVG)', pct(s.gpuAvgPct) ?? DASH],
    ['POWER (AVG)', watts(s.powerW) ?? DASH],
    ['SPEED', speed(s.tokPerSec) ?? DASH],
  ]
}

/** Tooltip text for each word in the name ring (same order as RING_WORDS). */
export const WORD_INFO: { title: string; text: string }[] = [
  { title: 'ハニエル (Haniel)', text: "This assistant's name: the angelic skill of balance, perception and recovery." },
  { title: '栄光之王 (Lord of Glory)', text: "Haniel's title. Turns disadvantages into advantages and heals what is damaged." },
  { title: 'ミカエル (Michael)', text: 'The highest angelic skill. HANIEL borrows its resolve and sense of justice.' },
  { title: '正義之王 (Lord of Justice)', text: "Michael's title: decisive judgement, command, and guarding what it protects." },
]
