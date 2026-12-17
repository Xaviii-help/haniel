import { useEffect, useRef, useState } from 'react'
import { Dialogue } from './components/Dialogue'
import { Header } from './components/Header'
import { InputBar } from './components/InputBar'
import { SkillsPanel } from './components/SkillsPanel'
import { VitalStats } from './components/VitalStats'
import { useDialogue } from './hooks/useDialogue'
import { useServerStatus } from './hooks/useServerStatus'
import { useVitals } from './hooks/useVitals'

export default function App() {
  const { connection, info, justConnected } = useServerStatus()
  const online = connection === 'online'
  const vitals = useVitals(online)
  const [deepResearch, setDeepResearch] = useState(false)
  const { log, busy, elapsed, send, clear, addNotice } = useDialogue({ model: info?.model ?? null, deepResearch, online })

  const wasConnected = useRef(false)
  useEffect(() => {
    if (justConnected && !wasConnected.current) addNotice('Connection to HANIEL established.', 'info', { transient: true })
    wasConnected.current = justConnected
  }, [justConnected, addNotice])

  return (
    <div className="app">
      <Header connection={connection} model={info?.model ?? null} />
      <aside className="side">
        <SkillsPanel deepResearch={deepResearch} onToggleDeepResearch={() => setDeepResearch((v) => !v)} />
        <VitalStats vitals={vitals} />
      </aside>
      <main className="frame main">
        <Dialogue log={log} elapsed={elapsed} onClear={clear} />
        <InputBar disabled={!online || busy} onSend={send} />
      </main>
    </div>
  )
}
