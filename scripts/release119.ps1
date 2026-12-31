param(
 [Parameter(Mandatory=$true)][string]$PythonHome,
 [Parameter(Mandatory=$true)][string]$Ffmpeg,
 [Parameter(Mandatory=$true)][string]$Ffprobe,
 [Parameter(Mandatory=$true)][string]$Cloudflared,
 [Parameter(Mandatory=$true)][string]$FfmpegLicense,
 [string]$PrivacyTermsFile=''
)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $project

& (Join-Path $PSScriptRoot 'prepare-python119.ps1') -PythonHome $PythonHome
if($LASTEXITCODE -ne 0){throw '便携 Python 准备失败。'}
$env:TALK_FFMPEG_SOURCE=$Ffmpeg
$env:TALK_FFPROBE_SOURCE=$Ffprobe
$env:TALK_CLOUDFLARED_SOURCE=$Cloudflared
$env:TALK_PORTABLE_PYTHON=(Join-Path $project 'runtime119\python')
$env:TALK_ELECTRON_RUNTIME=(Join-Path $project 'release\V1.18-release')
if($PrivacyTermsFile){$env:TALK_PRIVACY_FORBIDDEN_FILE=[IO.Path]::GetFullPath($PrivacyTermsFile)}
& node 'scripts\build.cjs' 'release\V1.19'
if($LASTEXITCODE -ne 0){throw 'V1.19 构建失败。'}
& node 'scripts\privacy-scan.cjs' 'release\V1.19' --report 'evidence\V1.19\隐私扫描.json'
if($LASTEXITCODE -ne 0){throw '脱敏扫描未通过，禁止封装安装包。'}
& 'scripts\package-installer.ps1' -ReleaseDir 'release\V1.19' -OutputDir 'release\V1.19-installer' -Title 'V1.19' -FfmpegLicense $FfmpegLicense
if($LASTEXITCODE -ne 0){throw '安装包封装失败。'}
