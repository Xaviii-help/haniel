// The language model's place in graphics memory: warm it up early, report it, release it for games.

export interface ModelStatus {
  loaded: boolean
  /** graphics memory it holds, in GB */
  vramGb: number
  /** share of the model on the graphics card (the rest runs on the slower processor) */
  gpuPct: number
}

/** What Ollama has loaded right now; null when Ollama can't be reached. */
export async function modelStatus(model: string | string[]): Promise<ModelStatus | null> {
  try {
    const res = await fetch('/ollama/api/ps', { cache: 'no-store' })
    if (!res.ok) return null
    const body = await res.json()
    const m = (body?.models ?? []).find((x: { name?: string }) => !!x?.name && [model].flat().includes(x.name))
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
 * A second Ollama entry for the same model file without its vision part, which only screen questions need:
 * about 0.9 GB less to read from disk and to keep on the graphics card. Takes no extra disk space.
 * Null when there is nothing to leave out or it can't be made; the normal model is used then.
 */
export async function lightModel(base: string): Promise<string | null> {
  const post = (path: string, body: unknown) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  try {
    const show = await (await post('/ollama/api/show', { model: base })).json()
    const digest = /^FROM .*sha256-([0-9a-f]+)\s*$/m.exec(show?.modelfile ?? '')?.[1]
    if (!digest || !show.capabilities?.includes('vision')) return null
    const head = String(show.modelfile).split('\nLICENSE')[0]
    const line = (key: string) => new RegExp(`^${key} (\\S+)`, 'm').exec(head)?.[1]
    const name = `haniel-core:${digest.slice(0, 8)}` // a new model file gets a new entry
    const tags = await (await fetch('/ollama/api/tags', { cache: 'no-store' })).json()
    if (tags?.models?.some((m: { name?: string }) => m.name === name)) return name
    // needs Ollama's own formatter; a model with only a text template could answer wrongly
    if (!line('RENDERER') || !line('PARSER')) return null
    const parameters = Object.fromEntries([...head.matchAll(/^PARAMETER (\w+) (-?[\d.]+)\s*$/gm)].map((m) => [m[1], Number(m[2])]))
    const res = await post('/ollama/api/create', {
      model: name, stream: false, files: { 'model.gguf': `sha256:${digest}` }, renderer: line('RENDERER'), parser: line('PARSER'), parameters,
    })
    return res.ok ? name : null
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
