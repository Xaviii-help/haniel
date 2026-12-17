import { useCallback, useEffect, useRef, useState } from 'react'
import { sendChat, streamResearch } from '../lib/api'
import { buildHistory, CONNECTION_LOST, loadLog, makeEntry, saveLog, type LogEntry } from '../lib/conversation'
import { connectEvents, noticeForEvent } from '../lib/events'

export function useDialogue(opts: { model: string | null; deepResearch: boolean; online: boolean }) {
  const [log, setLog] = useState<LogEntry[]>(() => loadLog())
  const [busy, setBusy] = useState(false)
  const [elapsed, setElapsed] = useState(0)

  const logRef = useRef(log)
  const busyRef = useRef(false)
  const abortRef = useRef<AbortController | null>(null)
  const lostRef = useRef(false)
  const optsRef = useRef(opts)
  optsRef.current = opts

  const update = useCallback((fn: (prev: LogEntry[]) => LogEntry[]) => {
    logRef.current = fn(logRef.current)
    setLog(logRef.current)
  }, [])

  const append = useCallback((entry: LogEntry) => update((prev) => [...prev, entry]), [update])

  const addNotice = useCallback(
    (text: string, tone: 'info' | 'error' = 'info', extra: { transient?: boolean } = {}) =>
      append(makeEntry('notice', text, { tone, ...extra })),
    [append],
  )

  useEffect(() => saveLog(log), [log])

  // Live server events → notices, only while our own request is in flight.
  useEffect(
    () =>
      connectEvents((ev) => {
        if (!busyRef.current) return
        const text = noticeForEvent(ev)
        if (text) addNotice(text)
      }),
    [addNotice],
  )

  useEffect(() => () => abortRef.current?.abort(), [])

  // The server went away while we were waiting: give up instead of hanging on "Analysing…".
  useEffect(() => {
    if (!opts.online && busyRef.current && abortRef.current) {
      lostRef.current = true
      abortRef.current.abort()
    }
  }, [opts.online])

  useEffect(() => {
    if (!busy) return
    setElapsed(0)
    const started = Date.now()
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => clearInterval(id)
  }, [busy])

  const send = useCallback(
    (raw: string) => {
      const text = raw.trim()
      const { model, deepResearch } = optsRef.current
      if (!text || !model || busyRef.current) return

      const history = buildHistory(logRef.current, text)
      const pending = makeEntry('notice', 'Analysing…', { pending: true })
      busyRef.current = true
      setBusy(true)
      update((prev) => [...prev, makeEntry('user', text), pending])

      const controller = new AbortController()
      abortRef.current = controller
      lostRef.current = false
      const dropPending = () => update((prev) => prev.filter((e) => e.id !== pending.id))

      const run = async () => {
        if (!deepResearch) {
          const answer = await sendChat(model, history, controller.signal)
          dropPending()
          append(makeEntry('answer', answer || '(no reply)'))
          return
        }
        let report = ''
        for await (const ev of streamResearch(text, model, controller.signal)) {
          if (ev.type === 'search_call') {
            const q = (ev.arguments as { query?: unknown } | undefined)?.query
            if (typeof q === 'string') addNotice(`Searching: ${q}`)
          } else if (ev.type === 'search_result' && typeof ev.num_hits === 'number') {
            addNotice(`Found ${ev.num_hits} sources.`)
          } else if (ev.type === 'synthesis' && typeof ev.text === 'string') {
            report += ev.text
          } else if (ev.type === 'error') {
            throw new Error(typeof ev.message === 'string' ? ev.message : 'Research failed')
          }
        }
        dropPending()
        append(makeEntry('answer', report || '(no report)', { label: 'Research Report' }))
      }

      run()
        .catch((err: unknown) => {
          if (controller.signal.aborted && !lostRef.current) return
          dropPending()
          const message = lostRef.current ? CONNECTION_LOST : err instanceof Error ? err.message : 'Request failed'
          addNotice(message, 'error')
        })
        .finally(() => {
          busyRef.current = false
          setBusy(false)
        })
    },
    [addNotice, append, update],
  )

  const clear = useCallback(() => update(() => []), [update])

  return { log, busy, elapsed, send, clear, addNotice }
}
