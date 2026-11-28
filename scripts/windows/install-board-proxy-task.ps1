# Run elevated. Uses the existing user's SSH key and known host; no secret copied.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$name='AstraBoardProxyForward'
if(Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue){throw 'Task already exists; inspect it instead of replacing'}
$identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name
$console=(Get-CimInstance Win32_ComputerSystem).UserName
if(-not $console -or $console -ine $identity){throw 'This task requires the same existing interactive Windows user as the proxy'}
$work='C:\ProgramData\AstraRouter\proxy-forward'
New-Item -ItemType Directory -Path $work -Force | Out-Null
& icacls.exe $work /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if($LASTEXITCODE -ne 0){throw 'Private directory ACL failed'}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'run-board-proxy.ps1') -Destination (Join-Path $work 'run-board-proxy.ps1') -Force
Remove-Item -LiteralPath (Join-Path $work 'stop.flag') -ErrorAction SilentlyContinue
$action=New-ScheduledTaskAction -Execute 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -Argument '-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File C:\ProgramData\AstraRouter\proxy-forward\run-board-proxy.ps1'
$principal=New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Highest
$settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $name -Action $action -Principal $principal -Settings $settings -Description 'AstraRouter isolated DeepSeek TLS egress to board via existing WireGuard; 5 attempts maximum; no startup trigger' | Out-Null
Start-ScheduledTask -TaskName $name
Get-ScheduledTask -TaskName $name | Select-Object TaskName,State | ConvertTo-Json -Compress
