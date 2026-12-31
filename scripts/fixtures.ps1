$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
if(-not (Test-Path testdata)){New-Item testdata -ItemType Directory | Out-Null}
if(-not (Test-Path testdata\voice.wav)){
 Add-Type -AssemblyName System.Speech
 $voice=New-Object System.Speech.Synthesis.SpeechSynthesizer
 $voice.SelectVoice('Microsoft Huihui Desktop')
 $voice.SetOutputToWaveFile((Join-Path $PWD 'testdata\voice.wav'))
 $voice.Speak('大家好，今天我们来学习怎样拍摄一段清晰的口播视频。首先要找一个安静的房间。')
 $voice.Dispose()
}
if(-not (Test-Path testdata\demo.mp4)){ffmpeg -n -v error -f lavfi -i color=c=teal:s=320x480:r=24 -i testdata\voice.wav -c:v libx264 -c:a aac -shortest testdata\demo.mp4}
if(-not (Test-Path testdata\silent.mp4)){ffmpeg -n -v error -f lavfi -i color=c=teal:s=320x480:r=24:d=2 -an testdata\silent.mp4}
if(-not (Test-Path testdata\sample.wav)){ffmpeg -n -v error -stream_loop 3 -i testdata\voice.wav -t 35 -c:a pcm_s16le testdata\sample.wav}
if(-not (Test-Path testdata\avatar.mp4)){ffmpeg -n -v error -stream_loop 31 -i testdata\silent.mp4 -t 62 -c copy testdata\avatar.mp4}
if(-not (Test-Path testdata\cover.png)){Copy-Item assets\mark.png testdata\cover.png}
foreach($f in 'demo.mp4','silent.mp4','sample.wav','avatar.mp4','cover.png'){if(-not (Test-Path "testdata\$f")){throw "测试材料缺失 $f"}}
