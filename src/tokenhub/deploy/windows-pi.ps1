param([Parameter(Mandatory=$true)][string]$Endpoint,[string]$KeyFile)
$ErrorActionPreference='Stop'
# The independently issued Key arrives on stdin; never put a Key into a process argument.
if($KeyFile){$key=(Get-Content -LiteralPath $KeyFile -Raw).Trim();Remove-Item -LiteralPath $KeyFile -Force}else{$key=[Console]::ReadLine()}
if ($key -notmatch '^sk-astra-[a-f0-9]{48}$') { throw 'Invalid AstraRouter Key' }
$uri=[uri]$Endpoint
if ($uri.Scheme -ne 'http' -or $uri.Port -ne 18084 -or $uri.AbsolutePath.TrimEnd('/') -ne '/v1' -or $uri.Host -notmatch '^(10\.(77\.0|42\.76|88\.0)\.\d+|192\.168\.1\.192)$') { throw 'Expected AstraRouter private API URL' }
$root=Join-Path $env:USERPROFILE '.pi\agent'
if(!(Test-Path (Join-Path $root 'settings.json'))){throw 'Pi CLI configuration missing'}
$stamp=Get-Date -Format 'yyyyMMdd-HHmmss'
$backup=Join-Path $root ('astra-tokenhub-backup-'+$stamp)
New-Item -ItemType Directory -Path $backup | Out-Null
foreach($name in @('auth.json','models.json','settings.json')){if(Test-Path (Join-Path $root $name)){Copy-Item (Join-Path $root $name) $backup}}
function Read-Json($name){$file=Join-Path $root $name;if(Test-Path $file){return (Get-Content $file -Raw|ConvertFrom-Json)};return [pscustomobject]@{}}
function Write-Json($name,$obj){$path=Join-Path $root $name;$tmp=$path+'.astra.tmp';[IO.File]::WriteAllText($tmp,($obj|ConvertTo-Json -Depth 30),[Text.UTF8Encoding]::new($false));Move-Item -Force $tmp $path}
$auth=Read-Json 'auth.json';$auth|Add-Member -Force -NotePropertyName astra -NotePropertyValue ([pscustomobject]@{type='api_key';key=$key})
$models=Read-Json 'models.json';if(!$models.providers){$models|Add-Member -Force -NotePropertyName providers -NotePropertyValue ([pscustomobject]@{})}
$provider=[pscustomobject]@{name='AstraRouter TokenHub';baseUrl=$Endpoint;api='openai-completions';models=@([pscustomobject]@{id='deepseek-flash';name='DeepSeek Flash via AstraRouter';reasoning=$false;contextWindow=32768;maxTokens=2048},[pscustomobject]@{id='deepseek-v4-pro';name='DeepSeek Pro via AstraRouter';reasoning=$false;contextWindow=32768;maxTokens=2048})}
$models.providers|Add-Member -Force -NotePropertyName astra -NotePropertyValue $provider
$settings=Read-Json 'settings.json';$settings|Add-Member -Force -NotePropertyName defaultProvider -NotePropertyValue astra;$settings|Add-Member -Force -NotePropertyName defaultModel -NotePropertyValue 'deepseek-flash'
Write-Json 'auth.json' $auth;Write-Json 'models.json' $models;Write-Json 'settings.json' $settings
Write-Output ('Configured AstraRouter provider; existing configuration backed up to '+$backup)
