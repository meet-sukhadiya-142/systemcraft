# Starts SystemCraft for development with the project toolchain: the embedded PostgreSQL (unless
# DATABASE_URL is set in .env), the server on http://localhost:3000 and the web app on
# http://localhost:5173. Ctrl+C stops all of them. Extra arguments go to turbo.
#
#   .\scripts\dev.ps1                  start everything
#   .\scripts\dev.ps1 -Run <command>   run any command with the project toolchain,
#                                      for example: .\scripts\dev.ps1 -Run pnpm test
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0

$Root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'lib\ui.ps1')

# No param() block on purpose: PowerShell would reject or swallow a bare -- meant for the command.
$Run = $false
$Help = $false
$rest = @($args)
if ($rest.Count -gt 0 -and $rest[0] -in @('-Run', '--run')) { $Run = $true; $rest = @($rest | Select-Object -Skip 1) }
elseif ($rest.Count -gt 0 -and $rest[0] -in @('-Help', '--help', '-h', '/?')) { $Help = $true }

if ($Help) {
  Show-UiUsage $PSCommandPath
  exit 0
}

$envFile = Join-Path $Root '.toolchain\env.ps1'
if (-not (Test-Path $envFile)) { Stop-Ui 'The project toolchain is missing.' 'Run .\scripts\setup.ps1 first.' }
. $envFile

Push-Location $Root
try {
  if ($Run) {
    if ($rest.Count -eq 0) { Stop-Ui '-Run needs a command, for example: .\scripts\dev.ps1 -Run pnpm test' }
    Write-UiText "$($script:S.Arrow) $($rest -join ' ')" 'DarkGray'
    $command = $rest[0]
    $commandArgs = @($rest | Select-Object -Skip 1)
    & $command @commandArgs
    exit $LASTEXITCODE
  }
  # Node directly rather than the pnpm.cmd shim, so Ctrl+C does not ask "Terminate batch job (Y/N)?".
  & (Join-Path $Root '.toolchain\node\node.exe') (Join-Path $Root 'tools\setup\dev.mjs') @rest
  exit $LASTEXITCODE
} finally {
  Pop-Location
}
