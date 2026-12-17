import { useEffect, useState } from 'react'
import { fetchVitals, type Vitals } from '../lib/api'

const POLL_MS = 5000

export function useVitals(enabled: boolean): Vitals | null {
  const [vitals, setVitals] = useState<Vitals | null>(null)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const load = () => fetchVitals().then((v) => { if (!cancelled) setVitals(v) })
    load()
    const id = setInterval(load, POLL_MS)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [enabled])

  return vitals
}
