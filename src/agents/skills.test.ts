import { expect, test, vi } from 'vitest'
import { calculate } from './calculator'
import { agentById, AGENTS } from './agents'
import { SKILL_REGISTRY, useSkill, type SkillContext } from './skills'

test('the calculator is exact and refuses anything that is not arithmetic', () => {
  expect(calculate('25 * 36')).toBe(900)
  expect(calculate('2 + 3 * (4 - 1) ^ 2')).toBe(29)
  expect(calculate('-2 ^ 2')).toBe(-4)
  expect(calculate('2 ^ 3 ^ 2')).toBe(512)
  expect(calculate('sqrt(144) + 10 % 4')).toBe(14)
  expect(calculate('0.1 + 0.2')).toBe(0.3)
  expect(calculate('1,250 × 4 ÷ 2')).toBe(2500)
  for (const bad of ['1 / 0', 'alert(1)', '2 +', '', '(1', 'constructor', '1 2']) expect(() => calculate(bad), bad).toThrow()
})

test('every skill describes itself, and every agent permission belongs to a skill', () => {
  const ids = SKILL_REGISTRY.map((s) => s.id)
  expect(new Set(ids).size).toBe(ids.length)
  for (const s of SKILL_REGISTRY) expect([s.name, s.description, s.input, s.output, s.permission].every(Boolean), s.id).toBe(true)
  expect(AGENTS.map((a) => a.id)).toEqual(['research', 'coding', 'analytical', 'memory', 'system', 'creative'])
  for (const a of AGENTS) for (const p of a.permissions) expect(SKILL_REGISTRY.some((s) => s.permission === p), `${a.id}:${p}`).toBe(true)
})

test('an agent cannot use a skill it has no permission for', async () => {
  const ctx = { webSearch: vi.fn(async () => 'x') } as unknown as SkillContext
  await expect(useSkill(agentById('coding')!, 'web_search', 'roblox', ctx)).rejects.toThrow(/not allowed/i)
  expect(ctx.webSearch).not.toHaveBeenCalled()
  expect(await useSkill(agentById('research')!, 'web_search', 'roblox', ctx)).toBe('x')
  await expect(useSkill(agentById('research')!, 'web_search', '  ', ctx)).rejects.toThrow(/empty/i)
})
