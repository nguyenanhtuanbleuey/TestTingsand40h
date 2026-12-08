param(
  [string]$RunDate = (Get-Date -Format 'yyyy-MM-dd'),
  [ValidateRange(480, 1440)]
  [int]$TargetMinutes = 720,
  [switch]$OneExtraCourse,
  [ValidateRange(0, 4)]
  [int]$ExtraCourses = 0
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

if ($OneExtraCourse -and $ExtraCourses -gt 0) {
  throw 'Use either -OneExtraCourse or -ExtraCourses.'
}
$courseCount = if ($OneExtraCourse) { 1 } else { $ExtraCourses }
Write-ExtraLog "Queued target=$TargetMinutes extraCourses=$courseCount date=$RunDate"
while ((Get-Date) -lt $deadline) {
  if ((Get-Date -Format 'yyyy-MM-dd') -ne $RunDate) {
    Write-ExtraLog 'Cancelled because the local date changed'
    exit 2
  }
  $task = Get-ScheduledTask -TaskName 'HIEC LinkedIn Start 0700'
  if ($task.State -eq 'Ready' -and -not (Test-Path -LiteralPath $lockPath)) {
    $runCount = if ($courseCount -gt 0) { $courseCount } else { 1 }
    for ($index = 1; $index -le $runCount; $index++) {
      if ((Get-Date -Format 'yyyy-MM-dd') -ne $RunDate) {
        Write-ExtraLog 'Cancelled because the local date changed'
        exit 2
      }
      Write-ExtraLog "Checking HIEC sign-in before run $index/$runCount"
      & node.exe (Join-Path $base 'reauth-hiec.mjs')
      if ($LASTEXITCODE -ne 0) {
        Write-ExtraLog "HIEC sign-in failed before run $index/$runCount with code $LASTEXITCODE"
        exit $LASTEXITCODE
      }
      $env:HIEC_TARGET_MINUTES = if ($courseCount -gt 0) { '480' } else { [string]$TargetMinutes }
      $env:HIEC_ONE_EXTRA_COURSE = if ($courseCount -gt 0) { '1' } else { '0' }
      Write-ExtraLog "Starting extra run $index/$runCount"
      & (Join-Path $base 'run-task.ps1') -Mode start
      $exitCode = $LASTEXITCODE
      Write-ExtraLog "Extra run $index/$runCount exited with code $exitCode"
      if ($exitCode -ne 0) { exit $exitCode }
    }
    exit 0
  }
  Start-Sleep -Seconds 30
}

Write-ExtraLog 'Cancelled after waiting 10 hours for the active run'
exit 3
