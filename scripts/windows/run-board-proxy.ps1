# This loop is run by Task Scheduler, not by a persistent Mac SSH connection.
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$work='C:\ProgramData\AstraRouter\proxy-forward'
$stopFile=Join-Path $work 'stop.flag'
$ssh=Join-Path $env:WINDIR 'System32\OpenSSH\ssh.exe'
$taskStatus=Join-Path $work 'status.json'
function Save-Status($status){
 $status.updatedAt=[DateTime]::UtcNow.ToString('o')
 [IO.File]::WriteAllText(($taskStatus+'.tmp'),($status | ConvertTo-Json -Compress),[Text.Encoding]::UTF8)
 Move-Item -LiteralPath ($taskStatus+'.tmp') -Destination $taskStatus -Force
}
$session=$null
try {
 for($attempt=1;$attempt -le 5;$attempt++){
  if(Test-Path $stopFile){break}
  $arguments=@('-F','NUL','-N','-T','-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes','-o','HostKeyAlias=10.42.76.124','-o','HostKeyAlgorithms=ssh-ed25519','-o','UserKnownHostsFile=C:/Users/HP/.ssh/known_hosts','-o','ConnectTimeout=8','-o','ConnectionAttempts=1','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=3','-o','ExitOnForwardFailure=yes','-i','C:/Users/HP/.ssh/id_ed25519','-R','127.0.0.1:18443:api.deepseek.com:443','cat@10.88.0.2')
  $session=Start-Process -FilePath $ssh -ArgumentList $arguments -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $work 'ssh-error.log') -RedirectStandardOutput (Join-Path $work 'ssh-output.log')
  $started=$session.StartTime.ToUniversalTime().ToString('o')
  while(-not $session.HasExited){
   Save-Status @{state='ssh-running';attempt=$attempt;supervisorPid=$PID;sshPid=$session.Id;sshStartedAt=$started;boardLoopbackPort=18443;target="api.deepseek.com:443";protocol="raw-TLS";endpoint='10.88.0.2:22';meaning='Process heartbeat only; API reachability requires separate test'}
   if(Test-Path $stopFile){$session.Kill();$session.WaitForExit();break}
   Start-Sleep -Seconds 10
   $session.Refresh()
  }
  $session.WaitForExit()
  Save-Status @{state='ssh-exited';attempt=$attempt;supervisorPid=$PID;exitCode=$session.ExitCode}
  if(Test-Path $stopFile){break}
  if($attempt -lt 5){Start-Sleep -Seconds 15}
 }
 Save-Status @{state=$(if(Test-Path $stopFile){'stopped'}else{'retry-limit-reached'});supervisorPid=$PID}
} finally {
 if($session -and -not $session.HasExited){$session.Kill()}
}
