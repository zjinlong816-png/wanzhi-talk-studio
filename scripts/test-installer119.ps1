param(
 [Parameter(Mandatory=$true)][string]$Setup,
 [Parameter(Mandatory=$true)][string]$WorkDir,
 [Parameter(Mandatory=$true)][string]$PythonExe
)
$ErrorActionPreference='Stop'
$Setup=[IO.Path]::GetFullPath($Setup)
$WorkDir=[IO.Path]::GetFullPath($WorkDir)
if(Test-Path -LiteralPath $WorkDir){throw '隔离验收目录已存在，请指定新目录。'}
$project=Split-Path -Parent $PSScriptRoot
$app=Join-Path $WorkDir 'app'
$desktop=Join-Path $WorkDir 'desktop'
$start=Join-Path $WorkDir 'start-menu'
$run=Join-Path $WorkDir 'run'
New-Item -ItemType Directory -Path $WorkDir,$desktop,$start -Force | Out-Null
function Quote([string]$Value){return '"'+$Value+'"'}
$installArgs=@('--silent','--no-launch','--install-dir',(Quote $app),'--desktop-dir',(Quote $desktop),'--start-menu-dir',(Quote $start))
$p=Start-Process -FilePath $Setup -ArgumentList $installArgs -PassThru -Wait -WindowStyle Hidden
if($p.ExitCode -ne 0){throw "安装程序退出码 $($p.ExitCode)"}
foreach($file in @('万智口播工坊.exe','Uninstall.exe','installer-info.json','resources\app\runtime.cjs','resources\bin\ffmpeg.exe','resources\bin\ffprobe.exe','resources\bin\cloudflared.exe','resources\python\python.exe')){
 if(!(Test-Path -LiteralPath (Join-Path $app $file) -PathType Leaf)){throw "安装后缺少 $file"}
}
$link=Join-Path $desktop '万智口播工坊 V1.19.lnk'
if(!(Test-Path -LiteralPath $link -PathType Leaf)){throw '未创建桌面快捷方式。'}
$shell=New-Object -ComObject WScript.Shell
$shortcut=$shell.CreateShortcut($link)
if([IO.Path]::GetFullPath($shortcut.TargetPath) -ne [IO.Path]::GetFullPath((Join-Path $app '万智口播工坊.exe'))){throw '快捷方式目标不正确。'}
$uninstallKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\WanzhiTalkStudio_1_19'
if(!(Test-Path -LiteralPath $uninstallKey)){throw '缺少卸载登记。'}

& $PythonExe -B -X utf8 (Join-Path $PSScriptRoot 'accept119.py') (Join-Path $app '万智口播工坊.exe') $run
if($LASTEXITCODE -ne 0){throw '安装后的程序启动验收失败。'}
& node (Join-Path $PSScriptRoot 'privacy-scan.cjs') $app --report (Join-Path $WorkDir 'installed-privacy.json')
if($LASTEXITCODE -ne 0){throw '安装目录脱敏复验失败。'}

$un=Join-Path $app 'Uninstall.exe'
$unArgs=@('--silent','--desktop-dir',(Quote $desktop),'--start-menu-dir',(Quote $start))
$p=Start-Process -FilePath $un -ArgumentList $unArgs -PassThru -Wait -WindowStyle Hidden
if($p.ExitCode -ne 0){throw "卸载程序退出码 $($p.ExitCode)"}
for($i=0;$i -lt 80 -and (Test-Path -LiteralPath $app);$i++){Start-Sleep -Milliseconds 250}
if(Test-Path -LiteralPath $app){throw '卸载后程序目录仍存在。'}
if(Test-Path -LiteralPath $link){throw '卸载后桌面快捷方式仍存在。'}
if(Test-Path -LiteralPath $uninstallKey){throw '卸载后登记仍存在。'}
if(!(Test-Path -LiteralPath (Join-Path $run 'data\studio.sqlite'))){throw '卸载误删了用户数据。'}
$result=[ordered]@{ok=$true;setup=$Setup;installed=$app;shortcutTarget=$shortcut.TargetPath;userDataPreserved=$true;testedAt=(Get-Date).ToString('o')}
$result|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $WorkDir 'result.json') -Encoding UTF8
$result|ConvertTo-Json
