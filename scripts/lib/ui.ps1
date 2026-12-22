# Terminal styling shared by scripts\*.ps1 (dot-source it; it defines functions only), matching
# scripts/lib/ui.sh and tools/setup/lib.mjs. Works in Windows PowerShell 5.1 and PowerShell 7.
# Colours appear only on a console, and never when NO_COLOR is set (https://no-color.org).
# This file stays ASCII: Windows PowerShell 5.1 reads scripts without a BOM as ANSI.

$script:UiColour = (-not $env:NO_COLOR) -and (-not [Console]::IsOutputRedirected)
# Windows Terminal and VS Code render these symbols; the classic console gets ASCII instead.
$script:UiUnicode = [bool]($env:WT_SESSION -or $env:TERM_PROGRAM -eq 'vscode')
if ($script:UiUnicode) {
  $script:S = @{
    Ok = [string][char]0x2714; Fail = [string][char]0x2716; Warn = [string][char]0x25B2
    Info = [string][char]0x25CF; Arrow = [string][char]0x279C; Line = [string][char]0x2500
    Brand = [string][char]0x25C6
  }
  $script:UiFrames = 0x280B, 0x2819, 0x2839, 0x2838, 0x283C, 0x2834, 0x2826, 0x2827, 0x2807, 0x280F |
    ForEach-Object { [string][char]$_ }
} else {
  $script:S = @{ Ok = 'ok'; Fail = 'x'; Warn = '!'; Info = '*'; Arrow = '->'; Line = '-'; Brand = '*' }
  $script:UiFrames = '|', '/', '-', '\'
}

$script:UiStep = 0
$script:UiTotal = 0
$script:UiStart = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()

# Write-UiText 'text' 'Colour' [-NoNewline]: one coloured segment.
function Write-UiText([string]$Text, [string]$Colour, [switch]$NoNewline) {
  if ($script:UiColour -and $Colour) {
    Write-Host $Text -ForegroundColor $Colour -NoNewline:$NoNewline
  } else {
    Write-Host $Text -NoNewline:$NoNewline
  }
}

function Write-UiRule { Write-UiText ($script:S.Line * 60) 'DarkGray' }

function Write-UiBanner([string]$Title, [string]$Subtitle) {
  Write-Host ''
  Write-UiRule
  Write-UiText "  $($script:S.Brand) SystemCraft  " 'Magenta' -NoNewline
  Write-UiText $Title 'White'
  if ($Subtitle) { Write-UiText "  $Subtitle" 'DarkGray' }
  Write-UiRule
}

# Write-UiStep 'Doing something': a numbered heading, "[2/8] Doing something"
function Write-UiStep([string]$Text) {
  $script:UiStep++
  $counter = "$script:UiStep"
  if ($script:UiTotal -gt 0) { $counter = "$script:UiStep/$script:UiTotal" }
  Write-Host ''
  Write-UiText "[$counter] " 'Blue' -NoNewline
  Write-UiText $Text 'White'
}

function Write-UiOk([string]$Text) { Write-UiText "  $($script:S.Ok) " 'Green' -NoNewline; Write-Host $Text }
function Write-UiInfo([string]$Text) { Write-UiText "  $($script:S.Info) " 'Cyan' -NoNewline; Write-Host $Text }
function Write-UiWarn([string]$Text) { Write-UiText "  $($script:S.Warn) $Text" 'Yellow' }
function Write-UiHint([string]$Text) { Write-UiText "    $($script:S.Arrow) $Text" 'DarkGray' }
function Write-UiError([string]$Text) { Write-UiText "  $($script:S.Fail) $Text" 'Red' }

# Prints the comment block at the top of a script as its usage text.
function Show-UiUsage([string]$Path) {
  foreach ($line in Get-Content $Path) {
    if ($line -notmatch '^#') { break }
    Write-Host ($line -replace '^# ?', '')
  }
}

# Stop-Ui 'message' 'hint' ...: prints the error and its hints, then exits 1.
function Stop-Ui([string]$Message) {
  Write-UiError $Message
  foreach ($hint in $args) { Write-UiHint $hint }
  Write-Host ''
  exit 1
}

# Invoke-UiSpin 'message' 'program' 'arguments': runs the program with a spinner and keeps its output
# in a log, which is shown only when it fails. Returns the exit code. Quote paths inside 'arguments'.
function Invoke-UiSpin([string]$Message, [string]$FilePath, [string]$Arguments) {
  $log = Join-Path ([IO.Path]::GetTempPath()) ("systemcraft-" + [IO.Path]::GetRandomFileName())
  $process = Start-Process -FilePath $FilePath -ArgumentList $Arguments -NoNewWindow -PassThru `
    -RedirectStandardOutput "$log.out" -RedirectStandardError "$log.err"
  $null = $process.Handle # keeps ExitCode available after the process ends
  $interactive = $script:UiColour
  $i = 0
  try {
    if ($interactive) { try { [Console]::CursorVisible = $false } catch { $interactive = $false } }
    while (-not $process.HasExited) {
      if ($interactive) {
        Write-UiText "`r  $($script:UiFrames[$i % $script:UiFrames.Count]) " 'Cyan' -NoNewline
        Write-Host $Message -NoNewline
      }
      $i++
      Start-Sleep -Milliseconds 80
    }
    $process.WaitForExit()
  } finally {
    if ($interactive) {
      Write-Host ("`r" + (' ' * ($Message.Length + 6)) + "`r") -NoNewline
      try { [Console]::CursorVisible = $true } catch { }
    }
  }
  $code = $process.ExitCode
  if ($code -eq 0) {
    Write-UiOk $Message
  } else {
    Write-UiError "$Message failed (exit $code). Last lines of its output:"
    Get-Content "$log.out", "$log.err" -ErrorAction SilentlyContinue | Select-Object -Last 20 |
      ForEach-Object { Write-Host "      $_" }
  }
  Remove-Item "$log.out", "$log.err" -ErrorAction SilentlyContinue
  return $code
}

function Get-UiElapsed { "$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() - $script:UiStart)s" }

# Write-UiBox 'Title' @(@('Label', 'value'), ...): a highlighted closing summary.
function Write-UiBox([string]$Title, [object[]]$Rows) {
  Write-Host ''
  Write-UiRule
  Write-UiText "  $Title" 'Green'
  foreach ($row in $Rows) {
    Write-Host ('  ' + $row[0].PadRight(17)) -NoNewline
    Write-UiText $row[1] 'Cyan'
  }
  Write-UiRule
  Write-Host ''
}
