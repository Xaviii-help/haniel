export type EntryKind = 'user' | 'answer' | 'notice'

export interface LogEntry {
  id: string
  kind: EntryKind
  text: string
  ts: number
  /** e.g. 'Research Report' on answers */
  label?: string
  /** notices only */
  tone?: 'info' | 'error'
  /** the live "Analysing…" notice; never persisted */
  pending?: boolean
  /** shown this session only, e.g. connection notices; never persisted */
  transient?: boolean
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export const CONNECTION_LOST = 'Request failed: connection to HANIEL lost'
export const LOG_KEY = 'haniel-log-v1'
export const MAX_EXCHANGES = 10

const KINDS: EntryKind[] = ['user', 'answer', 'notice']

export function makeEntry(kind: EntryKind, text: string, extra: Partial<LogEntry> = {}): LogEntry {
  return { id: crypto.randomUUID(), kind, text, ts: Date.now(), ...extra }
}

export function buildHistory(log: LogEntry[], newText: string): ChatMessage[] {
  const convo: ChatMessage[] = log
    .filter((e) => e.kind !== 'notice')
    .map((e) => ({ role: e.kind === 'user' ? 'user' : 'assistant', content: e.text }))
  return [...convo.slice(-MAX_EXCHANGES * 2), { role: 'user', content: newText }]
}

function isEntry(v: unknown): v is LogEntry {
  if (!v || typeof v !== 'object') return false
  const e = v as Record<string, unknown>
  return typeof e.id === 'string' && typeof e.text === 'string' && KINDS.includes(e.kind as EntryKind)
}

export function loadLog(storage: Storage = window.localStorage): LogEntry[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(LOG_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isEntry) : []
  } catch {
    return []
  }
}

export function saveLog(log: LogEntry[], storage: Storage = window.localStorage): void {
  try {
    storage.setItem(LOG_KEY, JSON.stringify(log.filter((e) => !e.pending && !e.transient)))
  } catch {
    // Storage full or unavailable: the log simply isn't persisted.
  }
}
