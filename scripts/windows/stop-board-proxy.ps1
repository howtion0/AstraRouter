# Stops only this task and the exact SSH process recorded by its supervisor.
$ErrorActionPreference='Stop';$work='C:\ProgramData\AstraRouter\proxy-forward'
[IO.File]::WriteAllText((Join-Path $work 'stop.flag'),'stop',[Text.Encoding]::ASCII)
$status=$null
if(Test-Path (Join-Path $work 'status.json')){$status=Get-Content -Raw (Join-Path $work 'status.json') | ConvertFrom-Json}
Stop-ScheduledTask -TaskName 'AstraBoardProxyForward' -ErrorAction SilentlyContinue
if($status.sshPid){
 $p=Get-Process -Id $status.sshPid -ErrorAction SilentlyContinue
 if($p -and $p.ProcessName -eq 'ssh' -and $p.StartTime.ToUniversalTime().ToString('o') -eq $status.sshStartedAt){
  $cmd=(Get-CimInstance Win32_Process -Filter ('ProcessId='+$p.Id)).CommandLine
  if($cmd.Contains('127.0.0.1:18443:api.deepseek.com:443')){Stop-Process -Id $p.Id}
 }
}
Write-Output 'AstraBoardProxyForward stopped; WireGuard and other SSH sessions untouched.'
