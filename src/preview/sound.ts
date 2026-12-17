// SPIKE: Web Audio sound engine for the sphere preview.
type OneShot = 'skill' | 'answer' | 'click' | 'connect'

let ac: AudioContext | null = null
let master: GainNode | null = null
let humGain: GainNode | null = null
let humFilter: BiquadFilterNode | null = null
let humSrc: AudioBufferSourceNode | null = null
const buffers = new Map<string, AudioBuffer>()
let muted = false

async function load(name: string, exts: string[]): Promise<AudioBuffer | null> {
  for (const ext of exts) {
    try {
      const res = await fetch(`/sounds/${name}.${ext}`)
      if (!res.ok) continue
      return await ac!.decodeAudioData(await res.arrayBuffer())
    } catch {
      // try the next format
    }
  }
  return null
}

/** Must be called from a user click (browsers block audio before one). */
export async function startAudio(): Promise<void> {
  if (ac) return
  ac = new AudioContext()
  master = ac.createGain()
  master.gain.value = 0.8
  master.connect(ac.destination)

  const [hum, ...rest] = await Promise.all([
    load('hum', ['webm', 'flac']),
    ...(['skill', 'answer', 'click', 'connect'] as OneShot[]).map((n) => load(n, ['webm', 'mp3'])),
  ])
  ;(['skill', 'answer', 'click', 'connect'] as OneShot[]).forEach((n, i) => rest[i] && buffers.set(n, rest[i]!))

  if (hum) {
    humFilter = ac.createBiquadFilter()
    humFilter.type = 'lowpass'
    humFilter.frequency.value = 900
    humGain = ac.createGain()
    humGain.gain.value = 0
    humSrc = ac.createBufferSource()
    humSrc.buffer = hum
    humSrc.loop = true
    humSrc.connect(humFilter).connect(humGain).connect(master)
    humSrc.start()
    humGain.gain.linearRampToValueAtTime(0.9, ac.currentTime + 2.5)
  }
}

export function play(name: OneShot, volume = 1): void {
  if (!ac || !master || muted) return
  const buf = buffers.get(name)
  if (!buf) return
  const src = ac.createBufferSource()
  const g = ac.createGain()
  g.gain.value = volume
  src.buffer = buf
  src.connect(g).connect(master)
  src.start()
}

/** 0 = calm idle, 1 = working hard: the hum speeds up, brightens and swells. */
export function setIntensity(level: number): void {
  if (!ac || !humSrc || !humGain || !humFilter) return
  const t = ac.currentTime
  humSrc.playbackRate.setTargetAtTime(1 + level * 0.45, t, 0.4)
  humFilter.frequency.setTargetAtTime(900 + level * 3200, t, 0.4)
  humGain.gain.setTargetAtTime(0.9 + level * 0.6, t, 0.4)
}

export function toggleMute(): boolean {
  muted = !muted
  if (ac && master) master.gain.setTargetAtTime(muted ? 0 : 0.8, ac.currentTime, 0.1)
  return muted
}
