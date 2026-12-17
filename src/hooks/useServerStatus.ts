import { useEffect, useState } from 'react'
import { checkHealth, fetchInfo, type ServerInfo } from '../lib/api'

export type Connection = 'awakening' | 'online' | 'offline'

const POLL_NOT_READY_MS = 3000
const POLL_ONLINE_MS = 15000
const OFFLINE_AFTER = 5

export function useServerStatus(): { connection: Connection; info: ServerInfo | null; justConnected: boolean } {
  const [connection, setConnection] = useState<Connection>('awakening')
  const [info, setInfo] = useState<ServerInfo | null>(null)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let failures = 0
    let online = false

    const poll = async () => {
      const ok = await checkHealth()
      if (cancelled) return
      if (ok) {
        failures = 0
        if (!online) {
          online = true
          try {
            const i = await fetchInfo()
            if (!cancelled) setInfo(i)
          } catch {
            // keep the previous info; header shows what it has
          }
          if (cancelled) return
          setConnection('online')
        }
      } else {
        failures += 1
        online = false
        setConnection(failures >= OFFLINE_AFTER ? 'offline' : 'awakening')
      }
      timer = setTimeout(poll, online ? POLL_ONLINE_MS : POLL_NOT_READY_MS)
    }

    poll()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [])

  return { connection, info, justConnected: connection === 'online' }
}
