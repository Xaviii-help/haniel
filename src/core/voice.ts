import { audioContext, voiceOutput } from './sound'
import { splitSentences, toSpeakable } from './speechText'

export interface SpeakerDeps {
  synth: (text: string, voice: string, signal: AbortSignal) => Promise<ArrayBuffer>
  /** Plays the audio; resolves when it ends or when `signal` aborts. */
  play: (audio: ArrayBuffer, signal: AbortSignal) => Promise<void>
}

export interface SpeakerEvents {
  onStart: () => void
  onEnd: () => void
  onError: (message: string) => void
}

/** Speaks an answer sentence by sentence, preparing the next sentence while the current one plays. */
export class Speaker {
  speaking = false
  private ctrl: AbortController | null = null
  private deps: SpeakerDeps
  private events: SpeakerEvents

  constructor(deps: SpeakerDeps, events: SpeakerEvents) {
    this.deps = deps
    this.events = events
  }

  speak(text: string, voice: string): void {
    this.stop()
    const chunks = splitSentences(toSpeakable(text))
    if (!chunks.length) return
    const ctrl = new AbortController()
    this.ctrl = ctrl
    this.speaking = true
    this.events.onStart()
    const { signal } = ctrl

    const run = async () => {
      let next: Promise<ArrayBuffer> | null = this.deps.synth(chunks[0], voice, signal)
      for (let i = 0; i < chunks.length && next; i++) {
        const audio: ArrayBuffer = await next
        if (signal.aborted) return
        const playing = this.deps.play(audio, signal)
        next = i + 1 < chunks.length ? this.deps.synth(chunks[i + 1], voice, signal) : null
        next?.catch(() => {}) // a stop can leave it unawaited
        await playing
        if (signal.aborted) return
      }
    }

    run()
      .catch((err: unknown) => {
        if (!signal.aborted) this.events.onError(err instanceof Error ? err.message : 'Speech failed')
      })
      .finally(() => {
        if (this.ctrl !== ctrl) return // replaced by a newer answer
        this.ctrl = null
        this.speaking = false
        this.events.onEnd()
      })
  }

  stop(): void {
    this.ctrl?.abort()
  }
}

async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json()
    if (typeof body?.detail === 'string') return body.detail
  } catch {
    // not JSON
  }
  return `${fallback} (${res.status})`
}

/** Text to speech on HANIEL's server (Kokoro). */
export async function httpSynth(text: string, voice: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const res = await fetch('/v1/speech/synthesize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice_id: voice }),
    signal,
  })
  if (!res.ok) throw new Error(await errorText(res, 'Speech synthesis failed'))
  return res.arrayBuffer()
}

let currentAnalyser: AnalyserNode | null = null
const meterBuf = new Float32Array(512)

/** Plays WAV audio through the voice channel (its own volume, meter for the core). */
export async function webAudioPlay(audio: ArrayBuffer, signal: AbortSignal): Promise<void> {
  const out = voiceOutput()
  if (signal.aborted) return
  if (!out) throw new Error('audio is not started yet; click the page once and try again')
  const buffer = await out.ctx.decodeAudioData(audio.slice(0))
  if (signal.aborted) return
  // the browser pauses a page's audio after a while in the background: wake it, or speech plays into nothing
  if (out.ctx.state !== 'running') await out.ctx.resume()
  await new Promise<void>((resolve) => {
    const src = out.ctx.createBufferSource()
    src.buffer = buffer
    src.connect(out.input)
    currentAnalyser = out.analyser
    // never get stuck "speaking" if the browser drops the end-of-playback event
    const safety = setTimeout(() => done(), (buffer.duration + 3) * 1000)
    const done = () => {
      clearTimeout(safety)
      signal.removeEventListener('abort', abort)
      if (currentAnalyser === out.analyser) currentAnalyser = null
      resolve()
    }
    const abort = () => { try { src.stop() } catch { /* already stopped */ } }
    src.onended = done
    signal.addEventListener('abort', abort)
    src.start()
  })
}

function rms(analyser: AnalyserNode): number {
  const n = Math.min(meterBuf.length, analyser.fftSize)
  const view = meterBuf.subarray(0, n)
  analyser.getFloatTimeDomainData(view)
  let sum = 0
  for (let i = 0; i < n; i++) sum += view[i] * view[i]
  return Math.sqrt(sum / n)
}

/** How loud HANIEL's voice is right now, 0..1 (for the core's glow). */
export function voiceLevel(): number {
  return currentAnalyser ? Math.min(1, rms(currentAnalyser) * 4) : 0
}

/** Speech to text on HANIEL's server (Whisper, on this PC). */
export async function transcribe(audio: Blob): Promise<string> {
  const form = new FormData()
  form.append('file', audio, 'speech.webm')
  form.append('hotwords', 'Haniel') // so Whisper hears the name, not "Daniels"
  const res = await fetch('/v1/speech/transcribe', { method: 'POST', body: form })
  if (!res.ok) throw new Error(await errorText(res, 'Transcription failed'))
  const body = await res.json()
  return typeof body?.text === 'string' ? body.text.trim() : ''
}

/**
 * Records from the microphone until stopped, or until the speaker has been quiet for a moment.
 * Not unit-tested: it is a thin layer over browser media APIs.
 */
/** Whether a recording should end on its own. Manual (hotkey) recordings wait for the second press. */
export function autoStop(t: { manual: boolean; started: number; now: number; heard: boolean; lastLoud: number }): boolean {
  const elapsed = t.now - t.started
  if (t.manual) return elapsed > 60000
  const quietAfterSpeech = t.heard && t.now - t.lastLoud > 1400
  const nothingSaid = !t.heard && elapsed > 8000
  return quietAfterSpeech || nothingSaid || elapsed > 30000
}

/** A mic that sends exactly nothing for 2 s is held by another program or not working (real silence still has noise). */
export function micDead(t: { started: number; now: number; peak: number }): boolean {
  return t.now - t.started > 2000 && t.peak === 0
}

export interface RecordOptions {
  /** hotkey mode: no stopping on silence, only on the second press (60 s safety cap) */
  manual?: boolean
  /** microphone to use; the system default when empty or no longer plugged in */
  deviceId?: string
  /** called once if the microphone delivers no sound at all (see `micDead`); the recording is left running */
  onDead?: (micName: string) => void
}

export class Recorder {
  recording = false
  level = 0
  private rec: MediaRecorder | null = null
  private stream: MediaStream | null = null
  private parts: Blob[] = []
  private timer: ReturnType<typeof setInterval> | undefined
  private finished: Promise<Blob> | null = null

  /** `onSilence` fires once when the recording should end on its own (see `autoStop`). */
  async start(onSilence: () => void, opts: RecordOptions = {}): Promise<void> {
    if (this.recording) return
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: opts.deviceId ? { ...audio, deviceId: { exact: opts.deviceId } } : audio,
      })
    } catch (err) {
      if (!opts.deviceId) throw err
      this.stream = await navigator.mediaDevices.getUserMedia({ audio }) // chosen mic unplugged: use the default
    }
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : ''
    const rec = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined)
    this.rec = rec
    this.parts = []
    rec.ondataavailable = (e) => { if (e.data.size) this.parts.push(e.data) }
    this.finished = new Promise((resolve) => {
      rec.onstop = () => resolve(new Blob(this.parts, { type: rec.mimeType || 'audio/webm' }))
    })
    rec.start(250)
    this.recording = true

    const ctx = audioContext()
    if (ctx && ctx.state !== 'running') void ctx.resume() // metering needs a running context, even while hidden
    const analyser = ctx?.createAnalyser()
    if (ctx && analyser) {
      analyser.fftSize = 512
      ctx.createMediaStreamSource(this.stream).connect(analyser) // metering only, never played back
    }
    const started = Date.now()
    let peak = 0
    let deadChecked = false
    const micName = this.stream.getAudioTracks()[0]?.label.replace(/^Default - /, '') || 'your microphone'
    let heard = false
    let lastLoud = started
    let fired = false
    this.timer = setInterval(() => {
      const r = analyser ? rms(analyser) : 0
      this.level = Math.min(1, r * 6)
      const now = Date.now()
      if (r > 0.02) { heard = true; lastLoud = now }
      peak = Math.max(peak, r)
      if (analyser && !deadChecked && now - started > 2000) {
        deadChecked = true
        if (micDead({ started, now, peak })) opts.onDead?.(micName)
      }
      if (!fired && autoStop({ manual: !!opts.manual, started, now, heard, lastLoud })) {
        fired = true
        onSilence()
      }
    }, 100)
  }

  /** Stops and returns the recording. */
  async stop(): Promise<Blob | null> {
    if (!this.recording || !this.rec) return null
    this.cleanup()
    this.rec.stop()
    return this.finished
  }

  cancel(): void {
    if (!this.recording) return
    this.cleanup()
    this.rec?.stop()
  }

  private cleanup() {
    this.recording = false
    this.level = 0
    clearInterval(this.timer)
    this.stream?.getTracks().forEach((t) => t.stop())
  }
}
