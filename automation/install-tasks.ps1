$ErrorActionPreference = 'Stop'
$base = Split-Path -Parent $MyInvocation.MyCommand.Path
$runner = Join-Path $base 'run-task.ps1'
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 12)

foreach ($item in @(
  @{ Name = 'HIEC LinkedIn Start 0700'; Hour = 7; Mode = 'start' },
  @{ Name = 'HIEC EC Points Review 1900'; Hour = 19; Mode = 'review' }
)) {
  $arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $runner + '" -Mode ' + $item.Mode
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments -WorkingDirectory $base
  $trigger = New-ScheduledTaskTrigger -Daily -At ([datetime]::Today.AddHours($item.Hour))
  Register-ScheduledTask -TaskName $item.Name -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
  Write-Output ("Installed: {0} at {1:00}:00" -f $item.Name, $item.Hour)
}
