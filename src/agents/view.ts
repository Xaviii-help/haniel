// The agents in the core: golden nodes joined to it by thin lines, lit by what they are really doing.
import { AGENTS, type Agent, type AgentId } from './agents'
import { placeAgents } from './layout'
import { SKILL_REGISTRY } from './skills'
import type { Task, Team } from './team'

const TASK_LABEL: Record<Task['state'], string> = {
  queued: 'QUEUED', planning: 'PLANNING', working: 'WORKING', combining: 'COMBINING RESULTS', completed: 'COMPLETED', failed: 'FAILED', cancelled: 'CANCELLED',
}
const NS = 'http://www.w3.org/2000/svg'
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}

export interface AgentsViewOptions {
  host: HTMLElement
  panel: HTMLElement
  tasks: HTMLElement
  team: Team
  center: () => { cx: number; cy: number; R: number }
  click: () => void
}

export class AgentsView {
  private open = false
  private picked: AgentId | null = null
  private openTask: string | null = null
  private svg = document.createElementNS(NS, 'svg')
  private nodes = new Map<AgentId, { button: HTMLButtonElement; line: SVGLineElement; state: HTMLElement }>()
  private o: AgentsViewOptions

  constructor(o: AgentsViewOptions) {
    this.o = o
    this.svg.setAttribute('aria-hidden', 'true')
    o.host.append(this.svg)
    for (const a of AGENTS) {
      const line = document.createElementNS(NS, 'line')
      this.svg.append(line)
      const button = el('button', 'agent-node')
      button.type = 'button'
      const state = el('span', 'st')
      button.append(el('span', 'sym', a.symbol), el('span', 'nm', a.name), state)
      button.addEventListener('click', () => { o.click(); this.pick(this.picked === a.id ? null : a.id) })
      o.host.append(button)
      this.nodes.set(a.id, { button, line, state })
    }
    addEventListener('resize', () => this.place())
    this.render()
  }

  get isOpen() { return this.open }
  toggle(on = !this.open) {
    this.open = on
    if (!on) this.picked = null
    this.render()
  }

  private pick(id: AgentId | null) {
    this.picked = id
    if (id) this.open = true
    this.render()
  }

  private place() {
    const { cx, cy, R } = this.o.center()
    const spots = placeAgents(AGENTS.length, cx, cy, R, innerWidth)
    AGENTS.forEach((a, i) => {
      const { x, y } = spots[i]
      const n = this.nodes.get(a.id)!
      n.button.style.left = `${x}px`
      n.button.style.top = `${y}px`
      const k = Math.hypot(x - cx, y - cy) || 1
      const at = (dist: number) => [cx + ((x - cx) / k) * dist, cy + ((y - cy) / k) * dist]
      const [x1, y1] = at(R * 0.4), [x2, y2] = at(k - 27)
      for (const [key, v] of [['x1', x1], ['y1', y1], ['x2', x2], ['y2', y2]] as const) n.line.setAttribute(key, String(v))
    })
  }

  render() {
    const { team } = this.o
    const working = team.active
    this.o.host.hidden = !this.open && !working
    this.place()
    for (const a of AGENTS) {
      const n = this.nodes.get(a.id)!
      const state = team.agentState(a.id)
      const on = team.isEnabled(a.id)
      const label = on || state !== 'IDLE' ? state : 'OFF'
      n.button.hidden = !this.open && state === 'IDLE' // while working, only the agents taking part
      n.line.style.display = n.button.hidden ? 'none' : ''
      n.button.dataset.state = label
      n.line.dataset.state = label
      n.state.textContent = label
      n.button.setAttribute('aria-label', `${a.name} agent: ${label.toLowerCase()}`)
      n.button.setAttribute('aria-expanded', String(this.picked === a.id))
    }
    this.renderPanel()
    this.renderTasks()
  }

  private renderPanel() {
    const { panel, team } = this.o
    const a = AGENTS.find((x) => x.id === this.picked)
    panel.hidden = !a
    if (!a) return
    const skills = SKILL_REGISTRY.filter((s) => a.permissions.includes(s.permission))
    const last = team.lastStep(a.id)
    const toggle = el('button', 'link', team.isEnabled(a.id) ? 'Switch off' : 'Switch on')
    toggle.type = 'button'
    toggle.addEventListener('click', () => { this.o.click(); team.setEnabled(a.id, !team.isEnabled(a.id)) })
    const close = el('button', 'close', '×')
    close.type = 'button'
    close.setAttribute('aria-label', 'Close')
    close.addEventListener('click', () => this.pick(null))
    panel.replaceChildren(close, el('div', 't', `${a.symbol} ${a.jp} (${a.name} Agent)`), el('p', '', a.description),
      this.row('MAY USE', skills.map((s) => s.name).join(', ') || 'Thinking only'),
      this.row('STATE', team.isEnabled(a.id) ? team.agentState(a.id) : 'OFF'), toggle)
    if (last) {
      panel.append(el('div', 'sub', `LAST TASK: ${last.task}`))
      panel.append(el('div', 'out', last.output ?? `Failed: ${last.error}`))
    }
  }

  private row(k: string, v: string) {
    const r = el('div', 'row', `${k} `)
    r.append(el('b', '', v))
    return r
  }

  private renderTasks() {
    const { tasks, team } = this.o
    tasks.hidden = !this.open
    if (!this.open) return
    tasks.replaceChildren(el('div', 't', '《 任務 (Tasks) 》'))
    if (!team.tasks.length) tasks.append(el('p', 'dim', 'No tasks yet. Try: “Research the best way to…” or “Compare … and …”.'))
    for (const t of team.tasks.slice(0, 8)) {
      const item = el('div', 'task')
      item.dataset.state = t.state
      const head = el('button', 'head', t.request)
      head.type = 'button'
      head.setAttribute('aria-expanded', String(this.openTask === t.id))
      head.addEventListener('click', () => { this.openTask = this.openTask === t.id ? null : t.id; this.render() })
      const secs = Math.round(((t.endedAt ?? Date.now()) - t.createdAt) / 1000)
      const meta = el('div', 'meta', `${TASK_LABEL[t.state]} · ${secs}s`)
      item.append(head, meta)
      if (['queued', 'planning', 'working', 'combining'].includes(t.state)) {
        const stop = el('button', 'link', 'Cancel')
        stop.type = 'button'
        stop.addEventListener('click', () => { this.o.click(); team.cancel(t.id) })
        meta.append(' ', stop)
      }
      if (this.openTask === t.id || t.state === 'working') {
        for (const s of t.steps) {
          const agent = AGENTS.find((x) => x.id === s.agent) as Agent
          item.append(el('div', 'step', `${agent.symbol} ${agent.name}: ${s.state}${s.error ? ` (${s.error})` : ''}`))
          if (this.openTask === t.id) item.append(el('div', 'out', s.output ?? s.task))
        }
        if (t.error) item.append(el('div', 'step', t.error))
      }
      tasks.append(item)
    }
  }
}
