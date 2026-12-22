// Closing apps, the way clicking the X does: the program is asked to close and can still offer to save.
// Nothing is ever ended by force, and only programs with a window of their own can be asked.
import { execFile } from 'node:child_process'
import { matchApps, pickChoice } from './apps.ts'

export interface OpenWindow { pid: number; hwnd: number; proc: string; about: string; title: string }
export type CloseResult = { status: 'none' } | { status: 'choose'; names: string[] } | {
  status: 'done'
  closed: string[]
  /** the window is gone, but the program lives on (usually by the clock) */
  background: string[]
  /** still there: probably asking about unsaved work */
  waiting: string[]
}

export function parseWindows(json: string): OpenWindow[] {
  let raw: unknown
  try { raw = JSON.parse(json) } catch { return [] }
  return [raw].flat().filter((w): w is OpenWindow => {
    const o = (w ?? {}) as OpenWindow
    return Number.isInteger(o.pid) && Number.isInteger(o.hwnd) && typeof o.proc === 'string' && typeof o.about === 'string' && typeof o.title === 'string'
  })
}

interface RunningApp { name: string; names: string[]; windows: OpenWindow[] }

/** One entry per program. Window titles only count where they name the app: a browser's title is just the open page. */
function group(windows: OpenWindow[]): RunningApp[] {
  const apps = new Map<string, RunningApp>()
  for (const w of windows) {
    const titled = /^(ApplicationFrameHost|javaw?)$/i.test(w.proc)
    const name = titled ? w.title : /^explorer$/i.test(w.proc) ? 'File Explorer' : w.about || w.proc
    const key = titled ? `${w.proc}|${w.title}` : w.proc
    const a = apps.get(key) ?? { name, names: titled ? [name] : [name, w.proc], windows: [] }
    a.windows.push(w)
    apps.set(key, a)
  }
  return [...apps.values()]
}

function match(query: string, apps: RunningApp[]): RunningApp[] {
  const ids = matchApps(query, apps.flatMap((a, i) => a.names.map((name) => ({ name, id: String(i) })))).map((m) => Number(m.id))
  return [...new Set(ids)].map((i) => apps[i])
}

const CHOICE_MS = 60000

export class AppCloser {
  private choices: { apps: RunningApp[]; until: number } | null = null
  private o: { list: () => Promise<string>; close: (windows: { hwnd: number; pid: number }[]) => Promise<string>; now?: () => number }
  constructor(o: AppCloser['o']) { this.o = o }
  private now() { return (this.o.now ?? Date.now)() }

  async close(query: string): Promise<CloseResult> {
    this.choices = null
    const running = group(parseWindows(await this.o.list()))
    const whole = match(query, running)
    if (whole.length === 1) return this.ask(whole)
    if (whole.length) {
      const apps = whole.slice(0, 4)
      this.choices = { apps, until: this.now() + CHOICE_MS }
      return { status: 'choose', names: apps.map((a) => a.name) }
    }
    const parts = query.split(/\s*,\s*(?:and\s+)?|\s+(?:and|at|saka)\s+/i).filter(Boolean)
    if (parts.length < 2 || parts.length > 4) return { status: 'none' }
    const each = parts.map((p) => match(p, running))
    return each.every((m) => m.length === 1) ? this.ask([...new Set(each.flat())]) : { status: 'none' }
  }

  /** The reply to "which one?". */
  async choose(answer: string): Promise<CloseResult> {
    const c = this.choices
    this.choices = null
    if (!c || this.now() > c.until) return { status: 'none' }
    const i = pickChoice(answer, c.apps.map((a) => a.name))
    return i < 0 ? { status: 'none' } : this.ask([c.apps[i]])
  }

  private async ask(apps: RunningApp[]): Promise<CloseResult> {
    const out = await this.o.close(apps.flatMap((a) => a.windows.map(({ hwnd, pid }) => ({ hwnd, pid }))))
    let left: { hwnd?: unknown; pid?: unknown } | null = null
    try { left = JSON.parse(out) } catch { /* unknown: not claimed as closed */ }
    const hwnds = left && [left.hwnd ?? []].flat(), pids = left && [left.pid ?? []].flat()
    const result = { status: 'done' as const, closed: [] as string[], background: [] as string[], waiting: [] as string[] }
    for (const a of apps) {
      const open = !hwnds || !pids || a.windows.some((w) => hwnds.includes(w.hwnd))
      // these hosts always keep running, whatever window they showed
      const alive = !open && !/^(ApplicationFrameHost|explorer)$/i.test(a.windows[0].proc) && a.windows.some((w) => pids!.includes(w.pid))
      result[open ? 'waiting' : alive ? 'background' : 'closed'].push(a.name)
    }
    return result
  }
}

const WIN32 = `[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public class HApps {
  delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint c);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static string Title(IntPtr h) { var s = new StringBuilder(300); GetWindowText(h, s, 300); return s.ToString(); }
  public static string Class(IntPtr h) { var s = new StringBuilder(200); GetClassName(h, s, 200); return s.ToString(); }
  // what the taskbar would show: visible, titled, not owned by another window, not a tool window, not hidden by Windows
  public static bool IsApp(IntPtr h) {
    int cloaked = 0; DwmGetWindowAttribute(h, 14, out cloaked, 4);
    return IsWindowVisible(h) && cloaked == 0 && GetWindow(h, 4) == IntPtr.Zero && (GetWindowLong(h, -20) & 0x80) == 0 && Title(h) != "";
  }
  public static List<IntPtr> All() { var r = new List<IntPtr>(); EnumWindows((h, l) => { if (IsApp(h)) r.Add(h); return true; }, IntPtr.Zero); return r; }
}
'@
`

const listScript = `${WIN32}
$mine = [int]$env:HANIEL_PID
$out = foreach ($h in [HApps]::All()) {
  $id = [HApps]::Pid($h); if ($id -eq $mine) { continue }
  $p = Get-Process -Id $id -ErrorAction SilentlyContinue; if (-not $p) { continue }
  # the desktop and taskbar belong to explorer too: only its folder windows may close
  if ($p.ProcessName -eq 'explorer' -and [HApps]::Class($h) -ne 'CabinetWClass') { continue }
  if ($p.ProcessName -in 'TextInputHost', 'ShellExperienceHost', 'StartMenuExperienceHost', 'SearchHost', 'LockApp', 'winlogon', 'csrss', 'dwm') { continue }
  $about = ''; try { $about = "$($p.MainModule.FileVersionInfo.FileDescription)".Trim() } catch { }
  @{ pid = [int]$id; hwnd = [long]$h; proc = $p.ProcessName; about = $about; title = [HApps]::Title($h) }
}
ConvertTo-Json -Compress -InputObject @($out)`

/** Asks each window to close, then waits a moment and reports which windows and programs are still there. */
export const closeScript = `${WIN32}
$targets = @(ConvertFrom-Json $env:HANIEL_WINDOWS | ForEach-Object { $_ })
foreach ($t in $targets) {
  $h = [IntPtr][long]$t.hwnd
  if ([HApps]::Pid($h) -eq [uint32]$t.pid) { [void][HApps]::PostMessage($h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) }
}
for ($i = 0; $i -lt 16; $i++) {
  Start-Sleep -Milliseconds 200
  $hw = @($targets | Where-Object { $h = [IntPtr][long]$_.hwnd; [HApps]::Pid($h) -eq [uint32]$_.pid -and [HApps]::IsApp($h) } | ForEach-Object { [long]$_.hwnd })
  $ids = @($targets | ForEach-Object { [int]$_.pid } | Select-Object -Unique | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue })
  if (-not $hw.Count -and (-not $ids.Count -or $i -ge 9)) { break }
}
ConvertTo-Json -Compress -InputObject @{ hwnd = $hw; pid = $ids }`

function powershell(script: string, env: Record<string, string>): Promise<string> {
  return new Promise((done) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 15000, env: { ...process.env, ...env } }, (err, out) => done(err ? '' : out))
  })
}
export const listWindows = (mine: number) => powershell(listScript, { HANIEL_PID: String(mine) })
export const closeWindows = (w: { hwnd: number; pid: number }[]) => powershell(closeScript, { HANIEL_WINDOWS: JSON.stringify(w) })
