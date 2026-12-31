param(
 [Parameter(Mandatory=$true)][string]$ReleaseDir,
 [Parameter(Mandatory=$true)][string]$OutputDir,
 [string]$Title='V1.19',
 [string]$FfmpegLicense=''
)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Get-FullPath([string]$Path){
 return [IO.Path]::GetFullPath($Path).TrimEnd('\')
}
function Sha256([string]$File){
 $stream=[IO.File]::OpenRead($File)
 try{
  $sha=[Security.Cryptography.SHA256]::Create()
  try{return ([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-','').ToLowerInvariant()}
  finally{$sha.Dispose()}
 }finally{$stream.Dispose()}
}

$ReleaseDir=Get-FullPath $ReleaseDir
$OutputDir=Get-FullPath $OutputDir
if(!(Test-Path -LiteralPath $ReleaseDir -PathType Container)){throw '未找到应用发布目录。'}
if(!(Test-Path -LiteralPath (Join-Path $ReleaseDir '万智口播工坊.exe') -PathType Leaf)){throw '发布目录缺少主程序。'}
if(Test-Path -LiteralPath $OutputDir){throw '安装包输出目录已存在，请指定新目录。'}

$csc=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if(!(Test-Path -LiteralPath $csc -PathType Leaf)){throw '未找到 Windows .NET Framework 4 C# 编译器。'}
$installerDir=Join-Path $project 'installer'
$temp=Join-Path $project ('release\.package-'+$Title+'-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp -Force | Out-Null
$setupStub=Join-Path $temp 'Setup.stub.exe'
$uninstaller=Join-Path $temp 'Uninstall.exe'
try{
 $refs=@('System.Windows.Forms.dll','System.Drawing.dll','System.IO.Compression.dll','System.IO.Compression.FileSystem.dll','Microsoft.CSharp.dll')
 $referenceArgs=@(); foreach($ref in $refs){$referenceArgs+=('/reference:'+$ref)}
 & $csc /nologo /target:winexe /optimize+ @referenceArgs ('/out:'+$setupStub) (Join-Path $installerDir 'Installer.cs')
 if($LASTEXITCODE -ne 0){throw '安装程序编译失败。'}
 & $csc /nologo /target:winexe /optimize+ @referenceArgs ('/out:'+$uninstaller) (Join-Path $installerDir 'Uninstaller.cs')
 if($LASTEXITCODE -ne 0){throw '卸载程序编译失败。'}
 Copy-Item -LiteralPath $uninstaller -Destination (Join-Path $ReleaseDir 'Uninstall.exe') -Force
 if(![string]::IsNullOrWhiteSpace($FfmpegLicense) -and (Test-Path -LiteralPath $FfmpegLicense -PathType Leaf)){
  $licenses=Join-Path $ReleaseDir 'LICENSES'
  New-Item -ItemType Directory -Path $licenses -Force | Out-Null
  Copy-Item -LiteralPath $FfmpegLicense -Destination (Join-Path $licenses 'FFmpeg-LICENSE.txt') -Force
 }

 $zip=Join-Path $temp 'payload.zip'
 [IO.Compression.ZipFile]::CreateFromDirectory($ReleaseDir,$zip,[IO.Compression.CompressionLevel]::Optimal,$false,[Text.Encoding]::UTF8)
 $payload=[IO.File]::OpenRead($zip)
 try{
  $sha=[Security.Cryptography.SHA256]::Create()
  try{$payloadHash=$sha.ComputeHash($payload)}
  finally{$sha.Dispose()}
  $payloadOffset=[int64]$payload.Length+0
 }finally{$payload.Close()}

 New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
 $setup=Join-Path $OutputDir ('万智口播工坊-'+$Title+'-Setup.exe')
 $stub=[IO.File]::ReadAllBytes($setupStub)
 $out=[IO.File]::Open($setup,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{
  $out.Write($stub,0,$stub.Length)
  $offset=$out.Position
  $input=[IO.File]::OpenRead($zip)
  try{$input.CopyTo($out,4*1024*1024)}finally{$input.Dispose()}
  $footer=New-Object byte[] 64
  [BitConverter]::GetBytes([int64]$offset).CopyTo($footer,0)
  [BitConverter]::GetBytes([int64]$payloadOffset).CopyTo($footer,8)
  $payloadHash.CopyTo($footer,16)
  [Text.Encoding]::ASCII.GetBytes("WZTS_PAYLOAD_V1`0").CopyTo($footer,48)
  $out.Write($footer,0,64)
  $out.Flush($true)
 }finally{$out.Dispose()}
 $hash=Sha256 $setup
 $hashFile=Join-Path $OutputDir ($Title+'-SHA256.txt')
 [IO.File]::WriteAllText($hashFile,($hash+'  '+[IO.Path]::GetFileName($setup)+"`r`n"),[Text.Encoding]::ASCII)
 [pscustomobject]@{
  setup=$setup; sizeBytes=(Get-Item -LiteralPath $setup).Length; sha256=$hash; hashFile=$hashFile
 } | ConvertTo-Json
}finally{
 if(Test-Path -LiteralPath $temp){Remove-Item -LiteralPath $temp -Recurse -Force}
}
