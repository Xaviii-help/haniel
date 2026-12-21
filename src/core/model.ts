// The language model's place in graphics memory: warm it up early, report it, release it for games.

export interface ModelStatus {
  loaded: boolean
  /** graphics memory it holds, in GB */
  vramGb: number
  /** share of the model on the graphics card (the rest runs on the slower processor) */
  gpuPct: number
}

/** What Ollama has loaded right now; null when Ollama can't be reached. */
export async function modelStatus(model: string): Promise<ModelStatus | null> {
  try {
    const res = await fetch('/ollama/api/ps', { cache: 'no-store' })
    if (!res.ok) return null
    const body = await res.json()
    const m = (body?.models ?? []).find((x: { name?: string }) => x?.name === model)
    if (!m) return { loaded: false, vramGb: 0, gpuPct: 0 }
    const size = Number(m.size) || 0
    const vram = Number(m.size_vram) || 0
    return {
      loaded: true,
      vramGb: Math.round(vram / 1e8) / 10,
      gpuPct: size ? Math.round((vram / size) * 100) : 0,
    }
  } catch {
    return null
  }
}

/**
 * Loads the model by asking HANIEL itself a tiny question, so Ollama loads it with exactly
 * the settings HANIEL uses (a mismatch would force a second load on the first real question).
 */
export async function warmUp(model: string, signal?: AbortSignal): Promise<boolean> {
  try {
    const res = await fetch('/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: false, messages: [{ role: 'user', content: 'Reply with one word: ready.' }] }),
      signal,
    })
    return res.ok
  } catch {
    return false
  }
}

/** Unloads the model now, freeing its graphics memory (for games). It reloads on the next question. */
export async function releaseModel(model: string): Promise<boolean> {
  try {
    const res = await fetch('/ollama/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, keep_alive: 0 }),
    })
    return res.ok
  } catch {
    return false
  }
}
