param([Parameter(Mandatory=$true)][string]$BoardPublicKey)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
if($BoardPublicKey -notmatch '^[A-Za-z0-9+/]{43}=$'){throw 'Invalid board public key'}
$work='C:\ProgramData\AstraRouter\wireguard-test'
$service='WireGuardTunnel$AstraWGTest'
$firewall='AstraWGTest-UDP-51876'
if(Get-Service -Name $service -ErrorAction SilentlyContinue){throw 'AstraWGTest already exists: inspect rather than overwrite'}
if(Get-NetFirewallRule -Name $firewall -ErrorAction SilentlyContinue){throw 'Test firewall rule already exists: inspect rather than overwrite'}
if(Get-NetUDPEndpoint -LocalPort 51876 -ErrorAction SilentlyContinue){throw 'Test UDP port already occupied'}
if(Get-NetIPAddress -IPAddress '10.88.0.1' -ErrorAction SilentlyContinue){throw 'Test IP already exists'}
$private=[IO.File]::ReadAllText((Join-Path $work 'hub.key')).Trim()
if($private -notmatch '^[A-Za-z0-9+/]{43}=$'){throw 'Invalid private key file'}
$config="[Interface]`nPrivateKey = $private`nAddress = 10.88.0.1/32`nListenPort = 51876`nMTU = 1280`n`n[Peer]`nPublicKey = $BoardPublicKey`nAllowedIPs = 10.88.0.2/32`n"
$configPath=Join-Path $work 'AstraWGTest.conf'
[IO.File]::WriteAllText($configPath,$config,[Text.Encoding]::ASCII)
$config=$null;$private=$null
try {
 New-NetFirewallRule -Name $firewall -DisplayName 'AstraRouter local WireGuard test' -Group 'AstraWGTest' -Direction Inbound -Action Allow -Protocol UDP -LocalAddress '192.168.1.193' -LocalPort 51876 -RemoteAddress '192.168.1.192' -Profile Any | Out-Null
 $install=Start-Process 'C:\Program Files\WireGuard\wireguard.exe' -ArgumentList @('/installtunnelservice',('"'+$configPath+'"')) -Wait -PassThru
 Write-Output ('TUNNEL_INSTALL_EXIT='+$install.ExitCode)
 if($install.ExitCode -ne 0){throw 'Tunnel service installation failed'}
 Set-Service -Name $service -StartupType Manual
 for($i=0;$i -lt 10;$i++){
  $adapter=Get-NetAdapter -Name 'AstraWGTest' -ErrorAction SilentlyContinue
  if($adapter -and $adapter.Status -eq 'Up'){break}
  Start-Sleep -Seconds 1
 }
 Get-Service -Name $service | Select-Object Name,Status,StartType | ConvertTo-Json -Compress
 Get-NetIPAddress -InterfaceAlias 'AstraWGTest' -AddressFamily IPv4 | Select-Object InterfaceAlias,IPAddress,PrefixLength | ConvertTo-Json -Compress
 & 'C:\Program Files\WireGuard\wg.exe' show AstraWGTest public-key
} catch {
 if(Get-Service -Name $service -ErrorAction SilentlyContinue){ Start-Process 'C:\Program Files\WireGuard\wireguard.exe' -ArgumentList @('/uninstalltunnelservice','AstraWGTest') -Wait }
 Remove-NetFirewallRule -Name $firewall -ErrorAction SilentlyContinue
 throw
}
