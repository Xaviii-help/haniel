import { afterEach, describe, expect, test, vi } from 'vitest'
import { Speaker, transcribe } from './voice'

const tick = () => new Promise((r) => setTimeout(r, 0))

function harness() {
  const log: string[] = []
  const plays: { text: string; finish: () => void }[] = []
  const synth = vi.fn(async (text: string) => {
    log.push(`synth:${text}`)
    return new TextEncoder().encode(text).buffer as ArrayBuffer
  })
  const play = vi.fn(
    (audio: ArrayBuffer, signal: AbortSignal) =>
      new Promise<void>((resolve) => {
        const text = new TextDecoder().decode(audio)
        log.push(`play:${text}`)
        plays.push({ text, finish: resolve })
        signal.addEventListener('abort', () => resolve())
      }),
  )
  const events: string[] = []
  const speaker = new Speaker({ synth, play }, {
    onStart: () => events.push('start'),
    onEnd: () => events.push('end'),
    onError: (m) => events.push(`error:${m}`),
  })
  return { speaker, synth, play, log, plays, events }
}

describe('Speaker', () => {
  test('speaks every sentence in order and prepares the next one while the current one plays', async () => {
    const h = harness()
    h.speaker.speak('Hello, Master. The plan is ready. Shall I begin?', 'bf_emma')
    await tick(); await tick()
    expect(h.log).toEqual(['synth:Hello, Master.', 'play:Hello, Master.', 'synth:The plan is ready. Shall I begin?'])
    expect(h.events).toEqual(['start'])
    h.plays[0].finish()
    await tick(); await tick()
    expect(h.log.at(-1)).toBe('play:The plan is ready. Shall I begin?')
    h.plays[1].finish()
    await tick(); await tick()
    expect(h.events).toEqual(['start', 'end'])
    expect(h.speaker.speaking).toBe(false)
  })

  test('passes the chosen voice to the synthesizer and skips markdown', async () => {
    const h = harness()
    h.speaker.speak('**Done.**', 'bm_george')
    await tick()
    expect(h.synth).toHaveBeenCalledWith('Done.', 'bm_george', expect.any(AbortSignal))
  })

  test('stop ends speech at once and nothing more is played', async () => {
    const h = harness()
    h.speaker.speak('One. Two. Three.', 'v')
    await tick(); await tick()
    h.speaker.stop()
    await tick(); await tick()
    expect(h.events).toEqual(['start', 'end'])
    expect(h.log.filter((l) => l.startsWith('play:'))).toEqual(['play:One.'])
  })

  test('a new answer replaces the one being spoken', async () => {
    const h = harness()
    h.speaker.speak('Old answer.', 'v')
    await tick(); await tick()
    h.speaker.speak('New answer.', 'v')
    await tick(); await tick()
    expect(h.log.at(-1)).toBe('play:New answer.')
  })

  test('a synthesis failure reports an error and ends', async () => {
    const h = harness()
    h.synth.mockRejectedValueOnce(new Error('Speech synthesis failed'))
    h.speaker.speak('Hello.', 'v')
    await tick(); await tick(); await tick()
    expect(h.events).toEqual(['start', 'error:Speech synthesis failed', 'end'])
  })

  test('nothing speakable does nothing', async () => {
    const h = harness()
    h.speaker.speak('   ', 'v')
    await tick()
    expect(h.events).toEqual([])
  })
})

describe('transcribe', () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  afterEach(() => fetchMock.mockReset())

  test('uploads the recording and returns the text', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ text: ' Hello Haniel. ' })))
    expect(await transcribe(new Blob(['x'], { type: 'audio/webm' }))).toBe('Hello Haniel.')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/v1/speech/transcribe')
    expect((init.body as FormData).get('file')).toBeInstanceOf(Blob)
    expect(((init.body as FormData).get('file') as File).name).toBe('speech.webm')
    // the name is a hint so Whisper hears "Haniel", not "Daniels"
    expect((init.body as FormData).get('hotwords')).toBe('Haniel')
    expect((init.body as FormData).get('language')).toBeNull()
  })

  test('a chosen language is sent, so Filipino is not taken for Welsh', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ text: 'Anong oras na?' })))
    await transcribe(new Blob(['x']), 'tl')
    expect((fetchMock.mock.calls[0][1].body as FormData).get('language')).toBe('tl')
  })

  test('server errors become readable messages', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ detail: 'Speech backend not configured' }), { status: 501 }))
    await expect(transcribe(new Blob(['x']))).rejects.toThrow('Speech backend not configured')
  })
})

import { autoStop } from './voice'

test('in tap-to-talk mode the recording stops itself after a pause or when nothing is said', () => {
  const t = { manual: false, started: 0, heard: true, lastLoud: 1000 }
  expect(autoStop({ ...t, now: 2000 })).toBe(false)
  expect(autoStop({ ...t, now: 2500 })).toBe(true) // 1.5 s quiet after speech
  expect(autoStop({ ...t, heard: false, now: 8500 })).toBe(true) // nothing said for 8 s
  expect(autoStop({ ...t, now: 30500, lastLoud: 30400 })).toBe(true) // 30 s cap
})

test('with the voice hotkey it only stops when Master presses again, or after 60 s as a safety net', () => {
  const t = { manual: true, started: 0, heard: true, lastLoud: 1000 }
  expect(autoStop({ ...t, now: 9000 })).toBe(false) // long pause: keeps listening
  expect(autoStop({ ...t, heard: false, now: 20000 })).toBe(false)
  expect(autoStop({ ...t, now: 60500 })).toBe(true)
})

import { micDead } from './voice'

test('a microphone that delivers exactly nothing for 2 s counts as dead', () => {
  expect(micDead({ started: 0, now: 2100, peak: 0 })).toBe(true)
})

test('quiet rooms, early checks and any real signal are not dead', () => {
  expect(micDead({ started: 0, now: 1500, peak: 0 })).toBe(false) // too early to tell
  expect(micDead({ started: 0, now: 5000, peak: 0.0006 })).toBe(false) // -64 dB noise floor: a working mic
})
