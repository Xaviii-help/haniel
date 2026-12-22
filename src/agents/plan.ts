// Deciding when a request needs the team, and turning the model's plan into a safe list of steps.
import type { AgentId } from './agents'

export interface PlanStep { agent: AgentId; task: string; after: number[] }
const MAX_STEPS = 4

const LEAD = '^(hey |ok |okay )?(haniel,? )?(please |can you |could you |i want you to |i need you to )*'
const TEAM = [
  new RegExp(`${LEAD}(do (some |a )?)?(deep |quick )?research\\b(?! (assistant|paper|job))`, 'i'),
  /\b(use|with|ask|tell|have|let) (your|the|all|my)( \w+)? (agents?|team)\b/i,
  /\bcompare\b.+\b(and|vs\.?|versus|with|to)\b/i,
  /\bpros and cons\b/i,
  /\b(in[- ]depth|thorough|detailed) (analysis|comparison|plan|report)\b/i,
]
export const needsTeam = (request: string): boolean => TEAM.some((re) => re.test(request.trim()))

export function parsePlan(raw: string, enabled: readonly string[]): PlanStep[] {
  let steps: unknown
  try { steps = (JSON.parse(raw) as { steps?: unknown }).steps } catch { return [] }
  if (!Array.isArray(steps)) return []
  const out: PlanStep[] = []
  const at = new Map<number, number>() // position in the model's plan → position in ours
  steps.forEach((s: { agent?: unknown; task?: unknown; after?: unknown }, i) => {
    if (out.length >= MAX_STEPS || !s || typeof s.agent !== 'string' || !enabled.includes(s.agent) || typeof s.task !== 'string' || !s.task.trim()) return
    // only earlier steps can be waited for, so a plan can never lock itself up
    const after = Array.isArray(s.after) ? [...new Set(s.after.map((n) => at.get(n as number)).filter((n): n is number => n !== undefined))] : []
    at.set(i, out.length)
    out.push({ agent: s.agent as AgentId, task: s.task.trim().slice(0, 600), after })
  })
  return out
}
