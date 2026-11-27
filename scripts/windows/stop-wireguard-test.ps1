# Removes only this task's tunnel and firewall rule. Does not uninstall WireGuard.
$ErrorActionPreference='Stop'
$service='WireGuardTunnel$AstraWGTest'
if(Get-Service -Name $service -ErrorAction SilentlyContinue){
 $remove=Start-Process 'C:\Program Files\WireGuard\wireguard.exe' -ArgumentList @('/uninstalltunnelservice','AstraWGTest') -Wait -PassThru
 if($remove.ExitCode -ne 0){throw 'Tunnel service removal failed'}
}
Remove-NetFirewallRule -Name 'AstraWGTest-UDP-51876' -ErrorAction SilentlyContinue
Write-Output 'AstraWGTest service and task firewall removed. Private files retained locally for reproducibility.'
