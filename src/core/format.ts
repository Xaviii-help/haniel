export const DASH = '—'

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return DASH
  const s = Math.max(0, Math.floor(seconds))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`
  const h = Math.floor(m / 60)
  return `${h}h ${String(m % 60).padStart(2, '0')}m`
}

export function avgResponseSeconds(totalLatency: number | null | undefined, requests: number | null | undefined): number | null {
  if (totalLatency == null || !requests || requests <= 0) return null
  return totalLatency / requests
}

export function formatSeconds(v: number | null | undefined): string {
  return v == null ? DASH : `${v.toFixed(1)} s`
}

export function formatTokens(v: number | null | undefined): string {
  return v == null ? DASH : v.toLocaleString('en-US')
}
