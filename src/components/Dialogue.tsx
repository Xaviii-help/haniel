import { useEffect, useRef } from 'react'
import type { LogEntry } from '../lib/conversation'
import { MessageBox } from './MessageBox'

export function Dialogue({ log, elapsed, onClear }: { log: LogEntry[]; elapsed: number; onClear: () => void }) {
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [log.length])

  return (
    <div className="dialogue">
      <div className="dialogue-head">
        <h2 className="section-title">《 Dialogue 》</h2>
        <button type="button" className="ghost-button" onClick={onClear} disabled={log.length === 0}>
          Clear log
        </button>
      </div>
      <div className="dialogue-scroll">
        {log.map((e) => <MessageBox key={e.id} entry={e} elapsed={elapsed} />)}
        <div ref={endRef} />
      </div>
    </div>
  )
}
