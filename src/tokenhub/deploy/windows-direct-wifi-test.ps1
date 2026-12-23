# Run as the existing Windows Pi CLI user. This uses its issued Key; no Key is printed.
param([string]$Profile='AstraRouter-Test',[string]$FallbackProfile='603')
$ErrorActionPreference='Stop'
$root=Join-Path $env:USERPROFILE '.pi\agent'
$log=Join-Path $env:USERPROFILE 'astra-tokenhub-direct-test.log'
$modelsPath=Join-Path $root 'models.json'
$previous=Get-Content $modelsPath -Raw
$passed=$false
function Log($s){Add-Content -Path $log -Value ((Get-Date -Format o)+' '+$s) -Encoding UTF8}
Set-Content -Path $log -Value 'AstraRouter direct Wi-Fi test' -Encoding UTF8
try {
    $auth=Get-Content (Join-Path $root 'auth.json') -Raw|ConvertFrom-Json
    if($auth.astra.key -notlike 'sk-astra-*'){throw 'Issued AstraRouter Key unavailable'}
    & netsh.exe wlan connect name="$Profile" | Out-Null
    $endpoint='http://10.77.0.1:18084/v1'
    $ready=$false
    for($i=0;$i -lt 20;$i++){
        Start-Sleep -Seconds 3
        if($i -gt 0 -and $i % 4 -eq 0){& netsh.exe wlan connect name="$Profile"|Out-Null}
        $address=Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue|Where-Object {$_.IPAddress -like '10.77.0.*'}|Select-Object -First 1
        if(!$address){continue}
        try {
            $r=Invoke-WebRequest -UseBasicParsing -Uri ($endpoint+'/models') -Headers @{Authorization=('Bearer '+$auth.astra.key)} -TimeoutSec 5
            if($r.StatusCode -eq 200){$ready=$true;Log ('Wi-Fi IPv4 '+$address.IPAddress+'; direct model endpoint HTTP 200');break}
        } catch { }
    }
    if(!$ready){throw 'Timed out waiting for direct board API'}
    $models=$previous|ConvertFrom-Json
    $models.providers.astra.baseUrl=$endpoint
    [IO.File]::WriteAllText($modelsPath,($models|ConvertTo-Json -Depth 30),[Text.UTF8Encoding]::new($false))
    $pi=Join-Path $env:APPDATA 'npm\pi.cmd'
    $result=& $pi --provider astra --model deepseek-flash --no-tools --no-session --print 'Reply with exactly ASTRA_DIRECT_WIFI_OK.' 2>&1
    $exit=$LASTEXITCODE
    if($exit -ne 0 -or ($result -join "`n") -notmatch 'ASTRA_DIRECT_WIFI_OK'){Log ('Pi CLI failed, exit '+$exit);throw 'Pi did not return the expected marker'}
    Log ('Pi CLI exit '+$exit+'; ASTRA_DIRECT_WIFI_OK')
    Log 'PASS: Wi-Fi and model endpoint direct to the board'
    $passed=$true
} catch {
    Log ('FAIL: '+$_.Exception.Message)
} finally {
    if(!$passed){[IO.File]::WriteAllText($modelsPath,$previous,[Text.UTF8Encoding]::new($false));& netsh.exe wlan connect name="$FallbackProfile"|Out-Null;Log 'Restored previous provider endpoint and Wi-Fi profile'}
}
if(!$passed){exit 1}
