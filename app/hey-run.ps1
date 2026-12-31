# Portable runner. Only contacts the local Duix-Avatar service. Never resubmits a task code.
param(
 [string]$Bundle=$PSScriptRoot,
 [string]$DataDir='',
 [ValidateRange(1,65535)][int]$Port=8383
)
$ErrorActionPreference='Stop'
function Invoke-DuixRequest([string]$Path,[string]$Payload) {
 $req=[Net.HttpWebRequest]::Create("http://127.0.0.1:$Port/easy/$Path")
 $req.Proxy=$null
 $req.AllowAutoRedirect=$false
 $req.Timeout=30000
 $req.ReadWriteTimeout=30000
 if($Payload){
  $req.Method='POST'
  $req.ContentType='application/json'
  $bytes=[Text.Encoding]::UTF8.GetBytes($Payload)
  $req.ContentLength=$bytes.Length
  $stream=$req.GetRequestStream()
  try{$stream.Write($bytes,0,$bytes.Length)}finally{$stream.Dispose()}
 }
 $resp=$req.GetResponse()
 try{
  if([int]$resp.StatusCode -ne 200){throw 'Unexpected HTTP response'}
  $reader=New-Object IO.StreamReader($resp.GetResponseStream())
  try{return ($reader.ReadToEnd()|ConvertFrom-Json)}finally{$reader.Dispose()}
 }finally{$resp.Dispose()}
}
function Write-NewText([string]$File,[string]$Text){
 $stream=[IO.File]::Open($File,[IO.FileMode]::CreateNew)
 try{$bytes=[Text.Encoding]::UTF8.GetBytes($Text);$stream.Write($bytes,0,$bytes.Length)}finally{$stream.Dispose()}
}
function Get-DuixHash([string]$File){
 $hash=[System.Security.Cryptography.SHA256]::Create()
 $inputStream=[IO.File]::OpenRead($File)
 try{return ([BitConverter]::ToString($hash.ComputeHash($inputStream))).Replace('-','').ToLowerInvariant()}
 finally{$inputStream.Dispose();$hash.Dispose()}
}
if([string]::IsNullOrWhiteSpace($DataDir)){$DataDir=[string]$env:TALK_DIGITAL_HUMAN_DATA_DIR}
if([string]::IsNullOrWhiteSpace($DataDir)){throw 'Missing TALK_DIGITAL_HUMAN_DATA_DIR. Configure the Duix temp directory first.'}
if(!(Test-Path -LiteralPath $DataDir -PathType Container)){throw 'Missing Duix temp directory. Check Docker volume.'}
$job=Get-Content -LiteralPath (Join-Path $Bundle 'job.json') -Raw -Encoding utf8|ConvertFrom-Json
$code=[string]$job.code
if($code -cnotmatch '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'){throw 'Bad job code'}
$base=Join-Path $Bundle "HeyGem-$code"
if(Test-Path -LiteralPath "$base.json"){throw 'Result already exists. No files replaced.'}
$video="$code.mp4";$audio="$code.wav"
foreach($pair in @(@('video.mp4',$video,$job.video),@('audio.wav',$audio,$job.audio))){
 $src=Join-Path $Bundle $pair[0];$dst=Join-Path $DataDir $pair[1]
 if((Get-DuixHash $src) -ne $pair[2]){throw 'Input file changed'}
 if(!(Test-Path -LiteralPath $dst)){[IO.File]::Copy($src,$dst,$false)}
 if((Get-DuixHash $dst) -ne $pair[2]){throw 'Existing input differs'}
}
$marker=Join-Path $Bundle 'submitted.txt'
if(!(Test-Path -LiteralPath $marker)){
 $body=@{audio_url=$audio;video_url=$video;code=$code;chaofen=0;watermark_switch=0;pn=1}|ConvertTo-Json -Compress
 Write-NewText $marker $code
 $r=Invoke-DuixRequest 'submit' $body
 if($r.code -ne 10000){throw 'Submit rejected. Check service before creating a new job.'}
}
$stop=[DateTime]::UtcNow.AddHours(2)
while([DateTime]::UtcNow -lt $stop){
 Start-Sleep -Seconds 2
 $r=Invoke-DuixRequest "query?code=$code" ''
 if($r.code -ne 10000 -or $null -eq $r.data.status -or $r.data.status -notin @(0,1,2)){throw 'Duix task unavailable or failed'}
 if($r.data.status -ne 2){
  $percent=[Math]::Min(99,[Math]::Max(0,[int]$r.data.progress))
  Write-Output "Progress $percent"
  continue
 }
 $name=([string]$r.data.result).Replace('\','/') -replace '^(/code/data/temp/|temp/|/)',''
 if($name -notmatch '^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.mp4$'){throw 'Unexpected output name'}
 $out=Join-Path $DataDir $name
 $item=Get-Item -LiteralPath $out
 if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -le 0 -or $item.Length -gt 4294967296 -or $item.LastWriteTimeUtc -lt (Get-Item -LiteralPath $marker).LastWriteTimeUtc.AddSeconds(-5)){throw 'Invalid output file'}
 $hash=Get-DuixHash $out
 if($hash -eq $job.video){throw 'Source returned unchanged'}
 if(!(Test-Path -LiteralPath "$base.mp4")){[IO.File]::Copy($out,"$base.mp4",$false)}
 if((Get-DuixHash "$base.mp4") -ne $hash){throw 'Result differs. Previous version kept.'}
 Write-NewText "$base.json" (@{code=$code;video=$job.video;audio=$job.audio;result=$hash}|ConvertTo-Json -Compress)
 Write-Output "Complete: HeyGem-$code.mp4 + .json"
 exit 0
}
throw 'Timeout. Run the same package again to resume polling.'
