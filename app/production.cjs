'use strict'
const {execFile}=require('node:child_process'),fs=require('node:fs'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const runtime=require('./runtime.cjs')
function python(tool,data,args=[],timeout=22000,job){
 return new Promise(resolve=>{
  const bin=tool==='local_voice'?runtime.localVoicePython:runtime.python
  const child=execFile(bin,['-B','-X','utf8',path.join(__dirname,tool+'.py'),...args],{windowsHide:true,timeout,maxBuffer:2**20,env:runtime.childEnv()},(err,out)=>{
   if(!err)try{return resolve(JSON.parse(out.replace(/^\uFEFF/,'')))}catch{}
   resolve({ok:false,message:err?.killed?'处理超时，已停止。':'本机处理组件无法启动，请检查 Python 环境。'})
  })
  if(job){
   job.child=child
   child.stderr.on('data',chunk=>{
    const m=/PROGRESS (\d+) (\d+)/.exec(chunk.toString())
    if(m&&!job.event.sender.isDestroyed())job.event.sender.send('voice-progress','已完成 '+m[1]+' / '+m[2]+' 句')
   })
  }
  child.stdin.on('error',()=>{})
  child.stdin.end(JSON.stringify(data))
 })
}
async function lookup(r){
 const {url,platform}=r.data
 const result=await python('public_captions',{url,platform,authorized:true})
 return result.ok?{ok:true,data:{url,platform,text:result.text,source:result.source}}:{...r,message:result.message}
}
const timestamp=ms=>new Date(ms).toISOString().slice(11,23).replace('.',',')
function approved(p){
 return !!p?.text?.trim()&&p.rights?.text?.key===p.text.trim()&&p.base===p.text&&!!p.drafts?.[p.chosen]?.trim()
}
function setup({home,register,fileRow,unchanged,getProject,shell,test}){
 let working
 return async(event,id,action)=>{
  if(action==='cancel'){
   if(!working||working.id!==id||working.action!=='clone')return {error:'当前没有可取消的配音。'}
   working.cancelled=true;working.child?.kill();return {cancelled:true}
  }
  if(working)return {error:'正在试读，请稍等。'}
  const job=working={event,id,action}
  try{
   const p=getProject(id)
   if(!approved(p))return {error:'请确认原文授权，并核对当前草稿。'}
   const script=p.drafts[p.chosen]
   const mode=p.voiceMode||'natural'
   const cloned=action==='clone'||(action==='export'&&p.trials?.[p.chosen]?.cloned===true)
   const voiceToken=p.voice?.token,voiceAt=p.rights?.voice?.at
   const voice=cloned&&voiceToken&&fileRow(voiceToken)
   function matches(current){return !cloned||!!(voiceAt&&current?.rights?.voice?.at===voiceAt&&current.rights.voice.key===voiceToken&&current.voice?.token===voiceToken&&voice?.kind==='voice'&&unchanged(voice))}
   if(!matches(p))return {error:'请先在第 3 步确认声音授权，检查样本是否可用。'}
   const current=()=>{
    const now=getProject(id)
    return !job.cancelled&&(!cloned||(now?.voiceMode||'natural')===mode)&&approved(now)&&matches(now)&&now.chosen===p.chosen&&now.text===p.text&&now.drafts[now.chosen]===script
   }
   if(action==='make'||action==='clone'){
    const dir=path.join(home,'readings')
    await fs.promises.mkdir(dir,{recursive:true})
    const file=path.join(dir,randomUUID()+'.wav')
    if(job.cancelled)return {error:'已取消配音。'}
    let r,monitor
    try{
     if(cloned)monitor=setInterval(()=>{
      try{if(current())return}catch{}
      job.child?.kill()
     },750)
     r=cloned?await python('local_voice',{sample:voice.file,authorized:true,script,mode},[file],3600000,job):await python('read_aloud',{script,target:p.unit==='秒'?Number(p.target):null},[file],90000)
    }finally{clearInterval(monitor)}
    if(job.cancelled)return {error:'已取消本次配音，旧配音已保留。'}
    if(!current())return {error:'文案或授权有变化，请重新试读。'}
    if(!r.ok)return {error:r.message}
    const info=await register('trial',file)
    if(info.error)return info
    if(cloned)Object.assign(r,{cloned:true,voiceToken,voiceAt})
    const metadata={script,source:p.text,id,segments:r.segments,...(cloned?{cloned:true,voiceToken,voiceAt,voiceMode:r.voiceMode,guidedLines:r.guidedLines}:{})}
    await fs.promises.writeFile(file+'.json',JSON.stringify(metadata),{flag:'wx'})
    if(!current())return {error:'配音条件已变化，请重试。'}
    return {...r,script,source:p.text,token:info.token}
   }
   const t=p.trials?.[p.chosen]
   if(action!=='export'||t?.script!==script||t.source!==p.text)return {error:'草稿有变化，请重新试读。'}
   const row=fileRow(t.token)
   if(row?.kind!=='trial'||!unchanged(row))return {error:'试读音频已移动或改变，请重新试读。'}
   const original=JSON.parse(await fs.promises.readFile(row.file+'.json','utf8'))
   if(!!original.cloned!==!!cloned||cloned&&(original.voiceToken!==voiceToken||original.voiceAt!==voiceAt||t.voiceToken!==voiceToken||t.voiceAt!==voiceAt))return {error:'配音授权已变化，请重新生成。'}
   if(original.script!==script||original.source!==p.text||original.id!==id||original.segments.length!==t.segments.length)return {error:'音频与草稿不匹配，请重新试读。'}
   const lines=t.segments.map(s=>String(s.text).replace(/[\r\n]+/g,' ').trim())
   if(lines.some(s=>!s||s.length>200))return {error:'每句字幕请填写 1 至 200 字。'}
   const srt=original.segments.map((seg,i)=>[i+1,timestamp(seg.startMs)+' --> '+timestamp(seg.endMs),lines[i],''].join('\r\n')).join('\r\n')
   if(!current())return {error:'请核对文案授权后重试。'}
   const dir=path.join(home,'试读导出')
   await fs.promises.mkdir(dir,{recursive:true})
   const label=cloned?'克隆配音':'系统试读'
   const folder=await fs.promises.mkdtemp(path.join(dir,label+'-'+new Date().toISOString().slice(0,10)+'-'))
   await fs.promises.copyFile(row.file,path.join(folder,label+'.wav'),fs.constants.COPYFILE_EXCL)
   await fs.promises.writeFile(path.join(folder,'逐句字幕.srt'),'\ufeff'+srt,{flag:'wx'})
   await fs.promises.writeFile(path.join(folder,'试读文案.txt'),script,{flag:'wx'})
   if(!test)await shell.openPath(folder)
   return {folder}
  }catch{return {error:'处理未完成，请检查本机磁盘空间，或重新生成试读。'}}
  finally{working=false}
 }
}
module.exports={setup,lookup,approved}
