# Removes everything .\scripts\setup.ps1 created, inside this repository only: the embedded PostgreSQL
# and its data, Node and pnpm in .toolchain\, node_modules, build output and Turborepo caches.
# Nothing outside the repository is touched, because setup never installs anything outside it.
#
#   .\scripts\teardown.ps1         ask before deleting; keep .env
#   .\scripts\teardown.ps1 -Yes    do not ask
#   .\scripts\teardown.ps1 -All    also delete .env (its generated secrets are lost)
param(
  [switch]$Yes,
  [switch]$All,
  [switch]$Help
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0

$Root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'lib\ui.ps1')

if ($Help) {
  Show-UiUsage $PSCommandPath
  exit 0
}
if ($args.Count -gt 0) { Stop-Ui "Unknown option: $($args -join ' ')" 'See .\scripts\teardown.ps1 -Help' }

Write-UiBanner 'Teardown' 'Removes the local setup from this repository only.'

# Refuse to run anywhere but the root of a SystemCraft clone.
$isClone = (Test-Path (Join-Path $Root '.git')) -and (Test-Path (Join-Path $Root 'pnpm-workspace.yaml')) -and
  ((Get-Content (Join-Path $Root 'package.json') -Raw) -match '"name": "systemcraft"')
if (-not $isClone) { Stop-Ui "Not the root of a SystemCraft clone: $Root" }

# node_modules, dist and .turbo folders, without descending into them, .git or .toolchain. Links
# (pnpm uses junctions) are never followed.
function Find-Generated([string]$Dir) {
  foreach ($item in Get-ChildItem -LiteralPath $Dir -Directory -Force -ErrorAction SilentlyContinue) {
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
    if ($item.Name -in '.git', '.toolchain') { continue }
    if ($item.Name -in 'node_modules', 'dist', '.turbo') { $item.FullName; continue }
    Find-Generated $item.FullName
  }
}

$targets = @()
if (Test-Path (Join-Path $Root '.toolchain')) { $targets += Join-Path $Root '.toolchain' }
$targets += @(Find-Generated $Root | Sort-Object)
$envFile = Join-Path $Root '.env'
if ($All -and (Test-Path $envFile)) { $targets += $envFile }

if ($targets.Count -eq 0) {
  Write-UiOk 'Nothing to remove; this clone is already clean.'
  Write-Host ''
  exit 0
}

function Get-Relative([string]$Path) { $Path.Substring($Root.Length).TrimStart('\', '/') }

Write-Host ''
Write-UiText '  This deletes:' 'White'
foreach ($target in $targets) {
  $name = Get-Relative $target
  $note = ''
  if ($name -eq '.toolchain') { $note = 'Node, pnpm, caches and the local database' }
  if ($name -eq '.env') { $note = 'your local secrets' }
  Write-UiText "    $($script:S.Fail) " 'Red' -NoNewline
  Write-Host $name.PadRight(36) -NoNewline
  Write-UiText $note 'Yellow'
}
if (-not $All -and (Test-Path $envFile)) {
  Write-UiText "    $($script:S.Ok) " 'Green' -NoNewline
  Write-Host '.env'.PadRight(36) -NoNewline
  Write-UiText '(kept; -All deletes it)' 'DarkGray'
}
Write-Host ''

if (-not $Yes) {
  Write-UiText "  $($script:S.Warn) " 'Yellow' -NoNewline
  $answer = Read-Host 'Continue? [y/N]'
  if ($answer -notmatch '^[Yy]$') {
    Write-UiInfo 'Cancelled. Nothing was deleted.'
    Write-Host ''
    exit 1
  }
}

Write-UiStep 'Stopping the embedded PostgreSQL'
$pidFile = Join-Path $Root '.toolchain\pgdata\postmaster.pid'
$stopped = $false
if (Test-Path $pidFile) {
  $postgresId = [int](Get-Content $pidFile -TotalCount 1)
  $process = Get-Process -Id $postgresId -ErrorAction SilentlyContinue
  if ($process -and $process.ProcessName -eq 'postgres') {
    & taskkill.exe /pid $postgresId /t /f | Out-Null
    Write-UiOk "Stopped (pid $postgresId)"
    $stopped = $true
  }
}
if (-not $stopped) { Write-UiOk 'Not running' }

Write-UiStep 'Deleting files'
foreach ($target in $targets) {
  if (-not $target.StartsWith($Root)) { continue } # only paths inside the repository
  if (Test-Path $target -PathType Container) {
    # rmdir removes junctions without following them; Remove-Item -Recurse in Windows PowerShell 5.1
    # can follow a junction and delete what it points to (pnpm links workspace packages this way).
    cmd /c rmdir /s /q $target
  } else {
    Remove-Item -LiteralPath $target -Force
  }
  if (Test-Path $target) { Write-UiError "Could not delete $(Get-Relative $target) (is a program still using it?)" }
  else { Write-UiOk (Get-Relative $target) }
}

Write-UiBox "Teardown complete in $(Get-UiElapsed)" @(, @('Set up again with', '.\scripts\setup.ps1'))
