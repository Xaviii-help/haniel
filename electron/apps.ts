// Opening installed apps. HANIEL can only start entries from Windows' own Start list (which includes
// Steam games): never a command, a file path or a web address, and never an (un)installer.
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

export interface InstalledApp { name: string; id: string }
export type OpenResult = { status: 'opened' | 'failed' | 'choose'; names: string[] } | { status: 'none' }

const NOT_APPS = /\b(un)?install|^(readme|samples|website)$|\b(website|help|manuals?|documentation|docs|release notes|faqs|reference|support center|bonus content)\b|^(visit|what is new)\b/i
const NOT_PROGRAMS = /^https?:|\.(pdf|txt|html?|chm|url|md|rtf)$/i

/** From `Get-StartApps | ConvertTo-Json`. "Get Help" is a real Windows app, but also not worth opening by accident. */
export function parseApps(json: string): InstalledApp[] {
  let raw: unknown
  try { raw = JSON.parse(json) } catch { return [] }
  const seen = new Set<string>()
  return [raw].flat().flatMap((x) => {
    const { Name: name, AppID: id } = (x ?? {}) as { Name?: unknown; AppID?: unknown }
    if (typeof name !== 'string' || typeof id !== 'string' || !name || !id || NOT_APPS.test(name) || NOT_PROGRAMS.test(id) || seen.has(name)) return []
    seen.add(name)
    return [{ name, id }]
  })
}

const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
const compact = (s: string) => words(s).join('')
const ALIASES: Record<string, string> = { vscode: 'visualstudiocode', cmd: 'commandprompt', explorer: 'fileexplorer', files: 'fileexplorer', ps: 'photoshop', roblox: 'robloxplayer' }

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** The apps a spoken name could mean, from the strictest kind of match that finds any. */
export function matchApps(query: string, apps: InstalledApp[]): InstalledApp[] {
  const asked = compact(query)
  if (asked.length < 2) return []
  const exact = apps.filter((a) => compact(a.name) === asked)
  if (exact.length) return exact
  const alias = ALIASES[asked]
  const q = alias && apps.some((a) => compact(a.name).includes(alias)) ? alias : asked
  const said = words(query)
  const tiers: ((a: InstalledApp) => boolean)[] = [
    (a) => compact(a.name) === q,
    (a) => q !== asked && compact(a.name).startsWith(q), // what people mean by the short name
    (a) => { const w = words(a.name); return said.every((x) => w.includes(x)) },
    (a) => q.length >= 3 && compact(a.name).startsWith(q),
    (a) => q.length >= 5 && compact(a.name).includes(q),
    (a) => q.length >= 5 && distance(compact(a.name), q) <= (q.length >= 9 ? 2 : 1), // misheard
  ]
  for (const fits of tiers) { const found = apps.filter(fits); if (found.length) return found }
  return []
}

export function launchTarget(app: InstalledApp): { url: string } | { shell: string } | null {
  if (/^steam:\/\/rungameid\/\d+$/.test(app.id)) return { url: app.id }
  if (/^[a-z][a-z0-9+.-]+:\/\//i.test(app.id)) return null
  return { shell: `shell:AppsFolder\\${app.id}` }
}

export interface Shortcut { name: string; target: string }

/** Names in the Start menu whose program is gone (an update or uninstall can leave the shortcut behind). */
export function deadNames(links: Shortcut[], exists: (path: string) => boolean = existsSync): Set<string> {
  const alive = new Set<string>(), dead = new Set<string>()
  // only a full path on a drive can be checked; everything else is given the benefit of the doubt
  for (const l of links) (/^[a-z]:\\/i.test(l.target) && !exists(l.target) ? dead : alive).add(l.name)
  return new Set([...dead].filter((n) => !alive.has(n)))
}

const known = new Map<string, { at: number; target: string }>()

/** Reading a shortcut takes a while, so this pauses between them (the app stays responsive) and rereads only changed ones. */
export async function startMenuLinks(roots: string[], target: (file: string) => string): Promise<Shortcut[]> {
  const out: Shortcut[] = []
  for (const root of roots) {
    let files: string[]
    try { files = readdirSync(root, { recursive: true, encoding: 'utf-8' }) } catch { continue }
    for (const f of files) {
      if (!/\.lnk$/i.test(f)) continue
      const file = join(root, f)
      try {
        const at = statSync(file).mtimeMs
        if (known.get(file)?.at !== at) {
          await new Promise((r) => setTimeout(r, 5))
          known.set(file, { at, target: target(file) })
        }
        out.push({ name: f.replace(/^.*[\\/]/, '').slice(0, -4), target: known.get(file)!.target })
      } catch { /* unreadable: left alone */ }
    }
  }
  return out
}

export function readStartApps(): Promise<string> {
  return new Promise((done) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress'],
      { windowsHide: true, timeout: 15000, maxBuffer: 4e6 }, (err, out) => done(err ? '' : out))
  })
}

const ORDINALS = [/\b(first|1st|one)\b/i, /\b(second|2nd|two)\b/i, /\b(third|3rd|three)\b/i, /\b(fourth|4th|four)\b/i]
const CHOICE_MS = 60000

/** Which of the offered names an answer like "the second one" or "the launcher" means; -1 when none. */
export function pickChoice(answer: string, names: string[]): number {
  if (words(answer).length > 6) return -1
  const said = answer.replace(/^\W*(open|launch|close|the)\b/gi, '').replace(/\b(the|one|please|app)\b/gi, ' ')
  const named = matchApps(said, names.map((name, i) => ({ name, id: String(i) })))
  if (named.length === 1) return Number(named[0].id)
  const ordinal = answer.replace(/\b(first|second|third|fourth|1st|2nd|3rd|4th)\s+one\b/gi, '$1')
  const nth = ORDINALS.findIndex((re) => re.test(ordinal))
  return nth < names.length ? nth : -1
}

export class AppLauncher {
  private apps: InstalledApp[] = []
  private choices: { apps: InstalledApp[]; until: number } | null = null
  private o: { list: () => Promise<string>; start: (app: InstalledApp) => Promise<boolean>; /** names whose program is missing */ dead?: () => Promise<Set<string>>; now?: () => number }

  constructor(o: AppLauncher['o']) { this.o = o }
  private now() { return (this.o.now ?? Date.now)() }

  async refresh() {
    const [raw, dead] = await Promise.all([this.o.list(), this.o.dead?.() ?? new Set<string>()])
    const found = parseApps(raw)
    if (found.length) this.apps = found.filter((a) => !dead.has(a.name))
  }

  async open(query: string): Promise<OpenResult> {
    this.choices = null
    let found = this.find(query)
    if (!found) { await this.refresh(); found = this.find(query) } // first use, or installed since
    if (!found) return { status: 'none' }
    if (found.sure) return this.start(found.apps)
    const apps = found.apps.slice(0, 4)
    this.choices = { apps, until: this.now() + CHOICE_MS }
    return { status: 'choose', names: apps.map((a) => a.name) }
  }

  /** The reply to "which one?"; anything else is left for the conversation. */
  async choose(answer: string): Promise<OpenResult> {
    const c = this.choices
    this.choices = null
    if (!c || this.now() > c.until) return { status: 'none' }
    const i = pickChoice(answer, c.apps.map((a) => a.name))
    return i < 0 ? { status: 'none' } : this.start([c.apps[i]])
  }

  private find(query: string): { apps: InstalledApp[]; sure: boolean } | null {
    const whole = matchApps(query, this.apps)
    if (whole.length) return { apps: whole, sure: whole.length === 1 }
    const parts = query.split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).filter(Boolean)
    if (parts.length < 2 || parts.length > 4) return null
    const each = parts.map((p) => matchApps(p, this.apps))
    return each.every((m) => m.length === 1) ? { apps: each.flat(), sure: true } : null
  }

  private async start(apps: InstalledApp[]): Promise<OpenResult> {
    const ok = await Promise.all(apps.map((a) => this.o.start(a)))
    const failed = apps.filter((_, i) => !ok[i])
    return failed.length ? { status: 'failed', names: failed.map((a) => a.name) } : { status: 'opened', names: apps.map((a) => a.name) }
  }
}
