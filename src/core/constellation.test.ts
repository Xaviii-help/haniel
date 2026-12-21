import { expect, test } from 'vitest'
import { layoutGraph } from './constellation'

const nodes = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, title: id, kind: 'note' as const }))
const links = [{ source: 'a', target: 'b' }, { source: 'c', target: 'd' }]
const dist = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y)

test('every note gets a place inside the unit circle', () => {
  const pos = layoutGraph(nodes, links)
  expect(pos.size).toBe(6)
  for (const p of pos.values()) {
    expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true)
    expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(1.0001)
  }
})

test('linked notes end up closer together than unlinked ones', () => {
  const pos = layoutGraph(nodes, links)
  const linked = dist(pos.get('a')!, pos.get('b')!)
  const unlinked = dist(pos.get('a')!, pos.get('f')!)
  expect(linked).toBeLessThan(unlinked)
})

test('the same notes always land in the same places, so the view does not jump on refresh', () => {
  expect([...layoutGraph(nodes, links)]).toEqual([...layoutGraph(nodes, links)])
})

test('no notes, one note, and links to unknown notes are all fine', () => {
  expect(layoutGraph([], []).size).toBe(0)
  const one = layoutGraph([nodes[0]], [{ source: 'a', target: 'zzz' }])
  expect(one.get('a')).toEqual({ x: 0, y: 0 })
})
