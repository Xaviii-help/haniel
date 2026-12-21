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

// ── learning on its own: after an answer, pick out lasting facts about Master ──
const STOP = new Set(('a an and are as at be but by do does for from has have he her his how i if in is it its me my ' +
  'of on or our she so than that the their them then there they this to was we were what when where which who why ' +
  'will with you your am can could should would about into just also not no yes did').split(' '))
const keyWords = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).filter((w) => w.length > 1 && !STOP.has(w)))

/** Cheap gate before spending a model call: only messages where the user talks about themselves. */
export function mightHoldFacts(text: string): boolean {
  if (parseRemember(text)) return false
  return /\b(i|i'm|im|i've|i'd|i'll|my|me|mine|myself)\b/i.test(text) && text.trim().length >= 8
}

/** The fact list from the model's reply: a JSON array of short sentences, at most three. */
export function parseFacts(raw: string): string[] {
  const m = raw.match(/\[[\s\S]*\]/)
  if (!m) return []
  let list: unknown
  try { list = JSON.parse(m[0]) } catch { return [] }
  if (!Array.isArray(list)) return []
  return list
    .filter((f): f is string => typeof f === 'string')
    .map((f) => f.trim().replace(/\s+/g, ' '))
    .filter((f) => f.length >= 6 && f.length <= 200)
    .slice(0, 3)
}

/** True when a memory already says nearly the same thing. */
export function isKnown(fact: string, hits: MemoryHit[]): boolean {
  const a = keyWords(fact)
  if (!a.size) return true
  return hits.some((h) => {
    if (!h.id.startsWith('HANIEL/')) return false
    const b = keyWords(`${h.title} ${h.excerpt}`)
    let shared = 0
    for (const w of a) if (b.has(w)) shared++
    return shared / Math.min(a.size, b.size || 1) >= 0.75
  })
}

const LEARN_PROMPT = [
  'You pick out lasting facts about the user from one chat exchange, for a personal assistant to remember.',
  'Keep only things worth knowing weeks later: preferences, likes and dislikes, people in their life, plans and dates, goals, habits, health needs, school or work.',
  'Messages are often questions or requests: still keep any facts about the user they reveal along the way.',
  'Skip moods of the moment, small talk, general knowledge, and anything about the assistant itself.',
  'Write each fact as one short sentence about "Master" (the user), e.g. "Master is allergic to peanuts".',
  'Reply with ONLY a JSON array of strings. If there is nothing worth keeping, reply [].',
].join(' ')

/** HANIEL's working memory size (JARVIS_NUM_CTX in the launcher): matching it lets Ollama reuse the loaded model. */
const NUM_CTX = 8192

/**
 * Asks the model directly through Ollama (HANIEL's agent would answer in character instead) for facts in
 * this exchange, as a strict JSON list. A separate request, never shown in the chat.
 */
export async function learnFacts(model: string, userText: string, answer: string, signal?: AbortSignal): Promise<string[]> {
  try {
    const res = await fetch('/ollama/api/chat', {
      method: 'POST',
      headers: JSON_HEADERS,
      signal,
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        format: { type: 'array', items: { type: 'string' } },
        options: { num_ctx: NUM_CTX, temperature: 0 },
        messages: [
          { role: 'system', content: LEARN_PROMPT },
          { role: 'user', content: `User said: ${userText}\n\nAssistant replied: ${answer.slice(0, 600)}` },
        ],
      }),
    })
    if (!res.ok) return []
    const body = await res.json()
    return parseFacts(String(body?.message?.content ?? ''))
  } catch {
    return []
  }
}
