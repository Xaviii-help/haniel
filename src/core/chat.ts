import type { ResearchEvent } from '../lib/api'
import { buildHistory, CONNECTION_LOST, loadLog, makeEntry, saveLog, type ChatMessage, type LogEntry } from '../lib/conversation'
import { noticeForEvent, type ServerEvent } from '../lib/events'

export interface ChatDeps {
  sendChat: (model: string, messages: ChatMessage[], signal?: AbortSignal) => Promise<string>
  streamResearch: (query: string, model: string, signal?: AbortSignal) => AsyncGenerator<ResearchEvent>
  storage: Storage
}

/** What HANIEL is doing, so the core can react. */
export type Activity =
  | { type: 'start' }
  | { type: 'tool'; tool: string; phase: 'start' | 'end' }
  | { type: 'answer'; text: string }
  | { type: 'error'; text: string }

/** The conversation, without any UI: send, receive, persist, report activity. */
export class ChatSession {
  log: LogEntry[]
  busy = false
  startedAt = 0
  private abort: AbortController | null = null
  private lost = false
  private deps: ChatDeps
  private onActivity: (a: Activity) => void
  private onChange: (log: LogEntry[]) => void

  constructor(deps: ChatDeps, onActivity: (a: Activity) => void, onChange: (log: LogEntry[]) => void) {
    this.deps = deps
    this.onActivity = onActivity
    this.onChange = onChange
    this.log = loadLog(deps.storage)
  }

  private update(fn: (prev: LogEntry[]) => LogEntry[]) {
    this.log = fn(this.log)
    saveLog(this.log, this.deps.storage)
    this.onChange(this.log)
  }

  private notice(text: string, tone: 'info' | 'error' = 'info') {
    this.update((prev) => [...prev, makeEntry('notice', text, { tone })])
  }

  /** Adds a finished entry from outside a normal request, such as a report from the agents. */
  add(kind: 'user' | 'answer' | 'notice', text: string, label?: string) {
    // stays above the live "Analysing…" line if a question is being answered meanwhile
    const entry = makeEntry(kind, text, label ? { label } : {})
    this.update((prev) => { const live = prev.findIndex((e) => e.pending); return live < 0 ? [...prev, entry] : [...prev.slice(0, live), entry, ...prev.slice(live)] })
  }

  /** Returns false when nothing was sent (empty, no model, or already busy). */
  send(raw: string, model: string | null, deepResearch: boolean): boolean {
    const text = raw.trim()
    if (!text || !model || this.busy) return false

    const history = buildHistory(this.log, text)
    const pending = makeEntry('notice', 'Analysing…', { pending: true })
    this.busy = true
    this.startedAt = Date.now()
    this.lost = false
    const controller = new AbortController()
    this.abort = controller
    this.update((prev) => [...prev, makeEntry('user', text), pending])
    this.onActivity({ type: 'start' })
    const dropPending = () => this.update((prev) => prev.filter((e) => e.id !== pending.id))

    const run = async () => {
      if (!deepResearch) {
        const answer = (await this.deps.sendChat(model, history, controller.signal)) || '(no reply)'
        dropPending()
        this.update((prev) => [...prev, makeEntry('answer', answer)])
        this.onActivity({ type: 'answer', text: answer })
        return
      }
      this.onActivity({ type: 'tool', tool: 'research', phase: 'start' })
      let report = ''
      for await (const ev of this.deps.streamResearch(text, model, controller.signal)) {
        if (ev.type === 'search_call') {
          const q = (ev.arguments as { query?: unknown } | undefined)?.query
          if (typeof q === 'string') {
            this.notice(`Searching: ${q}`)
            this.onActivity({ type: 'tool', tool: 'web_search', phase: 'start' })
          }
        } else if (ev.type === 'search_result' && typeof ev.num_hits === 'number') {
          this.notice(`Found ${ev.num_hits} sources.`)
        } else if (ev.type === 'synthesis' && typeof ev.text === 'string') {
          report += ev.text
        } else if (ev.type === 'error') {
          throw new Error(typeof ev.message === 'string' ? ev.message : 'Research failed')
        }
      }
      const answer = report || '(no report)'
      dropPending()
      this.update((prev) => [...prev, makeEntry('answer', answer, { label: 'Research Report' })])
      this.onActivity({ type: 'answer', text: answer })
    }

    run()
      .catch((err: unknown) => {
        if (controller.signal.aborted && !this.lost) {
          dropPending()
          return
        }
        dropPending()
        const message = this.lost ? CONNECTION_LOST : err instanceof Error ? err.message : 'Request failed'
        this.notice(message, 'error')
        this.onActivity({ type: 'error', text: message })
      })
      .finally(() => {
        this.busy = false
        this.abort = null
        this.onChange(this.log)
      })
    return true
  }

  /** A live server event; only counts while our own request is running. */
  toolEvent(ev: ServerEvent): void {
    if (!this.busy) return
    const text = noticeForEvent(ev)
    if (!text) return
    this.notice(text)
    const tool = ev.data.tool as string
    this.onActivity({ type: 'tool', tool, phase: ev.type === 'tool_call_end' ? 'end' : 'start' })
  }

  /** The server stopped answering while we wait: stop instead of hanging. */
  serverLost(): void {
    if (!this.busy || !this.abort) return
    this.lost = true
    this.abort.abort()
  }

  /** Stop the current request without an error. */
  cancel(): void {
    this.abort?.abort()
  }

  clear(): void {
    if (this.busy) return
    this.update(() => [])
  }
}
