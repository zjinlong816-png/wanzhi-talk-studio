param(
 [Parameter(Mandatory=$true)][string]$PythonHome,
 [string]$Target=(Join-Path (Split-Path -Parent $PSScriptRoot) 'runtime119\python')
)
$ErrorActionPreference='Stop'
$sourceSite=Join-Path $PythonHome 'Lib\site-packages'
$targetSite=Join-Path $Target 'Lib\site-packages'
if(!(Test-Path -LiteralPath $sourceSite -PathType Container)){throw '来源 Python 缺少 Lib\site-packages。'}
New-Item -ItemType Directory -Path $targetSite -Force | Out-Null

$names=@(
 'PIL','pillow.libs','numpy','numpy.libs','cv2','opencv_python.libs',
 'onnxruntime','onnxruntime.libs','playwright','greenlet','pyee',
 'win32','win32com','win32comext','win32ctypes','pywin32_system32',
 'yaml','pyclipper','shapely','shapely.libs','tqdm',
 'flatbuffers','google','protobuf','sympy','mpmath','packaging','coloredlogs','humanfriendly','pyreadline3'
)
$files=@('six.py','typing_extensions.py','pywin32_bootstrap.py','pywin32.pth','pythoncom312.dll','pywintypes312.dll')
$patterns=@(
 'Pillow-*.dist-info','numpy-*.dist-info','opencv_python-*.dist-info','onnxruntime-*.dist-info',
 'playwright-*.dist-info','greenlet-*.dist-info','pyee-*.dist-info','pywin32-*.dist-info',
 'PyYAML-*.dist-info','six-*.dist-info','pyclipper-*.dist-info','shapely-*.dist-info','tqdm-*.dist-info',
 'flatbuffers-*.dist-info','protobuf-*.dist-info','sympy-*.dist-info','mpmath-*.dist-info','packaging-*.dist-info',
 'coloredlogs-*.dist-info','humanfriendly-*.dist-info','pyreadline3-*.dist-info','typing_extensions-*.dist-info',
 '_yaml*.pyd','pywintypes*.dll','pythoncom*.dll'
)

function Copy-Clean([string]$From,[string]$To){
 if((Get-Item -LiteralPath $From).PSIsContainer){
  New-Item -ItemType Directory -Path $To -Force | Out-Null
  Get-ChildItem -LiteralPath $From -Force | Where-Object {$_.Name -notin @('__pycache__','tests','test') -and $_.Extension -ne '.pyc'} | ForEach-Object {
   Copy-Clean $_.FullName (Join-Path $To $_.Name)
  }
 }else{Copy-Item -LiteralPath $From -Destination $To -Force}
}

foreach($name in $names){
 $from=Join-Path $sourceSite $name
 if(Test-Path -LiteralPath $from){Copy-Clean $from (Join-Path $targetSite $name)}
}
foreach($name in $files){
 $from=Join-Path $sourceSite $name
 if(Test-Path -LiteralPath $from){Copy-Item -LiteralPath $from -Destination (Join-Path $targetSite $name) -Force}
}
foreach($pattern in $patterns){
 Get-ChildItem -LiteralPath $sourceSite -Filter $pattern -Force -ErrorAction SilentlyContinue | ForEach-Object {
  Copy-Clean $_.FullName (Join-Path $targetSite $_.Name)
 }
}

$pth=Join-Path $Target 'python312._pth'
[IO.File]::WriteAllText($pth,"python312.zip`r`n.`r`nLib\site-packages`r`nimport site`r`n",[Text.Encoding]::ASCII)
$notice=Join-Path $Target 'THIRD-PARTY-NOTICES.txt'
[IO.File]::WriteAllText($notice,
 "Portable Python and installed third-party packages remain subject to their respective licenses.`r`n"+
 "License files and package metadata are preserved under Lib\site-packages\*.dist-info.`r`n",[Text.Encoding]::UTF8)

& (Join-Path $Target 'python.exe') -B -c "import PIL,numpy,cv2,onnxruntime,playwright,win32com,yaml,pyclipper,shapely,tqdm; print('PORTABLE_PYTHON_OK')"
if($LASTEXITCODE -ne 0){throw '便携 Python 依赖自检失败。'}
$size=(Get-ChildItem -LiteralPath $Target -Recurse -File | Measure-Object Length -Sum).Sum
[pscustomobject]@{target=$Target;files=(Get-ChildItem -LiteralPath $Target -Recurse -File).Count;sizeMiB=[math]::Round($size/1MB,1)} | ConvertTo-Json
