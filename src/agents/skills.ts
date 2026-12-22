// The skill registry: what agents can do beyond thinking. Adding a skill means adding one entry here.
import type { Agent } from './agents'
import { calculate } from './calculator'

export type Permission = 'web' | 'calculate' | 'memory.read' | 'system.read'

/** The real functions behind the skills, supplied by the app. */
export interface SkillContext {
  webSearch: (query: string, signal?: AbortSignal) => Promise<string>
  searchMemory: (query: string) => Promise<string>
  diagnostics: () => Promise<string>
}

export interface SkillDef {
  id: string
  name: string
  description: string
  input: string
  output: string
  permission: Permission
  run: (input: string, ctx: SkillContext, signal?: AbortSignal) => Promise<string>
}

export const SKILL_REGISTRY: SkillDef[] = [
  { id: 'web_search', name: 'Web search', permission: 'web', input: 'what to find out', output: 'facts with their sources',
    description: 'Searches the internet.', run: (q, ctx, signal) => ctx.webSearch(q, signal) },
  { id: 'calculator', name: 'Calculator', permission: 'calculate', input: 'an arithmetic expression', output: 'the exact result',
    description: 'Calculates exactly instead of estimating.', run: async (e) => String(calculate(e)) },
  { id: 'memory_search', name: 'Memory search', permission: 'memory.read', input: 'what to remember', output: 'matching notes',
    description: 'Reads the notes in HANIEL\'s memory vault.', run: (q, ctx) => ctx.searchMemory(q) },
  { id: 'system_diagnostics', name: 'System diagnostics', permission: 'system.read', input: 'what to check', output: 'live status',
    description: 'Reads the state of the server and the model.', run: (_q, ctx) => ctx.diagnostics() },
]

/** The only way an agent reaches a skill: permission and input are checked here. */
export async function useSkill(agent: Agent, id: string, input: string, ctx: SkillContext, signal?: AbortSignal): Promise<string> {
  const skill = SKILL_REGISTRY.find((s) => s.id === id)
  if (!skill) throw new Error(`Unknown skill: ${id}`)
  if (!agent.permissions.includes(skill.permission)) throw new Error(`The ${agent.name} agent is not allowed to use ${skill.name}`)
  if (!input.trim()) throw new Error(`${skill.name}: empty input`)
  return skill.run(input.trim().slice(0, 2000), ctx, signal)
}
