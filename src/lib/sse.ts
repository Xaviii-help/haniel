export interface SSEMessage {
  event?: string
  data: string
}

/** Parse a Server-Sent Events byte stream into messages (one per `data:` line). */
export async function* readSSE(body: ReadableStream<Uint8Array>): AsyncGenerator<SSEMessage> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let event: string | undefined
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (line.startsWith('event:')) {
          event = line.slice(6).trim()
        } else if (line.startsWith('data:')) {
          const data = line.slice(5).replace(/^ /, '')
          yield event === undefined ? { data } : { event, data }
          event = undefined
        } else if (line === '') {
          event = undefined
        }
      }
    }
  } finally {
    reader.releaseLock()
  }
}
