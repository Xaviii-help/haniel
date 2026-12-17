import { CONNECTION_LOST, type ChatMessage } from './conversation'
import { readSSE } from './sse'

export interface ServerInfo {
  model: string
  agent: string
  engine: string
}

export interface Vitals {
  gpuAvgPct: number | null
  powerW: number | null
  tokPerSec: number | null
  totalTokens: number | null
  savedUsd: number | null
  savedVs: string | null
}

export type ResearchEvent = { type: string; [k: string]: unknown }

const JSON_HEADERS = { 'Content-Type': 'application/json' }

export async function checkHealth(signal?: AbortSignal): Promise<boolean> {
  try {
    return (await fetch('/health', { signal })).ok
  } catch {
    return false
  }
}

export async function fetchInfo(): Promise<ServerInfo> {
  const res = await fetch('/v1/info')
  if (!res.ok) throw new Error(`Request failed: ${res.status}`)
  return res.json()
}

async function getJson(url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url)
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export async function fetchVitals(): Promise<Vitals> {
  const [stats, energy, savings] = await Promise.all([
    getJson('/v1/telemetry/stats'),
    getJson('/v1/telemetry/energy'),
    getJson('/v1/savings'),
  ])
  const providers = Array.isArray(savings?.per_provider)
    ? (savings.per_provider as Array<{ label?: unknown; total_cost?: unknown }>)
    : []
  const top = providers
    .filter((p) => num(p.total_cost) !== null)
    .sort((a, b) => (b.total_cost as number) - (a.total_cost as number))[0]
  return {
    gpuAvgPct: num(stats?.avg_gpu_utilization_pct),
    tokPerSec: num(stats?.avg_throughput_tok_per_sec),
    totalTokens: num(stats?.total_tokens),
    powerW: num(energy?.avg_power_w),
    savedUsd: top ? (top.total_cost as number) : null,
    savedVs: top && typeof top.label === 'string' ? top.label : null,
  }
}

export async function sendChat(model: string, messages: ChatMessage[], signal?: AbortSignal): Promise<string> {
  const res = await fetch('/v1/chat/completions', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ model, messages, stream: true }),
    signal,
  })
  if (!res.ok || !res.body) throw new Error(`Request failed: ${res.status}`)
  let text = ''
  let finished = false
  for await (const { data } of readSSE(res.body)) {
    if (data === '[DONE]') {
      finished = true
      break
    }
    try {
      const content = JSON.parse(data)?.choices?.[0]?.delta?.content
      if (typeof content === 'string') text += content
    } catch {
      // ignore malformed chunk
    }
  }
  if (!finished) throw new Error(CONNECTION_LOST)
  return text
}

export async function* streamResearch(
  query: string,
  model: string,
  signal?: AbortSignal,
): AsyncGenerator<ResearchEvent> {
  const res = await fetch('/api/research', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ query, model }),
    signal,
  })
  if (!res.ok || !res.body) throw new Error(`Request failed: ${res.status}`)
  for await (const { data } of readSSE(res.body)) {
    if (data === '[DONE]') return
    let ev: ResearchEvent
    try {
      ev = JSON.parse(data)
    } catch {
      continue
    }
    if (!ev || typeof ev.type !== 'string') continue
    yield ev
    if (ev.type === 'done') return
  }
}
