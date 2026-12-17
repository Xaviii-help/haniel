export interface Volumes {
  /** everything */
  master: number
  /** the background tones and the faint pings while thinking */
  music: number
  /** clicks, skill, answer and awaken sounds */
  effects: number
  /** HANIEL's spoken replies */
  voice: number
}

export const VOLUME_KEY = 'haniel-sound-v1'
export const DEFAULT_VOLUMES: Volumes = { master: 0.8, music: 0.5, effects: 0.8, voice: 0.9 }

const clamp = (v: number) => Math.min(1, Math.max(0, v))

export function parseVolumes(raw: string | null): Volumes {
  if (!raw) return { ...DEFAULT_VOLUMES }
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return { ...DEFAULT_VOLUMES }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ...DEFAULT_VOLUMES }
  const out = { ...DEFAULT_VOLUMES }
  for (const k of ['master', 'music', 'effects', 'voice'] as const) {
    const v = (data as Record<string, unknown>)[k]
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = clamp(v)
  }
  return out
}

export function loadVolumes(): Volumes {
  try {
    return parseVolumes(localStorage.getItem(VOLUME_KEY))
  } catch {
    return { ...DEFAULT_VOLUMES }
  }
}

export function saveVolumes(v: Volumes): void {
  try {
    localStorage.setItem(VOLUME_KEY, JSON.stringify(v))
  } catch {
    // storage blocked: the setting just won't be remembered
  }
}

/** Slider 0..1 to gain; squared so the middle of the slider sounds like half as loud. */
export function toGain(slider: number): number {
  return clamp(slider) ** 2
}
