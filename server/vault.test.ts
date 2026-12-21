// @vitest-environment node
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { Vault, extractLinks, safeName } from './vault.ts'

let dir = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'haniel-vault-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))
const put = (rel: string, text: string) => {
  mkdirSync(join(dir, rel, '..'), { recursive: true })
  writeFileSync(join(dir, rel), text, 'utf-8')
}

test('wikilinks are found, with aliases, headings and embeds reduced to the note name', () => {
  expect(extractLinks('See [[Exam Plan]], [[Math#Week 2|maths]] and ![[Diagram.png]] and [[exam plan]].'))
    .toEqual(['Exam Plan', 'Math', 'Diagram.png'])
})

test('the graph lists every note, marks HANIEL memories, and links notes by wikilink', () => {
  put('School/Math.md', '# Math\nAlgebra notes. Related: [[Exam Plan]]')
  put('Exam Plan.md', 'Test on Friday.')
  put('HANIEL/Master.md', 'The person HANIEL serves.')
  put('HANIEL/Likes short answers.md', '---\ncreated: 2026-12-21\n---\nMaster prefers short answers. [[Master]]')
  put('.obsidian/workspace.json', '{}')
  put('notes.txt', 'not markdown')
  const g = new Vault(dir).graph()
  const ids = g.nodes.map((n) => n.id).sort()
  expect(ids).toEqual(['Exam Plan.md', 'HANIEL/Likes short answers.md', 'HANIEL/Master.md', 'School/Math.md'])
  const memory = g.nodes.find((n) => n.id === 'HANIEL/Likes short answers.md')!
  expect(memory).toMatchObject({ title: 'Likes short answers', kind: 'memory' })
  expect(g.nodes.find((n) => n.id === 'School/Math.md')!.kind).toBe('note')
  expect(g.links).toContainEqual({ source: 'School/Math.md', target: 'Exam Plan.md' })
  expect(g.links).toContainEqual({ source: 'HANIEL/Likes short answers.md', target: 'HANIEL/Master.md' })
})

test('links to notes that do not exist are left out of the graph', () => {
  put('A.md', '[[Nowhere]] and [[B]]')
  put('B.md', 'b')
  expect(new Vault(dir).graph().links).toEqual([{ source: 'A.md', target: 'B.md' }])
})

test('an empty or missing vault is an empty graph, not an error', () => {
  expect(new Vault(join(dir, 'missing')).graph()).toEqual({ nodes: [], links: [] })
})

test('reading a note returns its text; paths outside the vault are refused', () => {
  put('A.md', 'hello')
  const v = new Vault(dir)
  expect(v.read('A.md')).toBe('hello')
  expect(v.read('../secret.md')).toBeNull()
  expect(v.read('C:/Windows/win.ini')).toBeNull()
  expect(v.read('A.txt')).toBeNull()
})

test('search ranks notes by how well they match, titles counting most, and ignores filler words', () => {
  put('Exam Plan.md', 'Revise algebra every night.')
  put('Groceries.md', 'eggs, milk, the bread')
  put('Diary.md', 'The exam is stressful. Exam exam.')
  const hits = new Vault(dir).search('when is my exam?', 3)
  expect(hits.map((h) => h.id)).toEqual(['Exam Plan.md', 'Diary.md'])
  expect(hits[0].excerpt.length).toBeLessThanOrEqual(400)
  expect(new Vault(dir).search('the a is', 3)).toEqual([])
})

test('remembering writes a dated note in the HANIEL folder, linked to Master and to notes it mentions', () => {
  put('Exam Plan.md', 'x')
  const v = new Vault(dir)
  const saved = v.remember('My exam plan is to revise every night')
  expect(saved.id.startsWith('HANIEL/')).toBe(true)
  const text = readFileSync(join(dir, saved.id), 'utf-8')
  expect(text).toMatch(/^---\ncreated: \d{4}-\d{2}-\d{2}\nsource: HANIEL\n---\n/)
  expect(text).toContain('My exam plan is to revise every night')
  expect(text).toContain('[[Master]]')
  expect(text).toContain('[[Exam Plan]]')
  expect(existsSync(join(dir, 'HANIEL', 'Master.md'))).toBe(true)
})

test('remembering the same title twice keeps both notes', () => {
  const v = new Vault(dir)
  const a = v.remember('I like ramen')
  const b = v.remember('I like ramen')
  expect(a.id).not.toBe(b.id)
})

test('note names drop characters Windows and Obsidian cannot use, and stay short', () => {
  expect(safeName('a/b:c*d?"e<f>g|h[i]j#k^l')).toBe('a b c d e f g h i j k l')
  expect(safeName('x'.repeat(200)).length).toBeLessThanOrEqual(60)
  expect(safeName('   ')).toBe('Memory')
})
