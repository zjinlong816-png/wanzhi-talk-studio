'use strict'
const path=require('node:path'),fs=require('node:fs/promises'),{execFile}=require('node:child_process')
const run=require('node:util').promisify(execFile)
const {parseCaptions}=require('./modules/extract.cjs')
const runtime=require('./runtime.cjs')
const options={windowsHide:true,maxBuffer:2**21,timeout:30000}
const input=['-v','error','-protocol_whitelist','file,pipe']
const stamp=n=>new Date(n).toISOString().slice(11,23).replace('.',',')
function srt(lines){
 return lines.map(({text,startMs,endMs},i)=>[i+1,stamp(startMs)+' --> '+stamp(endMs),text,''].join('\r\n')).join('\r\n')
}
async function recognize(file,mode='auto',progress=()=>{}){
 const meta=JSON.parse((await run(runtime.ffprobe,[...input,'-show_entries','stream=codec_type,index:format=duration','-of','json',file],{...options,env:runtime.childEnv()})).stdout)
 const ms=Math.round(1000*Number(meta.format.duration))
 if(!(ms>0&&ms<=300000))return {error:'请使用时长不超过 5 分钟的原片。'}
 const has=k=>meta.streams.some(x=>x.codec_type===k)
 function done(segments,source){
  const text=segments.map(x=>x.text).join('\n')
  return text.length>6000?{error:'识别超过 6000 字，请分段处理。'}:{text,segments,source}
 }
 if(mode==='auto')for(const s of meta.streams.filter(x=>x.codec_type==='subtitle').slice(0,5)){
  try{
   const {stdout}=await run(runtime.ffmpeg,[...input,'-i',file,'-map','0:'+s.index,'-f','srt','-'],{...options,env:runtime.childEnv()})
   const result=parseCaptions(stdout)
   if(result.ok)return done(result.segments,'内嵌字幕轨')
  }catch{}
 }
 let visual=[],ocrFailed=false
 if(mode!=='speech'&&has('video')){
  progress('正在本机逐段识别画面字幕，长片需要几分钟…')
  try{
   visual=JSON.parse((await run(runtime.python,['-B','-X','utf8',path.join(__dirname,'screen_text.py'),file,String(ms),...(mode==='screen'?['--full']:[])],{...options,timeout:900000,env:runtime.childEnv()})).stdout)
  }catch{ocrFailed=true}
  if(visual.length&&(mode==='screen'||!has('audio')||visual.length>=Math.ceil(ms/9000)&&visual.reduce((sum,v)=>sum+v.endMs-v.startMs,0)>=ms*.5))return done(visual,'画面字幕识别')
 }
 if(mode!=='screen'&&has('audio')){
  progress('正在本机按人声生成字幕…')
  try{
   const speech=JSON.parse((await run(runtime.node,[path.join(__dirname,'speech108.cjs'),file],{...options,timeout:300000,env:runtime.childEnv({ELECTRON_RUN_AS_NODE:'1'})})).stdout)
   if(speech.length)return done(speech,ocrFailed?'画面识别组件异常，已改用语音转写':'语音转写')
  }catch{if(!visual.length)return {error:'本机语音识别失败，请检查 SenseVoice 组件。'}}
 }
 if(visual.length)return done(visual,'画面字幕识别，可能不完整')
 return {error:ocrFailed?'画面识别组件运行失败，未生成字幕。':mode==='screen'?'画面文字未能识别，请试语音生成。':mode==='speech'?'未识别到清晰人声，请试画面识别。':'未能识别到可用文字或人声，请检查原片或尝试全画面识别。'}
}
async function online(url,home,progress,valid){
 const dir=await fs.mkdtemp(path.join(home,'字幕临时-')),file=path.join(dir,'source.mp4')
 try{
  progress('正在读取抖音公开分享视频，不需要上传素材…')
  const child=run(runtime.python,['-B','-X','utf8',path.join(__dirname,'public_video.py'),file],{...options,timeout:120000,env:runtime.childEnv()})
  child.child.stdin.on('error',()=>{})
  child.child.stdin.end(JSON.stringify({url}))
  const result=JSON.parse((await child).stdout)
  if(!result.ok)return result
  if(!valid())return {error:'授权或链接发生变化，已停止。'}
  return await recognize(file,'auto',progress)
 }finally{
  await fs.unlink(file).catch(()=>{})
  await fs.unlink(path.join(dir,'cv_debug.log')).catch(()=>{})
  await fs.rmdir(dir).catch(()=>{})
 }
}
module.exports={recognize,srt,online}
