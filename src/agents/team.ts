// The coordinator and task manager: plans a request, runs the agents in order, recovers from failures,
// and hands back one combined answer. No interface code and no model code in here.
import { agentById, AGENTS, type Agent, type AgentId } from './agents'
import { needsAgent } from '../core/quick'
import { parsePlan, type PlanStep } from './plan'

export type StepState = 'ASSIGNED' | 'WORKING' | 'WAITING' | 'COMPLETED' | 'FAILED'
export type TaskState = 'queued' | 'planning' | 'working' | 'combining' | 'completed' | 'failed' | 'cancelled'
export interface Step extends PlanStep { state: StepState; output?: string; error?: string }
export interface Task {
  id: string
  request: string
  byVoice: boolean
  state: TaskState
  steps: Step[]
  createdAt: number
  endedAt?: number
  result?: string
  error?: string
}
export interface TeamDeps {
  plan: (request: string, enabled: string[], signal: AbortSignal) => Promise<string>
  work: (agent: Agent, task: string, inputs: Step[], signal: AbortSignal) => Promise<string>
  combine: (request: string, steps: Step[], byVoice: boolean, signal: AbortSignal) => Promise<string>
  storage: Storage
}
export interface TeamEvents { onChange: () => void; onDone: (t: Task) => void; onFailed: (t: Task) => void }

const STEP_LIMIT_MS = 150000
const KEEP = 20
const TASKS_KEY = 'haniel-tasks-v1'
const OFF_KEY = 'haniel-agents-off-v1'
const ENDED: TaskState[] = ['completed', 'failed', 'cancelled']
const read = (s: Storage, key: string): unknown[] => {
  try { const v = JSON.parse(s.getItem(key) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}

/** Links found by the agent that really searched; addresses other agents mention may be invented. */
export function sourcesOf(steps: Step[]): string[] {
  const found = steps.filter((s) => s.agent === 'research' && s.state === 'COMPLETED').flatMap((s) => (s.output ?? '').match(/https?:\/\/[^\s<>"'\])]+/g) ?? [])
  return [...new Set(found.map((u) => u.replace(/[.,;:!?*]+$/, '')))].slice(0, 6)
}

/** Stops waiting the moment the work is called off, even if the work itself is slow to notice. */
function unlessAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(new Error('Cancelled'))
    if (signal.aborted) return stop()
    signal.addEventListener('abort', stop, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

export class Team {
  /** newest first */
  tasks: Task[]
  private off: Set<string>
  private current: { task: Task; abort: AbortController } | null = null
  private modelBusy: Promise<unknown> = Promise.resolve()
  private deps: TeamDeps
  private events: TeamEvents

  constructor(deps: TeamDeps, events: TeamEvents) {
    this.deps = deps
    this.events = events
    this.tasks = (read(deps.storage, TASKS_KEY) as Task[]).filter((t) => t && typeof t.request === 'string' && Array.isArray(t.steps) && ENDED.includes(t.state))
    this.off = new Set(read(deps.storage, OFF_KEY).filter((x): x is string => typeof x === 'string'))
  }

  get active(): boolean { return !!this.current }
  get running(): Task | null { return this.current?.task ?? null }
  isEnabled(id: AgentId): boolean { return !this.off.has(id) }
  setEnabled(id: AgentId, on: boolean) {
    if (on) this.off.delete(id)
    else this.off.add(id)
    this.changed()
  }

  /** What an agent is really doing now. */
  agentState(id: AgentId): StepState | 'IDLE' {
    const mine = this.current?.task.steps.filter((s) => s.agent === id) ?? []
    return (mine.find((s) => s.state === 'WORKING') ?? mine.find((s) => s.state === 'ASSIGNED') ?? mine.find((s) => s.state === 'WAITING') ?? mine.at(-1))?.state ?? 'IDLE'
  }
  lastStep(id: AgentId): Step | null {
    for (const t of this.tasks) { const s = t.steps.filter((x) => x.agent === id && (x.output || x.error)).at(-1); if (s) return s }
    return null
  }

  start(request: string, byVoice: boolean): Task {
    const task: Task = { id: crypto.randomUUID(), request, byVoice, state: 'queued', steps: [], createdAt: Date.now() }
    this.tasks.unshift(task)
    this.next()
    this.changed()
    return task
  }

  cancel(id: string) {
    const task = this.tasks.find((t) => t.id === id)
    if (!task || ENDED.includes(task.state)) return
    this.end(task, 'cancelled')
    if (this.current?.task === task) this.current.abort.abort()
  }

  private changed() {
    try {
      this.deps.storage.setItem(TASKS_KEY, JSON.stringify(this.tasks.filter((t) => ENDED.includes(t.state)).slice(0, KEEP)))
      this.deps.storage.setItem(OFF_KEY, JSON.stringify([...this.off]))
    } catch { /* not remembered */ }
    this.events.onChange()
  }

  private end(task: Task, state: TaskState, error?: string) {
    task.state = state
    task.endedAt = Date.now()
    if (error) task.error = error
    for (const s of task.steps) if (!['COMPLETED', 'FAILED'].includes(s.state)) { s.state = 'FAILED'; s.error = state === 'cancelled' ? 'Cancelled' : 'Not run' }
    this.changed()
  }

  private next() {
    if (this.current) return
    const task = [...this.tasks].reverse().find((t) => t.state === 'queued')
    if (!task) return
    const abort = new AbortController()
    this.current = { task, abort }
    void this.run(task, abort.signal).finally(() => {
      this.current = null
      this.next()
      this.changed()
      // after the team is free, so an announcement is not mistaken for ongoing work
      if (task.state === 'completed') this.events.onDone(task)
      if (task.state === 'failed') this.events.onFailed(task)
    })
  }

  private async run(task: Task, signal: AbortSignal) {
    try {
      task.state = 'planning'
      this.changed()
      const enabled = AGENTS.filter((a) => this.isEnabled(a.id)).map((a) => a.id)
      if (!enabled.length) throw new Error('All agents are switched off')
      let plan = parsePlan(await unlessAborted(this.deps.plan(task.request, enabled, signal), signal).catch(() => ''), enabled)
      if (signal.aborted) return
      if (!plan.length) {
        // no usable plan: one sensible agent is better than giving up
        const want: AgentId = needsAgent(task.request) || /\bresearch\b/i.test(task.request) ? 'research' : 'analytical'
        plan = [{ agent: enabled.includes(want) ? want : enabled[0], task: task.request, after: [] }]
      }
      task.steps = plan.map((p) => ({ ...p, state: p.after.length ? 'WAITING' : 'ASSIGNED' }))
      task.state = 'working'
      this.changed()

      const runs: Promise<void>[] = []
      task.steps.forEach((step) => {
        runs.push((async () => {
          await Promise.all(step.after.map((n) => runs[n]))
          if (!signal.aborted) await this.runStep(task, step, signal)
        })())
      })
      await Promise.all(runs)
      if (signal.aborted) return
      if (!task.steps.some((s) => s.state === 'COMPLETED')) throw new Error(task.steps[0].error ?? 'No agent finished')

      task.state = 'combining'
      this.changed()
      task.result = await this.withModel(() => unlessAborted(this.deps.combine(task.request, task.steps, task.byVoice, signal), signal))
      if (signal.aborted) return
      if (!task.result.trim()) throw new Error('The combined answer came back empty')
      this.end(task, 'completed')
    } catch (err) {
      if (!signal.aborted) this.end(task, 'failed', err instanceof Error ? err.message : 'Unknown error')
    }
  }

  private async runStep(task: Task, step: Step, signal: AbortSignal) {
    const agent = agentById(step.agent)!
    const inputs = step.after.map((n) => task.steps[n]).filter((s) => s.state === 'COMPLETED')
    step.state = 'ASSIGNED'
    this.changed()
    const attempt = async () => {
      if (signal.aborted) return
      step.state = 'WORKING'
      this.changed()
      for (let tries = 1; ; tries++) {
        const own = new AbortController()
        let late = false
        const stop = () => own.abort()
        signal.addEventListener('abort', stop)
        const timer = setTimeout(() => { late = true; own.abort() }, STEP_LIMIT_MS)
        try {
          const out = (await unlessAborted(this.deps.work(agent, step.task, inputs, own.signal), own.signal)).trim()
          if (signal.aborted) return
          if (!out) throw new Error('No result')
          step.output = out
          step.state = 'COMPLETED'
          break
        } catch (err) {
          if (signal.aborted) return
          if (tries < 2 && !late) continue
          step.error = late ? 'It took too long' : err instanceof Error ? err.message : 'Unknown error'
          step.state = 'FAILED'
          break
        } finally {
          clearTimeout(timer)
          signal.removeEventListener('abort', stop)
        }
      }
      this.changed()
    }
    await (agent.usesModel ? this.withModel(attempt) : attempt())
  }

  /** The graphics card answers one model request at a time, so agents that need it take turns. */
  private withModel<T>(fn: () => Promise<T>): Promise<T> {
    const turn = this.modelBusy.then(fn, fn)
    this.modelBusy = turn.catch(() => {})
    return turn
  }
}
