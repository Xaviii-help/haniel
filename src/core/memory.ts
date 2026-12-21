// HANIEL's memory, seen from the page: recall notes for a message, save what Master asks it to remember.
import type { ChatMessage } from '../lib/conversation'

export interface MemoryNode { id: string; title: string; kind: 'memory' | 'note' }
export interface MemoryLink { source: string; target: string }
export interface MemoryGraph { nodes: MemoryNode[]; links: MemoryLink[] }
export interface MemoryHit { id: string; title: string; excerpt: string; score: number }

const JSON_HEADERS = { 'Content-Type': 'application/json' }

/** "remember that X" / "don't forget X" → X; questions and anything else → null. */
export function parseRemember(message: string): string | null {
  const m = message.trim().match(
    /^(?:please\s+|(?:hey\s+)?haniel,?\s+)?(?:remember|don'?t\s+forget|do\s+not\s+forget)(?:\s+that)?\s*[:,-]?\s+(.+)$/i,
  )
  if (!m) return null
  const rest = m[1].trim()
  if (/\?\s*$/.test(rest)) return null // "remember when we…?" is a question, not a request
  const fact = rest.replace(/[.!\s]+$/, '')
  return fact || null
}

/** The messages to send, with recalled notes (and a just-saved fact) placed before the latest message. */
export function withMemory(messages: ChatMessage[], hits: MemoryHit[], saved: string | null): ChatMessage[] {
  const last = messages.at(-1)
  if (!last || last.role !== 'user' || (!hits.length && !saved)) return messages
  const parts: string[] = []
  if (hits.length) {
    parts.push('[Notes from your memory that may be relevant. Use them only if they help; do not mention this list.]')
    for (const h of hits) parts.push(`- ${h.title}: ${h.excerpt}`)
  }
  if (saved) parts.push(`[You just saved this to your memory: "${saved}". Confirm it in a few words.]`)
  return [...messages.slice(0, -1), { role: 'user', content: `${parts.join('\n')}\n\n${last.content}` }]
}

export async function searchMemory(q: string): Promise<MemoryHit[]> {
  try {
    const res = await fetch('/vault/search', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ q }) })
    if (!res.ok) return []
    return (await res.json()).hits ?? []
  } catch {
    return []
  }
}

export async function rememberFact(fact: string): Promise<MemoryNode | null> {
  try {
    const res = await fetch('/vault/remember', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ fact }) })
    if (!res.ok) return null
    return (await res.json()).node ?? null
  } catch {
    return null
  }
}

export async function fetchGraph(): Promise<MemoryGraph | null> {
  try {
    const res = await fetch('/vault/graph', { cache: 'no-store' })
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

export async function readNote(id: string): Promise<string | null> {
  try {
    const res = await fetch(`/vault/note?id=${encodeURIComponent(id)}`, { cache: 'no-store' })
    return res.ok ? (await res.json()).text : null
  } catch {
    return null
  }
}
