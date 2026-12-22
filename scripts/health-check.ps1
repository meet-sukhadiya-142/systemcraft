# Checks a running SystemCraft server from the outside: liveness, readiness of every service behind it
# (database, migrations, bundles, and the job runner and ledger once modules 08 and 07 register them),
# and the build it runs. Exits 0 when everything is ready, 1 otherwise. Windows PowerShell 5.1 or 7.
#
#   .\scripts\health-check.ps1                          http://localhost:3000
#   .\scripts\health-check.ps1 http://127.0.0.1:8080    any base URL
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0

. (Join-Path $PSScriptRoot 'lib\ui.ps1')

$Base = 'http://localhost:3000'
foreach ($arg in $args) {
  if ($arg -in @('-Help', '--help', '-h', '/?')) { Show-UiUsage $PSCommandPath; exit 0 }
  elseif ($arg -match '^https?://') { $Base = $arg.TrimEnd('/') }
  else { Stop-Ui "Unknown argument $arg." 'See .\scripts\health-check.ps1 -Help' }
}

Add-Type -AssemblyName System.Net.Http
$client = New-Object System.Net.Http.HttpClient
$client.Timeout = [TimeSpan]::FromSeconds(5)

# Returns @{ Code; Body; Json }. Code 0 means no response; Body then holds the error.
function Get-Endpoint([string]$Path) {
  try {
    $response = $client.GetAsync("$Base$Path").GetAwaiter().GetResult()
    $body = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    $json = $null
    try { $json = $body | ConvertFrom-Json } catch { }
    return @{ Code = [int]$response.StatusCode; Body = $body; Json = $json }
  } catch {
    $inner = $_.Exception
    while ($inner.InnerException) { $inner = $inner.InnerException }
    return @{ Code = 0; Body = $inner.Message; Json = $null }
  }
}

$script:UiTotal = 3
Write-UiBanner 'Health check' $Base
$failed = $false
$hints = @()

Write-UiStep 'Server'
$live = Get-Endpoint '/healthz'
if ($live.Code -eq 200) {
  Write-UiOk 'Alive (GET /healthz 200)'
} else {
  Write-UiError 'Not answering (GET /healthz)'
  Write-UiHint $live.Body
  Stop-Ui "The server is down or not at $Base" 'Local: .\scripts\dev.ps1'
}

Write-UiStep 'Services'
$ready = Get-Endpoint '/readyz'
if ($ready.Json -and ($ready.Json.PSObject.Properties.Name -contains 'checks')) {
  foreach ($check in $ready.Json.checks.PSObject.Properties) {
    $label = $check.Name.PadRight(14)
    if ($check.Value -eq 'ok') {
      Write-UiOk "$label ok"
    } else {
      Write-UiError "$label $($check.Value)"
      $failed = $true
      if ($check.Name -eq 'db') { $hints += 'Database: .\scripts\dev.ps1 starts the local one' }
      if ($check.Name -eq 'migrations' -and $check.Value -eq 'pending') {
        $hints += 'Migrations: .\scripts\dev.ps1 -Run pnpm db:migrate'
      }
      if ($check.Name -eq 'migrations' -and $check.Value -eq 'drifted') {
        $hints += 'Migrations drifted: an applied migration file changed; see SETUP-GUIDE section 9'
      }
    }
  }
} else {
  Write-UiError "Unexpected /readyz response (HTTP $($ready.Code))"
  $failed = $true
}
$status = if ($ready.Json) { $ready.Json.status } else { '' }
if ($status -eq 'ready') { Write-UiOk "Ready for traffic (GET /readyz $($ready.Code))" }
elseif ($status -eq 'shutting down') { Write-UiWarn "Shutting down (GET /readyz $($ready.Code))"; $failed = $true }
else { Write-UiError "Not ready (GET /readyz $($ready.Code))"; $failed = $true }

Write-UiStep 'Build'
$meta = Get-Endpoint '/api/meta'
if ($meta.Code -eq 200 -and $meta.Json) {
  $rows = @(
    @('Environment', [string]$meta.Json.appEnv),
    @('AI', [string]$meta.Json.aiMode),
    @('Build', "$($meta.Json.build.sha) $($meta.Json.build.builtAt)"),
    @('Engine', [string]$meta.Json.versions.engine)
  )
  foreach ($row in $rows) { Write-Host ('  ' + $row[0].PadRight(15)) -NoNewline; Write-Host $row[1] }
} else {
  Write-UiError "GET /api/meta answered $($meta.Code)"
  $failed = $true
}

if ($failed) {
  Write-UiError 'Some checks failed'
  foreach ($hint in $hints) { Write-UiHint $hint }
  Write-UiHint 'Server logs: the .\scripts\dev.ps1 window'
  Write-Host ''
  exit 1
}
Write-UiBox 'All checks passed' @(, @('Server', "$Base is up and ready ($(Get-UiElapsed))"))
