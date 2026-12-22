# HANIEL desktop app: builds it and adds Start Menu + desktop shortcuts. Run again after updates.
$ErrorActionPreference = 'Stop'
$ui = $PSScriptRoot
Set-Location $ui

if (-not (Test-Path node_modules)) { npm install }
npm run build:app
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }

$electron = Join-Path $ui 'node_modules\electron\dist\electron.exe'
$shell = New-Object -ComObject WScript.Shell
$targets = @(
  (Join-Path ([Environment]::GetFolderPath('Programs')) 'HANIEL.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Desktop')) 'HANIEL.lnk')
)
foreach ($lnk in $targets) {
  $s = $shell.CreateShortcut($lnk)
  $s.TargetPath = $electron
  $s.Arguments = '"' + $ui + '"'
  $s.WorkingDirectory = $ui
  $s.Description = 'HANIEL, your local AI'
  $s.IconLocation = (Join-Path $ui 'electron-dist\haniel.ico') + ',0'
  $s.Save()
  Write-Host "Shortcut: $lnk"
}
Write-Host 'Done. Start HANIEL from the Start Menu or desktop: it runs in the background. Ctrl+Alt+V talks to it.'
