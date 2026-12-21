<#
.SYNOPSIS
  One-command developer setup for Windows (PLT-13). Safe to re-run: every step is skipped when done.

.DESCRIPTION
  Gets the runtime only: Node at the major in .nvmrc and pnpm at the version in package.json "packageManager". With
  fnm on PATH it uses fnm; otherwise it installs both into the git-ignored .toolchain\ folder, without admin rights and
  without changing any system setting. Everything after that is tools\setup\index.mjs, the same on every OS: the public
  npm registry for this project, a corporate root certificate if TLS is intercepted, pnpm install, .env with generated
  secrets, the embedded PostgreSQL 16 with migrations and samples, then `pnpm run doctor`.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -WithOpenAI
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -ToolchainOnly
#>
param(
  [switch]$WithOpenAI,
  [switch]$ToolchainOnly
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0
$ProgressPreference = 'SilentlyContinue'

$Root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $Root
$Toolchain = Join-Path $Root '.toolchain'
$Registry = 'https://registry.npmjs.org/'
$NodeMajor = (Get-Content -LiteralPath (Join-Path $Root '.nvmrc') -Raw).Trim()
$PnpmVersion = ((Get-Content -LiteralPath (Join-Path $Root 'package.json') -Raw | ConvertFrom-Json).packageManager) -replace '^pnpm@', ''

# Windows PowerShell 5.1 may default to TLS 1.0; nodejs.org and the npm registry need TLS 1.2. Certificate checks stay on.
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

function Say([string]$Message) { Write-Host "==> $Message" }
function Fail([string]$Message) {
  Write-Host "setup: $Message" -ForegroundColor Red
  exit 1
}

if (-not $NodeMajor) { Fail '.nvmrc is empty' }
if (-not $PnpmVersion) { Fail 'package.json has no "packageManager": "pnpm@<version>"' }

# The virtual environment: everything the tools download, cache or record stays in .toolchain\, and the global npm and
# pnpm configuration is never read or changed (REPO section 2). Deleting .toolchain\ and node_modules\ removes it all.
New-Item -ItemType Directory -Force -Path $Toolchain | Out-Null
[IO.File]::WriteAllText((Join-Path $Toolchain 'npmrc'), "registry=$Registry`n")

function Set-VirtualEnvironment {
  $env:Path = "$Toolchain\node;$Toolchain\pnpm;$env:Path"
  $env:npm_config_userconfig = "$Toolchain\npmrc"
  $env:npm_config_registry = $Registry
  $env:npm_config_cache = "$Toolchain\npm-cache"
  $env:npm_config_update_notifier = 'false'
  $env:pnpm_config_registry = $Registry
  $env:pnpm_config_store_dir = "$Toolchain\pnpm-store"
  $env:pnpm_config_cache_dir = "$Toolchain\pnpm-cache"
  $env:pnpm_config_state_dir = "$Toolchain\pnpm-state"
  $env:PLAYWRIGHT_BROWSERS_PATH = "$Toolchain\playwright"
  $env:TURBO_TELEMETRY_DISABLED = '1'
  $env:DO_NOT_TRACK = '1'
  $corporateRoot = Join-Path $Toolchain 'certs\corporate-root.pem'
  if (Test-Path -LiteralPath $corporateRoot) { $env:NODE_EXTRA_CA_CERTS = $corporateRoot }
}

function Write-ActivationFiles {
  $quoted = $Toolchain -replace "'", "''"
  $ps1 = @"
# SystemCraft virtual environment, written by scripts\setup.ps1. Activate it in every new PowerShell terminal:
#   Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass; . .\.toolchain\env.ps1
# Node, pnpm and every cache live in .toolchain\; nothing is written to your profile or system settings.
`$SC_TOOLCHAIN = '$quoted'
`$env:Path = "`$SC_TOOLCHAIN\node;`$SC_TOOLCHAIN\pnpm;`$env:Path"
`$env:npm_config_userconfig = "`$SC_TOOLCHAIN\npmrc"
`$env:npm_config_registry = '$Registry'
`$env:npm_config_cache = "`$SC_TOOLCHAIN\npm-cache"
`$env:npm_config_update_notifier = 'false'
`$env:pnpm_config_registry = '$Registry'
`$env:pnpm_config_store_dir = "`$SC_TOOLCHAIN\pnpm-store"
`$env:pnpm_config_cache_dir = "`$SC_TOOLCHAIN\pnpm-cache"
`$env:pnpm_config_state_dir = "`$SC_TOOLCHAIN\pnpm-state"
`$env:PLAYWRIGHT_BROWSERS_PATH = "`$SC_TOOLCHAIN\playwright"
`$env:TURBO_TELEMETRY_DISABLED = '1'
`$env:DO_NOT_TRACK = '1'
if (Test-Path -LiteralPath "`$SC_TOOLCHAIN\certs\corporate-root.pem") { `$env:NODE_EXTRA_CA_CERTS = "`$SC_TOOLCHAIN\certs\corporate-root.pem" }
"@
  [IO.File]::WriteAllText((Join-Path $Toolchain 'env.ps1'), $ps1)
  $cmd = @"
@echo off
rem SystemCraft virtual environment for Command Prompt, written by scripts\setup.ps1:  call .toolchain\env.cmd
set "SC_TOOLCHAIN=$Toolchain"
set "PATH=%SC_TOOLCHAIN%\node;%SC_TOOLCHAIN%\pnpm;%PATH%"
set "npm_config_userconfig=%SC_TOOLCHAIN%\npmrc"
set "npm_config_registry=$Registry"
set "npm_config_cache=%SC_TOOLCHAIN%\npm-cache"
set "npm_config_update_notifier=false"
set "pnpm_config_registry=$Registry"
set "pnpm_config_store_dir=%SC_TOOLCHAIN%\pnpm-store"
set "pnpm_config_cache_dir=%SC_TOOLCHAIN%\pnpm-cache"
set "pnpm_config_state_dir=%SC_TOOLCHAIN%\pnpm-state"
set "PLAYWRIGHT_BROWSERS_PATH=%SC_TOOLCHAIN%\playwright"
set "TURBO_TELEMETRY_DISABLED=1"
set "DO_NOT_TRACK=1"
if exist "%SC_TOOLCHAIN%\certs\corporate-root.pem" set "NODE_EXTRA_CA_CERTS=%SC_TOOLCHAIN%\certs\corporate-root.pem"
"@
  [IO.File]::WriteAllText((Join-Path $Toolchain 'env.cmd'), ($cmd -replace "`r?`n", "`r`n"))
}

function Test-Node {
  # Native stderr redirected under 'Stop' throws in Windows PowerShell 5.1, so this probe runs with 'Continue'.
  $ErrorActionPreference = 'Continue'
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { return $false }
  $major = (& node -p "process.versions.node.split('.')[0]" 2>$null)
  return ($LASTEXITCODE -eq 0 -and "$major".Trim() -eq $NodeMajor)
}

function Test-Pnpm {
  $ErrorActionPreference = 'Continue'
  if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) { return $false }
  $version = (& pnpm --version 2>$null)
  return ($LASTEXITCODE -eq 0 -and "$version".Trim() -eq $PnpmVersion)
}

function Install-LocalNode {
  switch ($env:PROCESSOR_ARCHITECTURE) {
    'AMD64' { $arch = 'x64' }
    'ARM64' { $arch = 'arm64' }
    default { Fail "unsupported CPU $($env:PROCESSOR_ARCHITECTURE)" }
  }
  $base = "https://nodejs.org/dist/latest-v$NodeMajor.x"
  try {
    $sums = (Invoke-WebRequest -UseBasicParsing -Uri "$base/SHASUMS256.txt").Content
  } catch {
    Fail 'cannot reach nodejs.org; check your network or proxy (TLS checks are never disabled)'
  }
  $line = ($sums -split "`n" | Where-Object { $_ -match "node-v[0-9.]+-win-$arch\.zip\s*$" } | Select-Object -First 1)
  if (-not $line) { Fail "no Node $NodeMajor build for win-$arch on nodejs.org" }
  $expected, $file = ($line.Trim() -split '\s+')
  $zip = Join-Path $Toolchain $file
  Say "Downloading $file into .toolchain\ (no admin rights needed)"
  Invoke-WebRequest -UseBasicParsing -Uri "$base/$file" -OutFile $zip
  $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()
  if ($actual -ne $expected) {
    Remove-Item -LiteralPath $zip -Force
    Fail "checksum mismatch for $file"
  }
  $unpack = Join-Path $Toolchain 'node-unpack'
  if (Test-Path -LiteralPath $unpack) { Remove-Item -LiteralPath $unpack -Recurse -Force }
  Expand-Archive -LiteralPath $zip -DestinationPath $unpack -Force
  $nodeDir = Join-Path $Toolchain 'node'
  if (Test-Path -LiteralPath $nodeDir) { Remove-Item -LiteralPath $nodeDir -Recurse -Force }
  Move-Item -LiteralPath (Join-Path $unpack ($file -replace '\.zip$', '')) -Destination $nodeDir
  Remove-Item -LiteralPath $unpack -Recurse -Force
  Remove-Item -LiteralPath $zip -Force
}

Set-VirtualEnvironment

if (Test-Node) {
  Say "Node $(& node --version) found"
} elseif (Get-Command fnm -ErrorAction SilentlyContinue) {
  Say "Installing Node $NodeMajor with fnm"
  & fnm install $NodeMajor
  & fnm env --shell powershell | Out-String | Invoke-Expression
  & fnm use $NodeMajor | Out-Null
} else {
  Install-LocalNode
}
if (-not (Test-Node)) { Fail "Node $NodeMajor is still not on PATH" }

if (Test-Pnpm) {
  Say "pnpm $(& pnpm --version) found"
} else {
  Say "Installing pnpm $PnpmVersion into .toolchain\ from the public npm registry"
  $pnpmDir = Join-Path $Toolchain 'pnpm'
  if (Test-Path -LiteralPath $pnpmDir) { Remove-Item -LiteralPath $pnpmDir -Recurse -Force }
  & npm install --global --prefix $pnpmDir --no-audit --no-fund --loglevel=error "pnpm@$PnpmVersion" | Out-Null
  if ($LASTEXITCODE -ne 0) { Fail 'npm could not install pnpm from the public registry' }
}
if (-not (Test-Pnpm)) { Fail "pnpm $PnpmVersion is still not on PATH" }

Write-ActivationFiles

if ($ToolchainOnly) {
  Say "Toolchain ready: Node $(& node --version), pnpm $(& pnpm --version)"
  Say 'Activate the virtual environment in every new terminal:'
  Say '  PowerShell:      Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass; . .\.toolchain\env.ps1'
  Say '  Command Prompt:  call .toolchain\env.cmd'
  exit 0
}

$setupArgs = @()
if ($WithOpenAI) { $setupArgs += '--with-openai' }
& node (Join-Path $Root 'tools\setup\index.mjs') @setupArgs
exit $LASTEXITCODE
