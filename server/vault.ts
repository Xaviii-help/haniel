// HANIEL's memory: an Obsidian vault (a folder of Markdown notes) read and written on this PC only.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join, relative, resolve, sep } from 'node:path'

export const MEMORY_FOLDER = 'HANIEL'
const HUB = 'Master'
const SKIP_DIRS = new Set(['.obsidian', '.git', '.trash', 'node_modules'])
const MAX_NOTES = 2000
const MAX_BYTES = 512 * 1024

export interface VaultNode {
  /** path inside the vault, with forward slashes, e.g. "School/Math.md" */
  id: string
  title: string
  /** "memory": written by HANIEL (in the HANIEL folder); "note": the user's own */
  kind: 'memory' | 'note'
}
export interface VaultLink { source: string; target: string }
export interface VaultGraph { nodes: VaultNode[]; links: VaultLink[] }
export interface VaultHit { id: string; title: string; excerpt: string; score: number }

/** The note names a text links to with [[wikilinks]], each once, in order. */
export function extractLinks(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const m of text.matchAll(/!?\[\[([^\]\n]+?)\]\]/g)) {
    const name = m[1].split('|')[0].split('#')[0].trim()
    const key = name.toLowerCase()
    if (name && !seen.has(key)) { seen.add(key); out.push(name) }
  }
  return out
}

/** A note name that Windows and Obsidian both accept. */
export function safeName(text: string): string {
  const cleaned = text.replace(/[\\/:*?"<>|[\]#^]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!cleaned) return 'Memory'
  return cleaned.length <= 60 ? cleaned : cleaned.slice(0, 60).replace(/\s+\S*$/, '').trim() || cleaned.slice(0, 60)
}

const STOP = new Set(('a an and are as at be but by do does for from has have he her his how i if in is it its me my ' +
  'of on or our she so than that the their them then there they this to was we were what when where which who why ' +
  'will with you your yours am can could should would about into just also not no yes did').split(' '))
const words = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).filter((w) => w.length > 1 && !STOP.has(w))

function stripFrontmatter(text: string): string {
  return text.startsWith('---\n') ? text.replace(/^---\n[\s\S]*?\n---\n?/, '') : text
}

export class Vault {
  readonly root: string
  constructor(root: string) { this.root = resolve(root) }

  private files(): string[] {
    const out: string[] = []
    const walk = (dir: string) => {
      let entries: import('node:fs').Dirent[]
      try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
      for (const e of entries) {
        if (out.length >= MAX_NOTES) return
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(join(dir, e.name)) }
        else if (e.isFile() && extname(e.name).toLowerCase() === '.md') out.push(join(dir, e.name))
      }
    }
    walk(this.root)
    return out
  }

  private id(abs: string) { return relative(this.root, abs).split(sep).join('/') }
  private node(abs: string): VaultNode {
    const id = this.id(abs)
    return { id, title: basename(abs, extname(abs)), kind: id.startsWith(MEMORY_FOLDER + '/') ? 'memory' : 'note' }
  }
  private text(abs: string): string {
    try { return statSync(abs).size > MAX_BYTES ? '' : readFileSync(abs, 'utf-8') } catch { return '' }
  }

  graph(): VaultGraph {
    const files = this.files()
    const nodes = files.map((f) => this.node(f))
    const byTitle = new Map<string, string>()
    for (const n of nodes) if (!byTitle.has(n.title.toLowerCase())) byTitle.set(n.title.toLowerCase(), n.id)
    const links: VaultLink[] = []
    files.forEach((f, i) => {
      for (const name of extractLinks(this.text(f))) {
        const target = byTitle.get(basename(name, '.md').toLowerCase())
        if (target && target !== nodes[i].id) links.push({ source: nodes[i].id, target })
      }
    })
    return { nodes, links }
  }

  /** A note's text, or null for anything that is not a Markdown note inside the vault. */
  read(id: string): string | null {
    const abs = resolve(this.root, id)
    if (!abs.startsWith(this.root + sep) || extname(abs).toLowerCase() !== '.md' || !existsSync(abs)) return null
    return this.text(abs)
  }

  search(query: string, limit = 3): VaultHit[] {
    const q = [...new Set(words(query))]
    if (!q.length) return []
    const hits: VaultHit[] = []
    for (const f of this.files()) {
      const n = this.node(f)
      const body = stripFrontmatter(this.text(f))
      const title = new Set(words(n.title))
      const counts = new Map<string, number>()
      for (const w of words(body)) counts.set(w, (counts.get(w) ?? 0) + 1)
      let score = 0
      for (const w of q) score += (title.has(w) ? 4 : 0) + Math.min(counts.get(w) ?? 0, 3)
      if (score > 0) hits.push({ id: n.id, title: n.title, score, excerpt: body.replace(/\s+/g, ' ').trim().slice(0, 400) })
    }
    return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit)
  }

  /** Saves a memory as a new note in the HANIEL folder, linked to the Master hub and to notes it names. */
  remember(fact: string): VaultNode {
    const folder = join(this.root, MEMORY_FOLDER)
    mkdirSync(folder, { recursive: true })
    const hub = join(folder, `${HUB}.md`)
    if (!existsSync(hub)) writeFileSync(hub, '# Master\n\nThe person HANIEL looks after. Every memory links here.\n', 'utf-8')

    const lower = fact.toLowerCase()
    const mentions = this.graph().nodes
      .filter((n) => n.kind === 'note' && n.title.length > 2 && lower.includes(n.title.toLowerCase()))
      .map((n) => `[[${n.title}]]`)

    const base = safeName(fact)
    let name = base
    for (let i = 2; existsSync(join(folder, `${name}.md`)); i++) name = `${base} ${i}`
    const date = new Date().toISOString().slice(0, 10)
    const links = [`[[${HUB}]]`, ...mentions].join(' · ')
    const file = join(folder, `${name}.md`)
    writeFileSync(file, `---\ncreated: ${date}\nsource: HANIEL\n---\n${fact}\n\n${links}\n`, 'utf-8')
    return this.node(file)
  }
}
