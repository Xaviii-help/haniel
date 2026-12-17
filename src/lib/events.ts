export interface ServerEvent {
  type: string
  timestamp: number
  data: Record<string, unknown>
}

export function noticeForEvent(ev: ServerEvent): string | null {
  const tool = typeof ev.data?.tool === 'string' ? ev.data.tool : null
  if (!tool) return null
  if (ev.type === 'tool_call_start') return `Skill [${tool}] activated…`
  if (ev.type === 'tool_call_end') return `Skill [${tool}] complete.`
  return null
}

/** Listen to the server's live event feed, reconnecting with backoff. Returns a disconnect function. */
export function connectEvents(onEvent: (ev: ServerEvent) => void): () => void {
  let ws: WebSocket | null = null
  let stopped = false
  let delay = 1000
  let timer: ReturnType<typeof setTimeout> | undefined

  const open = () => {
    if (stopped) return
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    ws = new WebSocket(`${proto}://${location.host}/v1/agents/events`)
    ws.onopen = () => {
      delay = 1000
    }
    ws.onmessage = (m) => {
      try {
        const ev = JSON.parse(String(m.data))
        if (ev && typeof ev.type === 'string') onEvent({ type: ev.type, timestamp: ev.timestamp, data: ev.data ?? {} })
      } catch {
        // ignore malformed message
      }
    }
    ws.onclose = () => {
      if (stopped) return
      timer = setTimeout(open, delay)
      delay = Math.min(delay * 2, 15000)
    }
  }

  open()
  return () => {
    stopped = true
    clearTimeout(timer)
    ws?.close()
  }
}
