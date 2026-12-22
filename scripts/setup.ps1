# One-command developer setup for Windows (PLT-13). Safe to re-run. Windows PowerShell 5.1 or 7.
#
# Installs the pinned Node and pnpm into .toolchain\ inside this repository, never globally: no admin
# rights, no installer, no PATH or profile change, no change to the user npm config or nvm-windows.
# Then hands over to tools\setup\index.mjs, which installs dependencies, writes .env, prepares the
# local database and runs the doctor. Remove everything again with .\scripts\teardown.ps1.
#
#   .\scripts\setup.ps1            full setup
#   .\scripts\setup.ps1 -SkipDb    skip the embedded PostgreSQL
#
# If scripts are blocked: powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
# Behind a proxy that re-signs TLS: $env:SYSTEMCRAFT_EXTRA_CA = 'C:\path\root.pem'; .\scripts\setup.ps1
param(
  [switch]$SkipDb,
  [switch]$Help
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # Invoke-WebRequest is many times slower with its progress bar
Set-StrictMode -Version 3.0

$Root = Split-Path -Parent $PSScriptRoot
$Tc = Join-Path $Root '.toolchain'
$Registry = 'https://registry.npmjs.org/'
. (Join-Path $PSScriptRoot 'lib\ui.ps1')

if ($Help) {
  Show-UiUsage $PSCommandPath
  exit 0
}
if ($args.Count -gt 0) { Stop-Ui "Unknown option: $($args -join ' ')" 'See .\scripts\setup.ps1 -Help' }

[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor
  [Net.SecurityProtocolType]::Tls12

# Windows' own curl.exe and tar.exe (bsdtar, which also reads .zip). PATH can hold others first,
# for example Git's GNU tar, which cannot unpack a .zip and reads "D:\..." as a remote host.
function Get-SystemTool([string]$Name) {
  $path = Join-Path $env:SystemRoot "System32\$Name"
  if (Test-Path -LiteralPath $path -PathType Leaf) { return $path }
  return $null
}

function Get-Url([string]$Url, [string]$OutFile) {
  $curl = Get-SystemTool 'curl.exe'
  if ($OutFile -and $curl) {
    # curl.exe ships with Windows 10 and later and draws a progress bar. Some curl.exe builds fail
    # where .NET succeeds (for example a revocation check), so fall back rather than stop.
    # The progress bar goes to stderr, which some hosts turn into an error record; treat that as a failure.
    $curlFailure = $null
    try {
      & $curl -fSL --retry 2 --progress-bar -o $OutFile $Url
      if ($LASTEXITCODE -eq 0) { return }
      $curlFailure = "exited with $LASTEXITCODE"
    } catch { $curlFailure = $_.Exception.Message }
    Write-UiWarn "curl.exe failed ($curlFailure); retrying with Invoke-WebRequest"
  }
  if ($OutFile) {
    Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $OutFile -TimeoutSec 600
  } else {
    (Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 30).Content
  }
}

# Four steps here, four more in tools\setup\index.mjs (it continues the numbering).
$script:UiTotal = 8
Write-UiBanner 'Developer setup' "Everything goes into $(Split-Path -Leaf $Root)\.toolchain; nothing is installed globally."

Push-Location $Root
try {
  Write-UiStep 'Checking this machine'
  if (-not (Test-Path 'package.json') -or -not (Test-Path 'pnpm-workspace.yaml')) {
    Stop-Ui 'Run this from a SystemCraft clone.'
  }
  $NodeMajor = (Get-Content '.nvmrc' -Raw).Trim().TrimStart('v')
  $PnpmVersion = ((Get-Content 'package.json' -Raw | ConvertFrom-Json).packageManager -split '@')[1]
  if (-not $NodeMajor -or -not $PnpmVersion) {
    Stop-Ui 'Cannot read the pinned versions.' 'Node comes from .nvmrc, pnpm from package.json packageManager.'
  }
  $cpu = $env:PROCESSOR_ARCHITECTURE
  if ($env:PROCESSOR_ARCHITEW6432) { $cpu = $env:PROCESSOR_ARCHITEW6432 }
  switch ($cpu) {
    'AMD64' { $Arch = 'x64' }
    'ARM64' { $Arch = 'arm64' }
    default { Stop-Ui "Unsupported CPU $cpu." 'Node 26 for Windows supports x64 and arm64.' }
  }
  Write-UiOk "Platform win-$Arch, PowerShell $($PSVersionTable.PSVersion)"
  Write-UiOk "Pinned versions: Node $NodeMajor, pnpm $PnpmVersion"
  if ($Arch -eq 'arm64' -and -not $SkipDb) {
    Write-UiWarn 'The embedded PostgreSQL has no Windows arm64 build; use -SkipDb and set DATABASE_URL in .env.'
  }

  New-Item -ItemType Directory -Force -Path $Tc | Out-Null

  # Corporate root certificate: added to Node's trusted roots (never replaces them, never disables TLS).
  $CaFile = Join-Path $Tc 'certs\extra-ca.pem'
  if ($env:SYSTEMCRAFT_EXTRA_CA) {
    if (-not (Test-Path $env:SYSTEMCRAFT_EXTRA_CA -PathType Leaf)) { Stop-Ui 'SYSTEMCRAFT_EXTRA_CA is not a readable file.' }
    New-Item -ItemType Directory -Force -Path (Split-Path $CaFile) | Out-Null
    Copy-Item $env:SYSTEMCRAFT_EXTRA_CA $CaFile -Force
  }
  if (Test-Path $CaFile) { Write-UiOk "Corporate root certificate added to Node's trusted roots" }

  Write-UiStep 'Checking the public npm registry'
  try {
    $null = Get-Url $Registry
    Write-UiOk "$Registry is reachable over verified TLS"
  } catch {
    Stop-Ui "Cannot reach $Registry over verified TLS." `
      "Behind a proxy that re-signs TLS: `$env:SYSTEMCRAFT_EXTRA_CA = 'C:\path\corporate-root.pem'" `
      'Never disable certificate checks or switch to a mirror (docs/SETUP-GUIDE.md section 9).'
  }

  # --- Node -----------------------------------------------------------------------------------------
  Write-UiStep "Node $NodeMajor"
  $NodeExe = Join-Path $Tc 'node\node.exe'
  $installed = $null
  if (Test-Path $NodeExe) { $installed = (& $NodeExe --version) }
  if ($installed -and $installed.TrimStart('v').Split('.')[0] -eq $NodeMajor) {
    Write-UiOk "Node $installed already in .toolchain\node"
  } else {
    $base = "https://nodejs.org/dist/latest-v$NodeMajor.x"
    try { $sums = Get-Url "$base/SHASUMS256.txt" } catch { Stop-Ui "Cannot download $base/SHASUMS256.txt" $_.Exception.Message }
    if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
    $pattern = "^([0-9a-f]{64})\s+(node-v[0-9.]+-win-$Arch\.zip)\s*$"
    $line = ($sums -split "`n") | Where-Object { $_ -match $pattern } | Select-Object -First 1
    if (-not $line -or $line -notmatch $pattern) { Stop-Ui "No Node $NodeMajor build for win-$Arch." }
    $expected = $Matches[1]
    $file = $Matches[2]
    $tmp = Join-Path $Tc ('node-download.' + [IO.Path]::GetRandomFileName())
    New-Item -ItemType Directory -Path $tmp | Out-Null
    try {
      Write-UiInfo "Downloading $file from nodejs.org"
      try { Get-Url "$base/$file" (Join-Path $tmp $file) } catch { Stop-Ui "Cannot download $file" $_.Exception.Message }
      $actual = (Get-FileHash -Algorithm SHA256 (Join-Path $tmp $file)).Hash.ToLowerInvariant()
      if ($actual -ne $expected) { Stop-Ui "Checksum mismatch for $file; not installing it." }
      Write-UiOk 'SHA-256 checksum verified'
      $tar = Get-SystemTool 'tar.exe'
      if ($tar) {
        $code = Invoke-UiSpin 'Unpacking into .toolchain\node' $tar "-xf `"$(Join-Path $tmp $file)`" -C `"$tmp`""
        if ($code -ne 0) { Stop-Ui "Cannot unpack $file" }
      } else {
        Write-UiInfo 'Unpacking into .toolchain\node'
        Expand-Archive -Path (Join-Path $tmp $file) -DestinationPath $tmp
      }
      $nodeDir = Join-Path $Tc 'node'
      if (Test-Path $nodeDir) { cmd /c rmdir /s /q $nodeDir }
      Move-Item (Join-Path $tmp ($file -replace '\.zip$', '')) $nodeDir
    } finally {
      if (Test-Path $tmp) { cmd /c rmdir /s /q $tmp }
    }
    Write-UiOk "Installed Node $(& $NodeExe --version)"
  }

  # --- Project environment --------------------------------------------------------------------------
  Set-Content -Path (Join-Path $Tc 'npmrc') -Value "registry=$Registry" -Encoding ASCII
  $q = { param($path) "'" + ($path -replace "'", "''") + "'" }
  $envLines = @(
    '# Generated by scripts\setup.ps1. Dot-source it to use the project toolchain in this PowerShell only:'
    '#   . .\.toolchain\env.ps1'
    "`$env:SYSTEMCRAFT_TOOLCHAIN = $(& $q $Tc)"
    "`$toolchainPath = $(& $q "$Tc\node;$Tc\pnpm")"
    'if (-not $env:Path.StartsWith($toolchainPath)) { $env:Path = "$toolchainPath;$env:Path" }'
    "`$env:npm_config_userconfig = $(& $q "$Tc\npmrc")"
    "`$env:npm_config_registry = '$Registry'"
    "`$env:pnpm_config_registry = '$Registry'"
    "`$env:npm_config_cache = $(& $q "$Tc\npm-cache")"
    "`$env:pnpm_config_store_dir = $(& $q "$Tc\pnpm-store")"
    "`$env:pnpm_config_cache_dir = $(& $q "$Tc\pnpm-cache")"
    "`$env:pnpm_config_state_dir = $(& $q "$Tc\pnpm-state")"
    "`$env:PNPM_HOME = $(& $q "$Tc\pnpm-home")"
    "`$env:PLAYWRIGHT_BROWSERS_PATH = $(& $q "$Tc\ms-playwright")"
    "`$env:TURBO_TELEMETRY_DISABLED = '1'"
  )
  if (Test-Path $CaFile) { $envLines += "`$env:NODE_EXTRA_CA_CERTS = $(& $q $CaFile)" }
  # UTF-8 with a BOM, so Windows PowerShell 5.1 reads non-ASCII clone paths correctly.
  [IO.File]::WriteAllLines((Join-Path $Tc 'env.ps1'), [string[]]$envLines, (New-Object Text.UTF8Encoding $true))
  . (Join-Path $Tc 'env.ps1')

  # --- pnpm -----------------------------------------------------------------------------------------
  Write-UiStep "pnpm $PnpmVersion"
  $PnpmCmd = Join-Path $Tc 'pnpm\pnpm.cmd'
  $current = $null
  if (Test-Path $PnpmCmd) { $current = (& $PnpmCmd --version) }
  if ($current -eq $PnpmVersion) {
    Write-UiOk "pnpm $PnpmVersion already in .toolchain\pnpm"
  } else {
    $npm = Join-Path $Tc 'node\npm.cmd'
    $code = Invoke-UiSpin "Installing pnpm $PnpmVersion into .toolchain\pnpm" $npm `
      "install --global --prefix `"$Tc\pnpm`" --no-audit --no-fund --loglevel=error pnpm@$PnpmVersion"
    if ($code -ne 0) {
      Stop-Ui 'Could not install pnpm.' 'Check the registry step above, then re-run .\scripts\setup.ps1.'
    }
  }
  Write-UiOk 'Project environment written to .toolchain\env.ps1'

  $env:SYSTEMCRAFT_UI_STEP = "$script:UiStep"
  $env:SYSTEMCRAFT_UI_TOTAL = "$script:UiTotal"
  $env:SYSTEMCRAFT_UI_START = "$script:UiStart"
  $nodeArgs = @()
  if ($SkipDb) { $nodeArgs += '--skip-db' }
  & $NodeExe (Join-Path $Root 'tools\setup\index.mjs') @nodeArgs
  exit $LASTEXITCODE
} finally {
  Pop-Location
}
