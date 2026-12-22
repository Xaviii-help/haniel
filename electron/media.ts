// Music controls through Windows' own media controls (the ones behind the volume flyout): they know
// which players are open and what they are doing, need no account, and work with Spotify Free.
import { execFile } from 'node:child_process'

export type MediaAction = 'play' | 'pause' | 'next' | 'previous'
export type MediaResult =
  | { ok: true; app: string; title: string; artist: string; /** a different song than before */ changed: boolean }
  | { ok: false; why: 'none' | 'refused' | 'failed' }

const ACTIONS: readonly unknown[] = ['play', 'pause', 'next', 'previous']
export const isMediaAction = (a: unknown): a is MediaAction => ACTIONS.includes(a)

/** The song's name as a Spotify search link; text only, never a command. */
export function spotifySearch(query: string): string | null {
  const q = query.trim().slice(0, 150)
  return q ? `spotify:search:${encodeURIComponent(q)}` : null
}

export function mediaScript(action: MediaAction, onlySpotify: boolean): string {
  return `$action = '${action}'; $onlySpotify = $${onlySpotify}
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Wait-Op($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(4000); $t.Result }
$Manager = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$Props = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
function Get-Song($s) { try { Wait-Op ($s.TryGetMediaPropertiesAsync()) $Props } catch { $null } }
function Out-Result($r) { $r | ConvertTo-Json -Compress; exit }
$m = Wait-Op ($Manager::RequestAsync()) $Manager
$all = @($m.GetSessions() | Where-Object { -not $onlySpotify -or $_.SourceAppUserModelId -match 'spotify' })
$playing = @($all | Where-Object { "$($_.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing' })
$spotify = @($all | Where-Object { $_.SourceAppUserModelId -match 'spotify' })
$current = $m.GetCurrentSession()
$s = if ($action -ne 'play' -and $playing.Count) { $playing[0] } elseif ($spotify.Count) { $spotify[0] } elseif ($all.Count -and $current) { $current } else { $null }
if (-not $s) { Out-Result @{ ok = $false; why = 'none' } }
$before = Get-Song $s
$op = switch ($action) { 'play' { $s.TryPlayAsync() } 'pause' { $s.TryPauseAsync() } 'next' { $s.TrySkipNextAsync() } 'previous' { $s.TrySkipPreviousAsync() } }
$done = Wait-Op $op ([bool])
if ($action -eq 'pause') { foreach ($o in ($playing | Select-Object -Skip 1)) { [void](Wait-Op ($o.TryPauseAsync()) ([bool])) } }
# the call only says the player heard it: look at what it did
$want = if ($action -eq 'pause') { 'Paused' } else { 'Playing' }
$after = $before
for ($i = 0; $i -lt 10; $i++) {
  Start-Sleep -Milliseconds 150
  $status = "$($s.GetPlaybackInfo().PlaybackStatus)"; $after = Get-Song $s
  if ($action -in 'play', 'pause') { if ($status -eq $want) { break } } elseif ($after -and $before -and $after.Title -ne $before.Title) { break }
}
if (-not $done -or ($action -eq 'play' -and $status -ne 'Playing') -or ($action -eq 'pause' -and $status -eq 'Playing')) { Out-Result @{ ok = $false; why = 'refused' } }
$app = switch -regex ($s.SourceAppUserModelId) { 'spotify' { 'Spotify' } 'chrome' { 'Chrome' } 'edge' { 'Edge' } 'brave' { 'Brave' } default { '' } }
Out-Result @{ ok = $true; app = $app; title = "$($after.Title)"; artist = "$($after.Artist)"; changed = ("$($after.Title)" -ne "$($before.Title)") }`
}

export function runScript(script: string): Promise<string> {
  return new Promise((done) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 12000 }, (err, out) => done(err ? '' : out))
  })
}

export class MediaControl {
  private o: { run: (script: string) => Promise<string>; openSpotify: () => Promise<boolean>; wait?: (ms: number) => Promise<void> }
  constructor(o: MediaControl['o']) { this.o = o }

  async do(action: MediaAction, onlySpotify: boolean): Promise<MediaResult> {
    let r = await this.once(action, onlySpotify)
    if (action !== 'play' || r.ok || r.why !== 'none') return r
    if (!(await this.o.openSpotify())) return r
    const wait = this.o.wait ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
    for (let i = 0; i < 6 && !r.ok; i++) { await wait(2000); r = await this.once(action, true) } // it takes a moment to start
    return r
  }

  private async once(action: MediaAction, onlySpotify: boolean): Promise<MediaResult> {
    try {
      const r = JSON.parse(await this.o.run(mediaScript(action, onlySpotify))) as Record<string, unknown>
      if (r.ok === true) return { ok: true, app: String(r.app ?? ''), title: String(r.title ?? ''), artist: String(r.artist ?? ''), changed: r.changed === true }
      return { ok: false, why: r.why === 'none' || r.why === 'refused' ? r.why : 'failed' }
    } catch {
      return { ok: false, why: 'failed' }
    }
  }
}
