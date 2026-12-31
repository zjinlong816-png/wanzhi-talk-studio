param([Parameter(Mandatory=$true)][string]$version,[switch]$Final)
$ErrorActionPreference='Stop'
if($version -notmatch '^V1\.\d{2,3}$'){throw '版本号无效'}
$project=Split-Path $PSScriptRoot
$save=Join-Path $project "回档/$version"
if(Test-Path "$save/校验清单.txt"){throw '该版本已经留档'}
[IO.Directory]::CreateDirectory($save)|Out-Null
$release=if($Final){"release/$version-final"}else{"release/$version"}
if(-not (Test-Path -LiteralPath (Join-Path $project "$release/万智口播工坊.exe"))){throw "未找到待回档程序"}
$manifest=foreach($folder in @('app','assets','scripts','models',$release)){
 $origin=Join-Path $project $folder
 $dest=Join-Path $save $folder
 if(Test-Path $dest){throw '已有回档，保留原样'}
 foreach($src in Get-ChildItem -LiteralPath $origin -Recurse -File){
   if($src.FullName -match '__pycache__|\.pyc$|\.log$|\.env$'){continue}
   $rel=$src.FullName.Substring($project.Length+1)
   $target=Join-Path $save $rel
   [IO.Directory]::CreateDirectory((Split-Path $target))|Out-Null
   [IO.File]::Copy($src.FullName,$target,$false)
   $hash=(Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
   if($hash -ne (Get-FileHash -LiteralPath $src.FullName -Algorithm SHA256).Hash){throw $rel}
   "$hash  $rel"
 }
}
$manifest|Set-Content -Encoding utf8 -LiteralPath "$save/校验清单.txt"
Write-Output "已核对 $($manifest.Count) 个文件，版本 $version"
