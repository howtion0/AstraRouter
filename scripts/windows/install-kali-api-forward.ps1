$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$name='AstraKaliApiForward';$work='C:\ProgramData\AstraRouter\kali-api-forward'
if(Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue){throw 'Task exists: inspect instead of overwrite'}
$identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name
$console=(Get-CimInstance Win32_ComputerSystem).UserName
if(-not $console -or $console -ine $identity){throw 'Requires existing interactive SSH-key owner'}
if(Get-NetTCPConnection -State Listen -LocalPort 27898 -ErrorAction SilentlyContinue){throw 'Port27898 already used'}
New-Item -ItemType Directory -Path $work -Force|Out-Null
& icacls.exe $work /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F'|Out-Null
if($LASTEXITCODE -ne 0){throw 'Private ACL failed'}
foreach($f in @('run-kali-api-forward.ps1','kali-api-connect.py','stop-kali-api-forward.ps1')){Copy-Item (Join-Path $PSScriptRoot $f) (Join-Path $work $f)}
$action=New-ScheduledTaskAction -Execute 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -Argument '-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File C:\ProgramData\AstraRouter\kali-api-forward\run-kali-api-forward.ps1'
$principal=New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Highest
$settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $name -Action $action -Principal $principal -Settings $settings -Description 'AstraRouter Kali Pi API-only CONNECT over SSH; loopback only; max5 retries; no startup trigger'|Out-Null
Start-ScheduledTask -TaskName $name
Get-ScheduledTask -TaskName $name|Select-Object TaskName,State|ConvertTo-Json -Compress
