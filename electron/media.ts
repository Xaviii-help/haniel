// Music controls through Windows' own media controls (the ones behind the volume flyout): they know
// which players are open and what they are doing, need no account, and work with Spotify Free.
import { execFile } from 'node:child_process'

export type MediaAction = 'play' | 'pause' | 'next' | 'previous'
export type MediaResult =
  | { ok: true; app: string; title: string; artist: string; /** a different song than before */ changed: boolean }
  | { ok: false; why: 'none' | 'refused' | 'failed' | /** no play button for it */ 'notfound' }

const ACTIONS: readonly unknown[] = ['play', 'pause', 'next', 'previous']
export const isMediaAction = (a: unknown): a is MediaAction => ACTIONS.includes(a)

/** The song's name as a Spotify search link; text only, never a command. */
export function spotifySearch(query: string): string | null {
  const q = query.trim().slice(0, 150)
  return q ? `spotify:search:${encodeURIComponent(q)}` : null
}

const SESSIONS = `[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Wait-Op($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(4000); $t.Result }
$Manager = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$Props = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
function Get-Song($s) { try { Wait-Op ($s.TryGetMediaPropertiesAsync()) $Props } catch { $null } }
# versions of a song can share a title, so the album counts too (not the length: it changes before the title does)
function Get-Key($song) { "$($song.Title)|$($song.Artist)|$($song.AlbumTitle)" }
function Out-Result($r) { $r | ConvertTo-Json -Compress; exit }
$m = Wait-Op ($Manager::RequestAsync()) $Manager`

export function mediaScript(action: MediaAction, onlySpotify: boolean): string {
  return `$action = '${action}'; $onlySpotify = $${onlySpotify}
${SESSIONS}
$all = @($m.GetSessions() | Where-Object { -not $onlySpotify -or $_.SourceAppUserModelId -match 'spotify' })
$playing = @($all | Where-Object { "$($_.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing' })
$spotify = @($all | Where-Object { $_.SourceAppUserModelId -match 'spotify' })
$current = $m.GetCurrentSession()
$s = if ($action -ne 'play' -and $playing.Count) { $playing[0] } elseif ($spotify.Count) { $spotify[0] } elseif ($all.Count -and $current) { $current } else { $null }
if (-not $s) { Out-Result @{ ok = $false; why = 'none' } }
$before = Get-Key (Get-Song $s)
$op = switch ($action) { 'play' { $s.TryPlayAsync() } 'pause' { $s.TryPauseAsync() } 'next' { $s.TrySkipNextAsync() } 'previous' { $s.TrySkipPreviousAsync() } }
$done = Wait-Op $op ([bool])
if ($action -eq 'pause') { foreach ($o in ($playing | Select-Object -Skip 1)) { [void](Wait-Op ($o.TryPauseAsync()) ([bool])) } }
# the call only says the player heard it: look at what it did
$want = if ($action -eq 'pause') { 'Paused' } else { 'Playing' }
$after = $null
for ($i = 0; $i -lt 20; $i++) {
  Start-Sleep -Milliseconds 150
  $status = "$($s.GetPlaybackInfo().PlaybackStatus)"; $after = Get-Song $s
  if ($action -in 'play', 'pause') { if ($status -eq $want) { break } } elseif ($after.Title -and (Get-Key $after) -ne $before) { break }
}
if (-not $done -or ($action -eq 'play' -and $status -ne 'Playing') -or ($action -eq 'pause' -and $status -eq 'Playing')) { Out-Result @{ ok = $false; why = 'refused' } }
$app = switch -regex ($s.SourceAppUserModelId) { 'spotify' { 'Spotify' } 'chrome' { 'Chrome' } 'edge' { 'Edge' } 'brave' { 'Brave' } default { '' } }
Out-Result @{ ok = $true; app = $app; title = "$($after.Title)"; artist = "$($after.Artist)"; changed = ((Get-Key $after) -ne $before) }`
}

/** The search page to pick from. Among songs only, or a single with five remixes on it could come first. */
export function songSearch(query: string): string | null {
  const link = spotifySearch(query)
  return link && !/\b(playlist|album|mix|radio)\b/i.test(query) ? `${link}:tracks` : link
}

/**
 * Searches Spotify and presses the play button of the best result, the way a screen reader would: through
 * Windows' accessibility interface, without touching the mouse or keyboard. The song arrives as data.
 */
export const songScript = `$song = $env:HANIEL_SONG; $link = $env:HANIEL_SEARCH
if ($link -notlike 'spotify:search:*') { exit }
${SESSIONS}
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type 'using System; using System.Runtime.InteropServices; public class HWin { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); }'
$Element = [Windows.Automation.AutomationElement]
$isButton = New-Object Windows.Automation.PropertyCondition($Element::ControlTypeProperty, [Windows.Automation.ControlType]::Button)
function Get-Window { $p = Get-Process Spotify -ErrorAction SilentlyContinue | Where-Object MainWindowTitle | Select-Object -First 1; if ($p) { $p.MainWindowHandle } else { [IntPtr]::Zero } }
function Get-PlayButtons {
  $h = Get-Window
  if ($h -eq [IntPtr]::Zero) { return }
  try { $Element::FromHandle($h).FindAll('Descendants', $isButton) | Where-Object { $_.Current.Name -match '^\\S+ \\S' -and $_.Current.Name -match '^(Play|Pause) ' } } catch { }
}
function Get-Names($b) { ($b | ForEach-Object { $_.Current.Name -replace '^\\S+ ', '' }) -join '|' }
$words = @([regex]::Matches($song.ToLower(), '[\\p{L}\\p{N}]+') | ForEach-Object Value | Select-Object -Unique)
$walker = [Windows.Automation.TreeWalker]::ControlViewWalker
$isLink = New-Object Windows.Automation.PropertyCondition($Element::ControlTypeProperty, [Windows.Automation.ControlType]::Hyperlink)
$versions = 'instrumental|karaoke|piano|cover|remix|acoustic|live|slowed|sped|nightcore|lofi|hour|tribute|version|acapella|cappella|8d'
function Get-Words($t) { @([regex]::Matches("$t".ToLower(), '[\\p{L}\\p{N}]+') | ForEach-Object Value | Select-Object -Unique) }
function Get-Odd($t) { @(Get-Words $t | Where-Object { $_ -match "^($versions)$" -and $words -notcontains $_ }).Count }
# how well a result fits: words found in its title and artists, less for versions nobody asked for, earlier first
function Get-Score($b, $rank) {
  $title = $b.Current.Name -replace '^\\S+ ', ''
  $by = ''
  try { $row = $walker.GetParent($walker.GetParent($walker.GetParent($b))); $by = @($row.FindAll('Descendants', $isLink) | ForEach-Object { $_.Current.Name }) -join ' ' } catch { }
  $have = Get-Words "$title $by"
  $hit = @($words | Where-Object { $have -contains $_ }).Count / [Math]::Max(1, $words.Count)
  $odd = Get-Odd $title
  [pscustomobject]@{ Button = $b; By = $by; Odd = $odd; Hit = $hit; Score = $hit - 0.3 * [Math]::Min($odd, 2) - 0.01 * $rank }
}
$front = [HWin]::GetForegroundWindow(); $spot = Get-Window
$wasMin = $spot -ne [IntPtr]::Zero -and [HWin]::IsIconic($spot)
$old = if ($spot -ne [IntPtr]::Zero) { Get-Names @(Get-PlayButtons) } else { '' }
Start-Process $link
$pick = $null; $last = ''; $clock = [Diagnostics.Stopwatch]::StartNew()
$limit = if ($spot -eq [IntPtr]::Zero) { 22 } else { 9 }
while ($clock.Elapsed.TotalSeconds -lt $limit -and -not $pick) {
  Start-Sleep -Milliseconds 300
  $buttons = @(Get-PlayButtons); $names = Get-Names $buttons
  # the same list twice in a row means the page has settled; an unchanged page may be a repeated search
  if ($buttons.Count -and $names -eq $last -and ($names -ne $old -or $clock.Elapsed.TotalSeconds -gt 3)) {
    $rank = 0
    $ranked = @($buttons | Select-Object -First 25 | ForEach-Object { Get-Score $_ ($rank++) } | Sort-Object Score -Descending)
    if ($ranked[0].Hit -ge 0.5) { $pick = $ranked[0].Button }
    # nothing fits by name (a misheard title): Spotify's own top result, but only from the new page
    if (-not $pick -and $names -ne $old -and $clock.Elapsed.TotalSeconds -gt 4) { $pick = $buttons[0] }
  }
  $last = $names
}
$found = [bool]$pick
$m = Wait-Op ($Manager::RequestAsync()) $Manager
$s = @($m.GetSessions() | Where-Object { $_.SourceAppUserModelId -match 'spotify' })[0]
$before = if ($s) { Get-Key (Get-Song $s) } else { '' }
if ($found -and $pick.Current.Name -like 'Play *') { try { $pick.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() } catch { $found = $false } }
# showing the search brought Spotify forward: hand the screen back
$spot = Get-Window
if ($found -and $front -ne $spot -and $front -ne [IntPtr]::Zero) {
  $back = [HWin]::SetForegroundWindow($front)
  if ($wasMin -or -not $back) { [void][HWin]::ShowWindow($spot, 6) }
}
if (-not $found) { Out-Result @{ ok = $false; why = 'notfound' } }
for ($i = 0; $i -lt 25; $i++) {
  Start-Sleep -Milliseconds 200
  $s = @($m.GetSessions() | Where-Object { $_.SourceAppUserModelId -match 'spotify' })[0]
  if ($s -and "$($s.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing') {
    $now = Get-Song $s
    # Windows still reports the previous song for a moment; the same title for long means it really is the same song
    if ((Get-Key $now) -eq $before -and $i -lt 15) { continue }
    Start-Sleep -Milliseconds 400; $now = Get-Song $s
    # Spotify sometimes lists a song under its plain name and then plays the instrumental: try the same artist's next match, once
    if ($ranked -and $ranked[0].Button -eq $pick -and -not $ranked[0].Odd -and (Get-Odd $now.Title)) {
      $next = $ranked | Select-Object -Skip 1 | Where-Object { $_.By -eq $ranked[0].By -and -not $_.Odd -and $_.Hit -ge $ranked[0].Hit } | Select-Object -First 1
      $ranked = $null
      if ($next) {
        $before = Get-Key $now
        try { $next.Button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke(); $i = 0; continue } catch { }
      }
    }
    Out-Result @{ ok = $true; app = 'Spotify'; title = "$($now.Title)"; artist = "$($now.Artist)"; changed = $true }
  }
}
Out-Result @{ ok = $false; why = 'refused' }`

export function runScript(script: string, data: Record<string, string> = {}): Promise<string> {
  return new Promise((done) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 40000, env: { ...process.env, ...data } }, (err, out) => done(err ? '' : out))
  })
}

export class MediaControl {
  private o: { run: (script: string, data?: Record<string, string>) => Promise<string>; openSpotify: () => Promise<boolean>; wait?: (ms: number) => Promise<void> }
  constructor(o: MediaControl['o']) { this.o = o }

  async do(action: MediaAction, onlySpotify: boolean): Promise<MediaResult> {
    let r = await this.once(action, onlySpotify)
    if (action !== 'play' || r.ok || r.why !== 'none') return r
    if (!(await this.o.openSpotify())) return r
    const wait = this.o.wait ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
    for (let i = 0; i < 6 && !r.ok; i++) { await wait(2000); r = await this.once(action, true) } // it takes a moment to start
    return r
  }

  /** Finds a song in Spotify and starts it. */
  async playSong(query: string): Promise<MediaResult> {
    const link = songSearch(query)
    return link ? this.read(this.o.run(songScript, { HANIEL_SONG: query, HANIEL_SEARCH: link })) : { ok: false, why: 'failed' }
  }

  private once(action: MediaAction, onlySpotify: boolean) { return this.read(this.o.run(mediaScript(action, onlySpotify))) }

  private async read(output: Promise<string>): Promise<MediaResult> {
    try {
      const r = JSON.parse(await output) as Record<string, unknown>
      if (r.ok === true) return { ok: true, app: String(r.app ?? ''), title: String(r.title ?? ''), artist: String(r.artist ?? ''), changed: r.changed === true }
      return { ok: false, why: r.why === 'none' || r.why === 'refused' || r.why === 'notfound' ? r.why : 'failed' }
    } catch {
      return { ok: false, why: 'failed' }
    }
  }
}
