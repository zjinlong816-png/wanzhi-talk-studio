'use strict'
const fs=require('node:fs'),path=require('node:path')
const {execFile}=require('node:child_process')
const {approved}=require('./production.cjs')
const music=require('./music117.cjs')
const covers=require('./cover117.cjs')
const runtime=require('./runtime.cjs')

const styleTopics={
 知识讲解:['口播','知识分享','成长'],
 短句:['口播','每日分享','清醒'],
 带货种草:['好物分享','实用技巧','种草'],
 个人观点:['个人观点','成长思考','表达']
}
const styleMusic=music.styleQueries
const failure=message=>({ok:false,message})
function chars(s,n){return Array.from(String(s||'')).slice(0,n).join('')}
function line(s,max){
 let value=String(s??'').replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim()
 value=value.replace(/^(?:标题|主题|封面标题|封面文案|简介|话题)[：:]\s*/,'').replace(/^["'“”‘’「」]+|["'“”‘’「」]+$/g,'').trim()
 return chars(value,max)
}
function sentenceTitle(s){return line(String(s||'').split(/[。！？!?\n]/)[0],30)}
function defaultTopics(p){
 return [...new Set([...(styleTopics[p.style]||['口播','分享']),String(p.platform||'').replace(/[^\p{L}\p{N}]/gu,'')])]
  .filter(Boolean).slice(0,5).map(x=>'#'+x).join(' ')
}
function fallbackMeta(p){
 const draft=String(p.drafts?.[p.chosen]||'').trim(),suggested=p.recommend?.[p.chosen]
 const sentences=draft.split(/[。！？!?]/).map(x=>x.trim()).filter(Boolean)
 const title=line(suggested?.title||sentenceTitle(draft)||p.name,42)
 const topics=line(suggested?.topics||defaultTopics(p),120)
 const intro=line(suggested?.intro||sentences.slice(0,2).join('。').slice(0,140)||draft,180)
 return {title,topics,intro,coverHeadline:chars(title.replace(/[，。！？：:]/g,''),14),coverSubtext:chars(intro,24),coverTag:chars(p.style||'口播',6),musicQuery:styleMusic[p.style]||music.fallbackQuery,engine:'规则整理 · 本机'}
}
function hashtags(raw,p){
 const parts=Array.isArray(raw)?raw.join(' '):String(raw||'')
 let tags=(parts.match(/#[^\s#,，、]+/g)||[]).map(x=>x.replace(/[。！？；：,.!?;:]+$/,''))
 if(tags.length<2){
  tags=[...tags,...parts.split(/[\s,，、;；]+/).map(x=>x.replace(/^#/,'').replace(/[。！？；：,.!?;:]+$/,'')).filter(x=>x&&x.length<=12).map(x=>'#'+x)]
 }
 for(const tag of defaultTopics(p).split(/\s+/)){
  if(tags.length>=5)break
  tags.push(tag)
 }
 return [...new Set(tags)].slice(0,5).join(' ')
}
function musicQuery(raw,p){
 const words=(String(Array.isArray(raw)?raw.join(' '):raw||'').match(/[A-Za-z][A-Za-z0-9'-]*/g)||[]).map(x=>x.toLowerCase()).slice(0,8)
 const value=words.join(' ')
 return words.length>=2?value:(styleMusic[p.style]||music.fallbackQuery)
}
function normalizeMeta(raw,p){
 const title=line(raw?.title,42),intro=line(raw?.intro,180)
 if(Array.from(title).length<4)throw Object.assign(Error('title'),{userMessage:'模型没有给出可用的视频标题，请重新生成。'})
 if(Array.from(intro).length<8)throw Object.assign(Error('intro'),{userMessage:'模型没有给出可用的简介，请重新生成。'})
 return {
  title,
  topics:hashtags(raw.topics,p),
  intro,
  coverHeadline:line(raw.coverHeadline,14)||chars(title.replace(/[，。！？：:]/g,''),14),
  coverSubtext:line(raw.coverSubtext,26)||chars(intro,24),
  coverTag:(line(raw.coverTag,8)||p.style||'口播').replace(/^#+/,''),
  musicQuery:musicQuery(raw.musicQuery,p),
  engine:String(raw.engine||'当前模型')
 }
}
function parseResult(stdout){
 const line=String(stdout||'').split(/\r?\n/).find(x=>x.startsWith('RESULT'))
 if(!line)throw Error('result')
 return JSON.parse(line.slice(6))
}
function setup({home,providers,getProject,register,fileRow,unchanged,engine}){
 let active
 function progress(event,stage,message){
  try{if(event?.sender&&!event.sender.isDestroyed())event.sender.send('publish-progress',{stage,message})}catch{}
 }
 function running(id,kind){
  if(active)return failure('已有素材生成任务进行中，请稍候。')
  active={id,kind,controller:new AbortController(),child:null}
  return null
 }
 function done(){active=null}
 function verifyBase(p){
  if(!approved(p))throw Object.assign(Error('approval'),{userMessage:'请先确认原文授权，并为当前稿选好文案。'})
  if(!String(p.drafts?.[p.chosen]||'').trim())throw Object.assign(Error('draft'),{userMessage:'当前草稿为空，请先选好要发布的版本。'})
 }
 function valid(id,snapshot){
  const now=getProject(id)
  return !!now&&now.text===snapshot.text&&now.chosen===snapshot.chosen&&now.drafts?.[now.chosen]===snapshot.script&&
   now.rights?.text?.key===snapshot.key&&now.rights?.text?.at===snapshot.at
 }
 async function localMeta(p,device){
  return new Promise(resolve=>{
   const child=execFile(runtime.node,[path.join(__dirname,'qwen117.mjs')],{windowsHide:true,timeout:600000,maxBuffer:2**20,env:runtime.childEnv({ELECTRON_RUN_AS_NODE:'1'})},(error,out)=>{
    if(active?.child===child)active.child=null
    if(error)return resolve(failure(error.killed?'已取消或超时，本机模型未返回结果。':'本机千问加载或运行失败，请检查模型与显卡环境。'))
    try{resolve({ok:true,data:parseResult(out)})}catch{resolve(failure('本机模型返回格式异常，请重新生成。'))}
   })
   if(active)active.child=child
   child.stdin.on('error',()=>{})
   child.stdin.end(JSON.stringify({script:p.drafts[p.chosen],platform:p.platform,style:p.style,device:device==='cpu'?'cpu':'vulkan',seed:73+((p.metaHistory?.length||0)*17)%90}))
  })
 }
 async function meta(event,id,p){
  const snapshot={text:p.text,key:p.rights?.text?.key,at:p.rights?.text?.at,chosen:p.chosen,script:p.drafts?.[p.chosen]}
  verifyBase(p)
  const selected=engine()
  progress(event,'meta',selected==='rules'?'正在根据当前稿整理标题、话题和简介…':'正在用 '+selected+' 分析文意并生成标题、话题、简介和封面文案…')
  let result
  if(String(selected).startsWith('api:')){
   result=await providers.generateMeta(p,String(selected).slice(4),()=>valid(id,snapshot))
  }else if(selected==='rules'){
   result={ok:true,data:fallbackMeta(p)}
  }else{
   result=await localMeta(p,selected)
   if(result.ok)result.data={...result.data,engine:'Qwen3 4B · 本机 '+String(result.data.device||'').toUpperCase()}
  }
  if(!result.ok)return failure(result.message)
  if(!valid(id,snapshot))return failure('文案或授权已变化，本次生成结果未采用。')
  try{return {ok:true,data:normalizeMeta(result.data,p)}}catch(error){return failure(error.userMessage||'模型返回内容不完整，请重新生成。')}
 }
 async function pickMusic(event,id,p,data){
  const query=music.safeQuery(data?.query||p.musicQuery||p.autoInfo?.musicQuery||styleMusic[p.style],p.style)
  const exclude=[p.musicMeta?.identifier,data?.exclude].filter(Boolean)
  progress(event,'music','正在检索 Internet Archive 公开曲库，只保留可商用或允许署名的 CC BY、CC BY-SA、CC0、公共领域音乐…')
  const track=await music.pick(query,{style:p.style,exclude},active.controller.signal)
  if(!track)return failure('没有找到符合授权条件且可解码的配乐，请换几个英文检索词再试。')
  progress(event,'music','找到《'+track.title+'》，正在下载并校验音频…')
  const download=await music.download(track,path.join(home,'自动配乐'),active.controller.signal)
  const media=await register('music',download.file)
  if(media.error)return failure(media.error)
  const meta={identifier:track.identifier,title:track.title,artist:track.artist,duration:download.duration,format:download.codec,
   license:track.license,licenseName:track.licenseName,licenseUrl:track.licenseUrl,attribution:track.attribution,
   attributionRequired:track.attributionRequired,pageUrl:track.pageUrl,source:track.source,query:track.requestedQuery||query,at:new Date().toISOString()}
  try{await fs.promises.writeFile(download.file+'.json',JSON.stringify({project:p.id,...meta},null,2),{flag:'wx'})}catch{}
  progress(event,'music','已找到《'+track.title+'》并存入本机。请核对来源与授权后勾选确认。')
  return {ok:true,media:{...media,name:chars(track.title,36)+'.mp3'},meta}
 }
 async function makeCover(event,id,p){
  const key=p.avatar?.token
  if(!key||p.rights?.avatar?.key!==key||!p.rights.avatar.at)return failure('请先在第 4 步确认肖像授权，再用授权画面制作封面。')
  const row=fileRow(key)
  if(row?.kind!=='avatar'||!unchanged(row))return failure('人物录像已移动或变化，请在第 4 步重新选择。')
  const info=normalizeCoverInfo(p)
  progress(event,'cover','正在从授权人物录像中选取清楚的正脸画面，并按生成的封面文案排版…')
  const built=await covers.make({video:row.file,info,landscape:!!p.landscape,workRoot:path.join(home,'自动封面')})
  const media=await register('cover',built.file)
  if(media.error)return failure(media.error)
  progress(event,'cover','自动封面已生成。请查看画面并确认有权使用后勾选确认。')
  return {ok:true,media:{...media,name:'自动封面.jpg'},meta:{headline:info.coverHeadline,subtext:info.coverSubtext,tag:info.coverTag,
   width:built.width,height:built.height,fontSize:built.fontSize,source:built.source,folder:built.folder,at:new Date().toISOString()}}
 }
 function normalizeCoverInfo(p){
  const base=p.autoInfo||fallbackMeta(p)
  const title=line(p.title,60)
  return {
   title:title||base.title,
   coverHeadline:line(base.coverHeadline,14)||chars((title||base.title).replace(/[，。！？：:]/g,''),14),
   coverSubtext:line(base.coverSubtext,26)||chars(base.intro||p.intro||'',24),
   coverTag:line(base.coverTag,8)||p.style||'口播',
   intro:base.intro||p.intro||''
  }
 }
 async function action(event,id,kind,data={}){
  const p=getProject(id)
  if(!p)return failure('项目不存在或已切换，请重新打开。')
  if(kind==='cancel'){
   active?.controller.abort()
   active?.child?.kill()
   return {ok:true,message:'已取消当前素材任务。'}
  }
  const busy=running(id,kind)
  if(busy)return busy
  try{
   if(kind==='meta')return await meta(event,id,p)
   if(kind==='music')return await pickMusic(event,id,p,data)
   if(kind==='cover')return await makeCover(event,id,p)
   return failure('未识别的素材操作。')
  }catch(error){
   if(error?.name==='AbortError'||active?.controller?.signal?.aborted)return failure('已取消本次素材任务，之前结果仍保留。')
   return failure(error?.userMessage||'素材生成未完成，请检查网络、模型或 D 盘空间后重试。')
  }finally{done()}
 }
 return {action,cancel:()=>{active?.controller.abort();active?.child?.kill()}}
}
module.exports={setup,fallbackMeta,normalizeMeta,hashtags,musicQuery}
