// Quick everyday questions go straight to the local model; the agent (which can search the web)
// is used only when a question needs live information.
import type { ChatMessage } from '../lib/conversation'

const LIVE = [
  /\b(search|google|look (it |this |that )?up|browse|online|website|on the web|internet)\b/i,
  /\b(weather|forecast|temperature (in|outside|today))\b/i,
  /\b(news|headlines?|latest|newest|current(ly)?|recent(ly)?|up[- ]to[- ]date|right now)\b/i,
  /\b(today|tonight|yesterday|tomorrow|this (week|month|year|season)|last (night|week|month|year))\b/i,
  /\b(price|cost|costs|how much (is|are|does|do)|stock|exchange rate|bitcoin|crypto)\b/i,
  /\b(who won|score|release date|come(s)? out|patch notes|update notes)\b/i,
  /\b(20(2[4-9]|[3-9]\d))\b/,
]

export function needsAgent(question: string): boolean {
  return LIVE.some((re) => re.test(question))
}

/** Same check for a whole request: a short follow-up ("and in Cebu?") goes where the last question went. */
export function routeToAgent(messages: ChatMessage[]): boolean {
  const asked = messages.filter((m) => m.role === 'user').map((m) => m.content)
  const last = asked.at(-1) ?? ''
  if (needsAgent(last)) return true
  return last.trim().split(/\s+/).length <= 6 && needsAgent(asked.at(-2) ?? '')
}

export type AppCommand = 'open' | 'close' | 'repeat'

/** A spoken command for the app itself; only when it is the whole request. */
export function appCommand(text: string): AppCommand | null {
  const t = text.toLowerCase().replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(hey |ok |okay )?(haniel )?(please )?/, '').replace(/ (please|haniel)$/, '')
  const gui = '(the |your )?(main |full )?(interface|window|gui|main menu)'
  if (new RegExp(`^(open|show)( me)?( up)? ${gui}$`).test(t)) return 'open'
  if (new RegExp(`^(close|hide) ${gui}$`).test(t)) return 'close'
  if (/^(repeat( that| your (last )?(answer|response))?|say (that|it) again)$/.test(t)) return 'repeat'
  return null
}

const SPOKEN = '[This was asked by voice and your reply will be read aloud. Give a short spoken answer of one to three sentences: no lists, tables, code or symbols unless asked for.]'

export function asSpoken(messages: ChatMessage[]): ChatMessage[] {
  const last = messages.at(-1)
  if (!last || last.role !== 'user') return messages
  return [...messages.slice(0, -1), { role: 'user', content: `${SPOKEN}\n\n${last.content}` }]
}

const FALLBACK_PERSONA = 'You are HANIEL, the personal AI of the user, whom you may call Master. Talk like a sharp, loyal, relaxed friend.'

/** One plain request to the model already loaded for HANIEL (same context size, so it is not reloaded). */
export async function directChat(model: string, messages: ChatMessage[], signal?: AbortSignal, persona?: string | null): Promise<string> {
  const system = `${persona || FALLBACK_PERSONA}\n\nIn this conversation you cannot look anything up. If a question needs live information you do not have, say so instead of guessing.`
  const res = await fetch('/ollama/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      model, stream: false, think: false, options: { num_ctx: 8192 },
      messages: [{ role: 'system', content: system }, ...messages],
    }),
  })
  if (!res.ok) throw new Error(`Request failed: ${res.status}`)
  return String((await res.json())?.message?.content ?? '').trim()
}

/** HANIEL's personality file, served by the app; null in a browser or when it is missing. */
export async function fetchPersona(): Promise<string | null> {
  try {
    const res = await fetch('/persona')
    if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('text/plain')) return null
    return (await res.text()).trim() || null
  } catch {
    return null
  }
}
