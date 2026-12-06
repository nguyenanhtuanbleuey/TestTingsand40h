param(
  [string]$RunDate = '2026-12-06',
  [ValidateRange(480, 1440)]
  [int]$TargetMinutes = 720,
  [switch]$OneExtraCourse
)

$ErrorActionPreference = 'Stop'
$base = Split-Path -Parent $MyInvocation.MyCommand.Path
$stateDir = [System.IO.Path]::GetFullPath((Join-Path $base '..\..\work\hiec-automation'))
$logPath = Join-Path $stateDir 'extra-run.log'
$lockPath = Join-Path $stateDir 'run.lock'
$deadline = (Get-Date).AddHours(10)

function Write-ExtraLog([string]$message) {
  Add-Content -LiteralPath $logPath -Value ('{0:o} {1}' -f (Get-Date), $message) -Encoding utf8
}

Write-ExtraLog "Queued target=$TargetMinutes oneExtraCourse=$OneExtraCourse date=$RunDate"
while ((Get-Date) -lt $deadline) {
  if ((Get-Date -Format 'yyyy-MM-dd') -ne $RunDate) {
    Write-ExtraLog 'Cancelled because the local date changed'
    exit 2
  }
  $task = Get-ScheduledTask -TaskName 'HIEC LinkedIn Start 0700'
  if ($task.State -eq 'Ready' -and -not (Test-Path -LiteralPath $lockPath)) {
    $env:HIEC_TARGET_MINUTES = [string]$TargetMinutes
    if ($OneExtraCourse) {
      $env:HIEC_TARGET_MINUTES = '480'
      $env:HIEC_ONE_EXTRA_COURSE = '1'
    }
    Write-ExtraLog 'Starting extra run'
    & (Join-Path $base 'run-task.ps1') -Mode start
    Write-ExtraLog "Extra run exited with code $LASTEXITCODE"
    exit $LASTEXITCODE
  }
  Start-Sleep -Seconds 30
}

Write-ExtraLog 'Cancelled after waiting 10 hours for the active run'
exit 3
