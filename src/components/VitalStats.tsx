import type { Vitals } from '../lib/api'

const DASH = '—'
const fmt = (v: number | null | undefined, f: (n: number) => string) => (v == null ? DASH : f(v))

export function VitalStats({ vitals }: { vitals: Vitals | null }) {
  const gpu = vitals?.gpuAvgPct ?? null
  const rows = [
    { label: 'GPU load (avg)', value: fmt(gpu, (n) => `${n.toFixed(1)}%`), bar: gpu },
    { label: 'Power', value: fmt(vitals?.powerW, (n) => `${n.toFixed(1)} W`) },
    { label: 'Speed', value: fmt(vitals?.tokPerSec, (n) => `${n.toFixed(1)} tok/s`) },
    { label: 'Tokens', value: fmt(vitals?.totalTokens, (n) => n.toLocaleString('en-US')) },
    {
      label: 'Saved vs cloud',
      value: fmt(vitals?.savedUsd, (n) => `$${n.toFixed(2)}${vitals?.savedVs ? ` vs ${vitals.savedVs}` : ''}`),
    },
  ]

  return (
    <section className="frame panel vitals">
      <h2 className="section-title">《 Vital Stats 》</h2>
      <dl className="stat-list">
        {rows.map((r) => (
          <div key={r.label} className="stat">
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
            {r.bar != null && (
              <div className="bar" aria-hidden="true">
                <div className="bar-fill" style={{ width: `${Math.min(100, Math.max(0, r.bar))}%` }} />
              </div>
            )}
          </div>
        ))}
      </dl>
    </section>
  )
}
