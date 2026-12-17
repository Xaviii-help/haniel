import { avgResponseSeconds } from './format'

export type MemoryStatus = 'online' | 'offline' | 'unknown'

/** Only values the server actually reports; null means "not available". */
export interface SystemInfo {
  model: string | null
  agent: string | null
  avgResponseSeconds: number | null
  sessionSeconds: number | null
  tokens: number | null
  gpuAvgPct: number | null
  powerW: number | null
  tokPerSec: number | null
  memory: MemoryStatus
  memoryNote: string | null
}

type Json = Record<string, unknown>
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

async function get(url: string): Promise<{ status: number; body: Json | null } | null> {
  try {
    const res = await fetch(url)
    let body: Json | null = null
    try {
      body = await res.json()
    } catch {
      body = null
    }
    return { status: res.status, body }
  } catch {
    return null
  }
}

export async function fetchSystemInfo(): Promise<SystemInfo> {
  const [info, stats, energy, savings, memory] = await Promise.all([
    get('/v1/info'),
    get('/v1/telemetry/stats'),
    get('/v1/telemetry/energy'),
    get('/v1/savings'),
    get('/v1/memory/stats'),
  ])
  const ok = (r: typeof info) => (r && r.status < 400 ? r.body : null)
  const i = ok(info), s = ok(stats), e = ok(energy), sv = ok(savings)
  const hours = num(sv?.session_duration_hours)

  let memoryStatus: MemoryStatus = 'unknown'
  let memoryNote: string | null = null
  if (memory) {
    if (memory.status < 400) memoryStatus = 'online'
    else {
      memoryStatus = 'offline'
      memoryNote = str(memory.body?.detail)?.split('.')[0] ?? `HTTP ${memory.status}`
    }
  }

  return {
    model: str(i?.model),
    agent: str(i?.agent),
    avgResponseSeconds: avgResponseSeconds(num(s?.total_latency), num(s?.total_requests)),
    sessionSeconds: hours == null ? null : hours * 3600,
    tokens: num(s?.total_tokens),
    gpuAvgPct: num(s?.avg_gpu_utilization_pct),
    powerW: num(e?.avg_power_w),
    tokPerSec: num(s?.avg_throughput_tok_per_sec),
    memory: memoryStatus,
    memoryNote,
  }
}

/** A quick live check of the server; each line is a real measurement. */
export async function runDiagnostics(): Promise<string[]> {
  const t0 = performance.now()
  let healthy = false
  try {
    healthy = (await fetch('/health')).ok
  } catch {
    healthy = false
  }
  const ms = Math.round(performance.now() - t0)
  if (!healthy) return ['Server: unreachable']
  const lines = [`Server: online (${ms} ms)`]
  const info = await get('/v1/info')
  const model = str(info?.body?.model)
  if (model) lines.push(`Core model: ${model} · agent ${str(info?.body?.agent) ?? 'unknown'}`)
  return lines
}
