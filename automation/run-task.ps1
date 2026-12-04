param(
  [ValidateSet('start', 'review')]
  [string]$Mode
)

$ErrorActionPreference = 'Stop'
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
$info = New-Object System.Diagnostics.ProcessStartInfo
$info.FileName = $env:ComSpec
$info.Arguments = '/d /s /c ""{0}" "{1}" {2} >> "{3}" 2>&1"' -f $node, $script, $Mode, $log
$info.WorkingDirectory = $base
$info.UseShellExecute = $false
$info.CreateNoWindow = $true
$info.EnvironmentVariables['HIEC_PARENT_PID'] = [string]$PID
$process = [System.Diagnostics.Process]::Start($info)
$process.WaitForExit()
exit $process.ExitCode
