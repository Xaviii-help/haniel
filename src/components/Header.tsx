import type { Connection } from '../hooks/useServerStatus'

const LABEL: Record<Connection, string> = { awakening: 'Awakening…', online: 'Online', offline: 'Offline' }

export function Header({ connection, model }: { connection: Connection; model: string | null }) {
  return (
    <header className="frame header">
      <div className="header-title">
        <span className="brand">HANIEL</span>
        <span className="bracket-title">《 Status 》</span>
      </div>
      <dl className="identity">
        <div><dt>Name</dt><dd>HANIEL</dd></div>
        <div><dt>Race</dt><dd>Manas (Local AI)</dd></div>
        <div><dt>Core</dt><dd>{model ?? '—'}</dd></div>
        <div><dt>Rank</dt><dd>Special S</dd></div>
        <div>
          <dt>State</dt>
          <dd className={`conn conn-${connection}`}>
            <span className="conn-dot" aria-hidden="true" />
            {LABEL[connection]}
          </dd>
        </div>
      </dl>
    </header>
  )
}
