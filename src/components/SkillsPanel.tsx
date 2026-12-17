import { useState } from 'react'

const ULTIMATE = [
  { name: 'Haniel, Lord of Glory', motto: 'Balance · Protection', traits: ['Balance', 'Protection', 'Perception', 'Recovery'] },
  { name: 'Michael, Lord of Justice', motto: 'Justice · Command', traits: ['Justice', 'Decisiveness', 'Command', 'Guardian'] },
]

export function SkillsPanel({
  deepResearch,
  onToggleDeepResearch,
}: {
  deepResearch: boolean
  onToggleDeepResearch: () => void
}) {
  const [open, setOpen] = useState<string | null>(null)

  return (
    <section className="frame panel skills">
      <h2 className="section-title">《 Ultimate Skills 》</h2>
      <ul className="skill-list">
        {ULTIMATE.map((s) => (
          <li key={s.name} className="ultimate">
            <button
              type="button"
              className="skill-name"
              aria-expanded={open === s.name}
              onClick={() => setOpen(open === s.name ? null : s.name)}
            >
              <span className="gem" aria-hidden="true">◆</span>
              <span>{s.name}</span>
            </button>
            <div className="skill-motto">{s.motto}</div>
            {open === s.name && (
              <ul className="traits">
                {s.traits.map((t) => <li key={t}>{t}</li>)}
              </ul>
            )}
          </li>
        ))}
      </ul>

      <h2 className="section-title">《 Unique Skills 》</h2>
      <ul className="skill-list unique">
        <li>
          <span className="gem" aria-hidden="true">◇</span>
          <span className="skill-label">Web Search</span>
          <span className="tag tag-on">Equipped</span>
        </li>
        <li>
          <span className="gem" aria-hidden="true">◇</span>
          <span className="skill-label" id="dr-label">Deep Research</span>
          <button
            type="button"
            role="switch"
            aria-checked={deepResearch}
            aria-labelledby="dr-label"
            className={`switch ${deepResearch ? 'on' : ''}`}
            onClick={onToggleDeepResearch}
          >
            <span className="switch-text">{deepResearch ? 'ON' : 'OFF'}</span>
          </button>
        </li>
        <li>
          <span className="gem" aria-hidden="true">◇</span>
          <span className="skill-label">Voice</span>
          <span className="tag tag-sealed">Sealed</span>
        </li>
      </ul>
    </section>
  )
}
