import { useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { MessageBox } from '../components/MessageBox'
import type { LogEntry } from '../lib/conversation'

function Transcript({ log, elapsed }: { log: LogEntry[]; elapsed: number }) {
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => end.current?.scrollIntoView({ block: 'end' }), [log.length])
  if (!log.length) {
    return <p className="chat-empty">《 Speak, Master. HANIEL is listening. 》</p>
  }
  return (
    <>
      {log.map((e) => (
        <MessageBox key={e.id} entry={e} elapsed={elapsed} />
      ))}
      <div ref={end} />
    </>
  )
}

/** Mounts the transcript into `el`; call the returned function to re-render. */
export function mountTranscript(el: HTMLElement): (log: LogEntry[], elapsed: number) => void {
  const root = createRoot(el)
  return (log, elapsed) => root.render(<Transcript log={log} elapsed={elapsed} />)
}
