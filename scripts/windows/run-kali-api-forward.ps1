$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'
$work='C:\ProgramData\AstraRouter\kali-api-forward'
$stop=Join-Path $work 'stop.flag'
$python='C:\Users\HP\AppData\Local\Programs\Python\Python312\python.exe'
$ssh=Join-Path $env:WINDIR 'System32\OpenSSH\ssh.exe'
$proxy=$null;$session=$null
function Save($state){
 $s=@{state=$state;updatedAt=[DateTime]::UtcNow.ToString('o');supervisorPid=$PID}
 if($proxy){$s.proxyPid=$proxy.Id;$s.proxyStartedAt=$proxy.StartTime.ToUniversalTime().ToString('o')}
 if($session){$s.sshPid=$session.Id;$s.sshStartedAt=$session.StartTime.ToUniversalTime().ToString('o')}
 try {
  [IO.File]::WriteAllText((Join-Path $work 'status.tmp'),($s|ConvertTo-Json -Compress),[Text.Encoding]::UTF8)
  Move-Item (Join-Path $work 'status.tmp') (Join-Path $work 'status.json') -Force
 } catch {
  # Windows reader sharing locks must not tear down an otherwise healthy tunnel.
  # Next five-second heartbeat retries; no traffic content is recorded.
 }
}
try {
 $proxy=Start-Process $python -ArgumentList @('-u',(Join-Path $work 'kali-api-connect.py')) -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $work 'proxy-output.log') -RedirectStandardError (Join-Path $work 'proxy-error.log')
 Start-Sleep -Seconds 2; $proxy.Refresh(); if($proxy.HasExited){throw 'Narrow CONNECT proxy exited'}
 for($attempt=1;$attempt -le 5;$attempt++){
  if(Test-Path $stop){break}
  $args=@('-N','-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=8','-o','ConnectionAttempts=1','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=3','-o','ExitOnForwardFailure=yes','-R','127.0.0.1:17898:127.0.0.1:27898','astra-kali')
  $session=Start-Process $ssh -ArgumentList $args -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $work 'ssh-output.log') -RedirectStandardError (Join-Path $work 'ssh-error.log')
  while(-not $session.HasExited){
   Save 'running-heartbeat-not-api-proof'
   if(Test-Path $stop){break}
   $proxy.Refresh(); if($proxy.HasExited){throw 'CONNECT process exited'}
   Start-Sleep -Seconds 5; $session.Refresh()
  }
  if(Test-Path $stop){break}
  if($attempt -lt 5){Start-Sleep -Seconds 15}
 }
 Save $(if(Test-Path $stop){'stopped'}else{'retry-limit-reached'})
} catch { Save 'failed'; throw } finally {
 if($session -and -not $session.HasExited){$session.Kill();$session.WaitForExit()}
 if($proxy -and -not $proxy.HasExited){$proxy.Kill();$proxy.WaitForExit()}
}
