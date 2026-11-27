param([Parameter(Mandatory=$true)][string]$MsiPath,[Parameter(Mandatory=$true)][string]$ExpectedSha256)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
$principal=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if(-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Administrator token required'}
$hash=(Get-FileHash -LiteralPath $MsiPath -Algorithm SHA256).Hash.ToLowerInvariant()
if($hash -ne $ExpectedSha256.ToLowerInvariant()){throw 'MSI transfer SHA256 mismatch'}
$signature=Get-AuthenticodeSignature -LiteralPath $MsiPath
if($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'WireGuard'){throw 'Official MSI signature invalid or unexpected publisher'}
Write-Output ('MSI_SHA256='+$hash)
Write-Output ('SIGNATURE='+$signature.Status+'; PUBLISHER='+$signature.SignerCertificate.Subject)
$work='C:\ProgramData\AstraRouter\wireguard-test'
if(-not(Test-Path $work)){New-Item -ItemType Directory -Path $work -Force | Out-Null}
& icacls.exe $work /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if($LASTEXITCODE -ne 0){throw 'Failed private directory ACL'}
$wg='C:\Program Files\WireGuard\wg.exe'
if(-not(Test-Path $wg)){
 $args=@('/i',('"'+$MsiPath+'"'),'DO_NOT_LAUNCH=1','/qn','/norestart','/L*v',('"'+$work+'\install.log"'))
 $installer=Start-Process msiexec.exe -ArgumentList $args -Wait -PassThru
 Write-Output ('MSI_EXIT='+$installer.ExitCode)
 if($installer.ExitCode -eq 3010 -or $installer.ExitCode -eq 1641){throw 'Installer reports reboot requirement; no reboot initiated, stop here'}
 if($installer.ExitCode -ne 0){throw 'MSI installation failed'}
}
if(-not(Test-Path $wg)){throw 'wg.exe missing after installation'}
$keyPath=Join-Path $work 'hub.key'
if(-not(Test-Path $keyPath)){
 $private=(& $wg genkey).Trim()
 if($LASTEXITCODE -ne 0 -or $private -notmatch '^[A-Za-z0-9+/]{43}=$'){throw 'Key generation failed'}
 [IO.File]::WriteAllText($keyPath,$private+"`n",[Text.Encoding]::ASCII)
}
$private=[IO.File]::ReadAllText($keyPath).Trim()
$public=($private | & $wg pubkey).Trim()
if($LASTEXITCODE -ne 0 -or $public -notmatch '^[A-Za-z0-9+/]{43}=$'){throw 'Public key derivation failed'}
[IO.File]::WriteAllText((Join-Path $work 'hub.pub'),$public+"`n",[Text.Encoding]::ASCII)
$private=$null
[pscustomobject]@{PublicKey=$public;Version=(Get-Item 'C:\Program Files\WireGuard\wireguard.exe').VersionInfo.FileVersion;PrivateDirectory=$work;TunnelInstalled=$false} | ConvertTo-Json -Compress
