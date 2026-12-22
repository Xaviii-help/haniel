import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { needsTeam, parsePlan } from './plan'
import { sourcesOf, Team, type Step, type TeamDeps } from './team'

beforeEach(() => { vi.useFakeTimers(); localStorage.clear() })
afterEach(() => { vi.useRealTimers() })
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

test('only bigger jobs go to the team', () => {
  for (const q of ['Research the best way to implement NPC pathfinding in Roblox', 'Haniel, research budget laptops', 'Compare Rust and Go for a game server', 'Use your agents to plan my week', 'Ask the creative agent for five game names', 'What are the pros and cons of electric cars?'])
    expect(needsTeam(q), q).toBe(true)
  for (const q of ["What's 25 times 36?", 'Explain this programming error', "What's the weather in Manila?", 'hey, how are you?', 'What is an agent?', 'Remember that I like tea', 'Who is a research assistant?'])
    expect(needsTeam(q), q).toBe(false)
})

test('a plan is cleaned up: unknown or disabled agents dropped, order kept valid, at most four steps', () => {
  const on = ['research', 'coding']
  expect(parsePlan('{"steps":[{"agent":"hacker","task":"x","after":[]},{"agent":"research","task":"find","after":[]},{"agent":"coding","task":"judge","after":[1,2,9]}]}', on))
    .toEqual([{ agent: 'research', task: 'find', after: [] }, { agent: 'coding', task: 'judge', after: [0] }])
  expect(parsePlan('not json', on)).toEqual([])
  expect(parsePlan(JSON.stringify({ steps: Array(9).fill({ agent: 'coding', task: 't', after: [] }) }), on)).toHaveLength(4)
})

function setup(plan: unknown, over: Partial<TeamDeps> = {}) {
  const done: { result: string }[] = []
  const calls: string[] = []
  const deps: TeamDeps = {
    plan: async () => JSON.stringify({ steps: plan }),
    work: async (agent, task, inputs) => { calls.push(`${agent.id}:${task}:${inputs.map((i) => i.output).join('+')}`); await new Promise((r) => setTimeout(r, 1000)); return `${agent.id} result` },
    combine: async (_q, steps) => 'combined: ' + steps.map((s) => s.output ?? `(${s.agent} failed)`).join(', '),
    storage: localStorage,
    ...over,
  }
  const team = new Team(deps, { onChange: () => {}, onDone: (t) => done.push({ result: t.result! }), onFailed: (t) => done.push({ result: 'FAILED ' + t.error }) })
  return { team, done, calls }
}
const states = (t: Team) => t.tasks[0].steps.map((s) => s.state)

test('a step waits for what it needs, gets that result, and one combined answer comes back', async () => {
  const { team, done, calls } = setup([{ agent: 'research', task: 'find', after: [] }, { agent: 'coding', task: 'judge', after: [0] }])
  team.start('q', false)
  await tick(10)
  expect(states(team)).toEqual(['WORKING', 'WAITING'])
  expect(team.active).toBe(true)
  await tick(1000)
  expect(states(team)).toEqual(['COMPLETED', 'WORKING'])
  await tick(1100)
  expect(calls[1]).toBe('coding:judge:research result')
  expect(done).toEqual([{ result: 'combined: research result, coding result' }])
  expect(team.tasks[0].state).toBe('completed')
  expect(team.active).toBe(false)
})

test('one model at a time: a second model agent is only assigned, while a non-model agent runs alongside', async () => {
  const { team } = setup([{ agent: 'research', task: 'a', after: [] }, { agent: 'creative', task: 'b', after: [] }, { agent: 'system', task: 'c', after: [] }])
  team.start('q', false)
  await tick(10)
  expect(states(team)).toEqual(['WORKING', 'ASSIGNED', 'WORKING'])
  await tick(1100)
  expect(states(team)).toEqual(['COMPLETED', 'WORKING', 'COMPLETED'])
})

test('a failing agent is tried twice, then the others finish the job without it', async () => {
  let tries = 0
  const { team, done } = setup([{ agent: 'research', task: 'a', after: [] }, { agent: 'coding', task: 'b', after: [0] }], {
    work: async (a) => { if (a.id === 'research') { tries++; throw new Error('no internet') } return 'code ok' },
  })
  team.start('q', false)
  await tick(50)
  expect(tries).toBe(2)
  expect(states(team)).toEqual(['FAILED', 'COMPLETED'])
  expect(team.tasks[0].steps[0].error).toBe('no internet')
  expect(done).toEqual([{ result: 'combined: (research failed), code ok' }])
})

test('when every agent fails the task fails and says why', async () => {
  const { team, done } = setup([{ agent: 'coding', task: 'a', after: [] }], { work: async () => { throw new Error('model unavailable') } })
  team.start('q', false)
  await tick(50)
  expect(done).toEqual([{ result: 'FAILED model unavailable' }])
})

test('an agent that never answers is stopped', async () => {
  const { team, done } = setup([{ agent: 'coding', task: 'a', after: [] }], { work: (_a, _t, _i, signal) => new Promise((_r, no) => signal.addEventListener('abort', () => no(new Error('aborted')))) })
  team.start('q', false)
  await tick(200000)
  expect(done[0].result).toMatch(/took too long/)
})

test('cancel stops the work and nothing is announced; the next task in the queue then runs', async () => {
  const { team, done } = setup([{ agent: 'coding', task: 'a', after: [] }])
  const first = team.start('one', false)
  team.start('two', false)
  await tick(10)
  expect(team.tasks.map((t) => [t.request, t.state])).toEqual([['two', 'queued'], ['one', 'working']])
  team.cancel(first.id)
  await tick(10)
  expect(team.tasks[1].state).toBe('cancelled')
  expect(team.tasks[0].state).toBe('working')
  await tick(1100)
  expect(done).toHaveLength(1)
})

test('a disabled agent is never given work, and the choice and finished tasks are remembered', async () => {
  const plan = vi.fn(async (_q: string, _on: string[]) => JSON.stringify({ steps: [{ agent: 'research', task: 'a', after: [] }, { agent: 'coding', task: 'b', after: [] }] }))
  const { team } = setup([], { plan })
  team.setEnabled('research', false)
  team.start('q', false)
  await tick(1100)
  expect(plan.mock.calls[0][1]).not.toContain('research')
  expect(team.tasks[0].steps.map((s) => s.agent)).toEqual(['coding'])
  const again = setup([]).team
  expect(again.isEnabled('research')).toBe(false)
  expect(again.tasks[0]).toMatchObject({ request: 'q', state: 'completed' })
})

test('work cut off by closing the app is not shown as still running', () => {
  localStorage.setItem('haniel-tasks-v1', JSON.stringify([{ id: 'x', request: 'q', state: 'working', steps: [], createdAt: 1, byVoice: false }]))
  expect(setup([]).team.tasks).toEqual([])
})

test('sources come from what the agents really found, once each, without trailing punctuation', () => {
  const steps = [
    { agent: 'research', task: '', after: [], state: 'COMPLETED', output: 'A (https://a.com/x). B https://b.org/y, again https://a.com/x' },
    { agent: 'coding', task: '', after: [], state: 'COMPLETED', output: 'see https://made-up.dev' },
  ] as Step[]
  expect(sourcesOf(steps)).toEqual(['https://a.com/x', 'https://b.org/y'])
})
