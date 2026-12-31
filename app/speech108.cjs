'use strict'
const path=require('node:path'),fs=require('node:fs'),cp=require('node:child_process')
const runtime=require('./runtime.cjs')
if(!runtime.localAsrModule)throw Error('本机语音识别模块尚未配置。')
const engine=require(runtime.localAsrModule)
const file=process.argv[2]
const data=cp.execFileSync(runtime.ffmpeg,['-v','error','-nostdin','-protocol_whitelist','file,pipe','-i',file,'-t','300','-vn','-ac','1','-ar','16000','-f','f32le','-'],{windowsHide:true,maxBuffer:22000000,env:runtime.childEnv()})
const pcm=new Float32Array(data.buffer,data.byteOffset,data.length/4)
const dir=engine.resolveModelDir(),lib=engine.resolveModule()
const model=['model.int8.onnx','model.onnx'].map(x=>path.join(dir,x)).find(f=>fs.existsSync(f))
const rec=new lib.OfflineRecognizer({featConfig:{sampleRate:16000,featureDim:80},modelConfig:{senseVoice:{model,language:'zh',useInverseTextNormalization:1},tokens:path.join(dir,'tokens.txt'),numThreads:4,provider:'cpu',debug:0},decodingMethod:'greedy_search'})
const segments=[]
function energy(pos){
 let sum=0
 for(let j=pos;j<Math.min(pcm.length,pos+1600);j++)sum+=pcm[j]*pcm[j]
 return sum/1600
}
for(let a=0,b;a<pcm.length;a=b){
 b=pcm.length
 if(b-a>96000){
  let low=Infinity
  for(let i=a+40000;i<=a+86400;i+=800){
   const e=energy(i)
   if(e<=low){low=e;b=i+800}
  }
 }
 let peak=0
 for(let i=a;i<b;i+=1600)peak=Math.max(peak,energy(i))
 if(peak<.000005)continue
 const stream=rec.createStream()
 stream.acceptWaveform({sampleRate:16000,samples:pcm.slice(a,b)})
 rec.decode(stream)
 const text=String(rec.getResult(stream)?.text||'').replace(/<\|[^|]*\|>/g,'').trim()
 if(/[\p{L}\p{N}]/u.test(text))segments.push({startMs:Math.round(a/16),endMs:Math.round(b/16),text})
}
process.stdout.write(JSON.stringify(segments))
