$ErrorActionPreference='Stop';$work='C:\ProgramData\AstraRouter\kali-api-forward'
[IO.File]::WriteAllText((Join-Path $work 'stop.flag'),'stop',[Text.Encoding]::ASCII)
Start-Sleep -Seconds 7
if(Test-Path (Join-Path $work 'status.json')){
 $s=Get-Content -Raw (Join-Path $work 'status.json')|ConvertFrom-Json
 foreach($kind in @('ssh','proxy')){
  $id=$s.($kind+'Pid');$started=$s.($kind+'StartedAt')
  if(-not $id){continue}
  $p=Get-Process -Id $id -ErrorAction SilentlyContinue
  if($p -and $p.StartTime.ToUniversalTime().ToString('o') -eq $started){
   $cmd=(Get-CimInstance Win32_Process -Filter ('ProcessId='+$id)).CommandLine
   if(($kind -eq 'ssh' -and $p.ProcessName -eq 'ssh' -and $cmd.Contains('127.0.0.1:17898:127.0.0.1:27898')) -or ($kind -eq 'proxy' -and $p.ProcessName -eq 'python' -and $cmd.Contains('kali-api-forward\kali-api-connect.py'))){Stop-Process -Id $id}
  }
 }
}
Stop-ScheduledTask -TaskName AstraKaliApiForward -ErrorAction SilentlyContinue
Write-Output 'Stopped only AstraKaliApiForward; board18443 unchanged.'
