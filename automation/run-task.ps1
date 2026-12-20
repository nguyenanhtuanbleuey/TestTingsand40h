param(
  [ValidateSet('start', 'review')]
  [string]$Mode
)

$ErrorActionPreference = 'Stop'
# The daily wrapper can wait for HIEC for hours. Keep Windows awake while it runs
# so the 19:00 review task is not skipped; the request ends with this process.
if ($Mode -eq 'start') {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class HiecSleepGuard {
  [DllImport("kernel32.dll")]
  public static extern uint SetThreadExecutionState(uint flags);
}
'@
  $previousExecutionState = [HiecSleepGuard]::SetThreadExecutionState([uint32]2147483649)
  if ($previousExecutionState -eq 0) { throw 'Failed to keep Windows awake for the daily automation task.' }
}
$base = Split-Path -Parent $MyInvocation.MyCommand.Path
# Same resolution order as paths.mjs.
$legacy = Join-Path $base '..\..\work\hiec-automation'
if ($env:HIEC_STATE_DIR) { $stateDir = [System.IO.Path]::Combine($base, $env:HIEC_STATE_DIR) }
elseif (Test-Path -LiteralPath $legacy -PathType Container) { $stateDir = $legacy }
elseif ($env:LOCALAPPDATA) { $stateDir = Join-Path $env:LOCALAPPDATA 'hiec-automation' }
else { $stateDir = Join-Path $env:USERPROFILE '.hiec-automation' }
$stateDir = [System.IO.Path]::GetFullPath($stateDir)
New-Item -ItemType Directory -Path $stateDir -Force | Out-Null
$node = (Get-Command node.exe -ErrorAction Stop | Select-Object -First 1).Source
$script = Join-Path $base 'automation.mjs'
$log = Join-Path $stateDir "scheduler-$Mode.log"

# Earlier versions wrote UTF-16; keep that file aside so UTF-8 is not appended to it.
if (Test-Path -LiteralPath $log) {
  $stream = [System.IO.File]::OpenRead($log)
  try { $isUtf16 = ($stream.ReadByte() -eq 0xFF) -and ($stream.ReadByte() -eq 0xFE) }
  finally { $stream.Dispose() }
  if ($isUtf16) { Move-Item -LiteralPath $log -Destination "$log.utf16.bak" -Force }
}

# cmd.exe does the redirection: Node's bytes reach the file unchanged (UTF-8), and stderr output
# never becomes a PowerShell error record.
function Invoke-Node([string]$entry, [string]$argument) {
  $info = New-Object System.Diagnostics.ProcessStartInfo
  $info.FileName = $env:ComSpec
  $info.Arguments = '/d /s /c ""{0}" "{1}" {2} >> "{3}" 2>&1"' -f $node, $entry, $argument, $log
  $info.WorkingDirectory = $base
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.EnvironmentVariables['HIEC_PARENT_PID'] = [string]$PID
  $process = [System.Diagnostics.Process]::Start($info)
  $process.WaitForExit()
  return $process.ExitCode
}

function Get-DayProgress {
  $statePath = Join-Path $stateDir 'state.json'
  if (-not (Test-Path -LiteralPath $statePath)) { return $null }
  $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
  $today = Get-Date -Format 'yyyy-MM-dd'
  $runs = @($state.runs | Where-Object { $_.date -eq $today })
  if ($runs.Count -eq 0) { return $null }
  $latest = $runs[-1]
  $selected = @($runs | ForEach-Object { $_.courses } | Where-Object { $_ })
  return [pscustomobject]@{
    Minutes = [int]$latest.dayNewMinutes
    Status = [string]$latest.status
    AllConfirmed = (@($selected | Where-Object { $_.status -ne 'history_confirmed' }).Count -eq 0)
  }
}

function Test-HiecPort {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $attempt = $client.BeginConnect('member.hiec.com.vn', 443, $null, $null)
    if (-not $attempt.AsyncWaitHandle.WaitOne(5000)) { return $false }
    $client.EndConnect($attempt)
    return $true
  } catch { return $false }
  finally { $client.Close() }
}

if ($Mode -eq 'review') { exit (Invoke-Node $script $Mode) }

$deadline = (Get-Date).Date.AddDays(1).AddMinutes(-1)
$previousMinutes = -1
$stalled = 0
for ($attempt = 1; $attempt -le 1000 -and (Get-Date) -lt $deadline; $attempt++) {
  $before = Get-DayProgress
  if ($before -and $before.Minutes -ge 480 -and $before.AllConfirmed) { exit 0 }

  if (-not (Test-HiecPort)) {
    Start-Sleep -Seconds 60
    continue
  }

  # FPT SSO often expires overnight. Refresh it before each course-selection pass.
  $reauth = Join-Path $base 'reauth-hiec.mjs'
  $authExit = Invoke-Node $reauth ''
  if ($authExit -ne 0) {
    # HIEC occasionally refuses connections for a short period. Keep the daily task alive.
    Start-Sleep -Seconds 60
    continue
  }

  $runExit = Invoke-Node $script 'start'
  $after = Get-DayProgress
  if (-not $after) { exit 1 }
  if ($after.Minutes -ge 480 -and $after.AllConfirmed) { exit 0 }
  if ($after.Minutes -le [Math]::Max($previousMinutes, [int]$before.Minutes)) { $stalled++ }
  else { $stalled = 0 }
  if ($stalled -ge 2) { exit 1 }
  $previousMinutes = $after.Minutes
  Start-Sleep -Seconds 3
}
exit 1
