'use strict'
const fs=require('node:fs'),path=require('node:path'),{Readable}=require('node:stream')
const {promisify}=require('node:util'),{execFile}=require('node:child_process')
const runtime=require('./runtime.cjs')
const fallbackQuery='gentle warm piano instrumental background'
const styleQueries={
 知识讲解:'gentle thoughtful piano instrumental background',
 短句:'soft minimal ambient piano instrumental',
 带货种草:'bright warm light instrumental background',
 个人观点:'calm warm piano instrumental background'
}
const licenses=/^https?:\/\/creativecommons\.org\/(?:publicdomain\/(zero|mark)|licenses\/(by|by-sa))(?:\/([\d.]+))?\/?(?:legalcode\/?)?$/i
function text(v){return Array.isArray(v)?v.join(' '):String(v??'')}
function strip(s){return text(s).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()}
function licenseInfo(url){
 const u=text(url).trim()
 const m=licenses.exec(u)
 if(!m)return null
 const domain=m[1]?.toLowerCase(),kind=m[2]?.toLowerCase(),version=m[3]||''
 if(domain==='zero')return {code:'CC0',name:'CC0 公共领域贡献',rank:0,url:u,attributionRequired:false}
 if(domain==='mark')return {code:'PDM',name:'公共领域标记',rank:1,url:u,attributionRequired:false}
 if(kind==='by-sa')return {code:'CC BY-SA '+version,name:'知识共享 署名-相同方式共享'+ (version?' '+version:''),rank:3,url:u,attributionRequired:true}
 return {code:'CC BY '+version,name:'知识共享 署名'+ (version?' '+version:''),rank:2,url:u,attributionRequired:true}
}
function durationSeconds(value){
 const raw=String(value??'').trim()
 if(!raw)return 0
 if(raw.includes(':')){
  const p=raw.split(':').map(Number)
  return p.every(Number.isFinite)?p.reduce((a,b)=>a*60+b,0):0
 }
 return Number(raw)||0
}
function safeQuery(value,style){
 const raw=String(value??'').replace(/[\r\n\t<>"]/g,' ').replace(/\s+/g,' ').trim().slice(0,100)
 return raw||styleQueries[style]||fallbackQuery
}
function scoreDoc(doc,query,lic){
 const hay=(text(doc.title)+' '+text(doc.subject)+' '+strip(doc.description)).toLowerCase()
 const title=text(doc.title).toLowerCase(),words=[...new Set(query.toLowerCase().match(/[a-z0-9]{3,}/g)||[])]
 let score=words.reduce((n,w)=>n+(title.includes(w)?8:hay.includes(w)?3:0),0)
 score-=lic.rank*2
 if(/\b(podcast|interview|sermon|lecture|episode|audiobook|radio show)\b/i.test(hay))score-=80
 if(!/\b(rain|wind|ocean|bird|cricket|forest|nature|sleep|meditation|yoga)\b/i.test(query)&&
    /\b(rain|birds?|crickets?|ocean waves|wind)\b/i.test(title))score-=12
 const downloads=Number(doc.downloads)||0
 return score+Math.min(3,Math.log10(downloads+1))
}
async function jsonFetch(url,timeout=25000,userSignal){
 const res=await fetch(url,{
  redirect:'error',
  signal:userSignal?AbortSignal.any([AbortSignal.timeout(timeout),userSignal]):AbortSignal.timeout(timeout),
  headers:{'Accept':'application/json','User-Agent':'WanzhiTalkStudio/1.17 (public-license music search)'}
 })
 if(!res.ok)throw Object.assign(Error('HTTP '+res.status),{userMessage:'公开曲库暂时无法访问，请稍后再试。'})
 const size=Number(res.headers.get('content-length'))||0
 if(size>2_000_000)throw Object.assign(Error('large'),{userMessage:'曲库响应过大，未继续读取。'})
 const raw=await res.text()
 if(Buffer.byteLength(raw)>2_000_000)throw Object.assign(Error('large'),{userMessage:'曲库响应过大，未继续读取。'})
 try{return JSON.parse(raw)}catch{throw Object.assign(Error('json'),{userMessage:'公开曲库返回格式异常，请稍后再试。'})}
}
function chooseFile(item,meta,lic){
 const files=Array.isArray(meta.files)?meta.files:[]
 const ranked=[]
 for(const f of files){
  const name=String(f.name||'')
  if(!/\.mp3$/i.test(name)||!/mp3/i.test(String(f.format||''))||name.includes('/')||name.includes('\\'))continue
  const size=Number(f.size)||0,duration=durationSeconds(f.length)
  if(size<400_000||size>25_000_000||duration<12||duration>900)continue
  const durationCost=Math.abs(duration-90)/90
  const quality=/_64kb\.mp3$/i.test(name)?3:0
  ranked.push({name,size,duration,score:durationCost+quality+Math.log10(size/1_000_000)})
 }
 ranked.sort((a,b)=>a.score-b.score)
 if(!ranked.length)return null
 const f=ranked[0],identifier=String(item.identifier)
 const creator=strip(meta.metadata?.creator||meta.metadata?.artist||item.creator||'')||'未注明作者'
 const title=strip(meta.metadata?.title||item.title||f.name.replace(/\.mp3$/i,''))||'未命名配乐'
 const author=creator.includes('@')?'':creator
 const attribution=author?`《${title}》— ${author}，${lic.name}，来源 Internet Archive`:`《${title}》，${lic.name}，来源 Internet Archive`
 return {identifier,title,artist:author||'未注明作者',fileName:f.name,size:f.size,duration:f.duration,format:String(f.format||'MP3'),
  license:lic.code,licenseName:lic.name,licenseUrl:lic.url,attributionRequired:lic.attributionRequired,
  pageUrl:'https://archive.org/details/'+encodeURIComponent(identifier),
  downloadUrl:'https://archive.org/download/'+encodeURIComponent(identifier)+'/'+encodeURIComponent(f.name),source:'Internet Archive'}
}
async function candidates(query,style,exclude=[],signal){
 const clean=safeQuery(query,style)
 const q=`mediatype:audio AND format:MP3 AND ${clean} AND licenseurl:*creativecommons.org* AND -subject:podcast AND -subject:podcasts AND -title:podcast`
 const params=new URLSearchParams({q,rows:'36',page:'1',output:'json'})
 params.append('fl[]','identifier');params.append('fl[]','title');params.append('fl[]','creator')
 params.append('fl[]','licenseurl');params.append('fl[]','subject');params.append('fl[]','description');params.append('fl[]','downloads')
 const result=await jsonFetch('https://archive.org/advancedsearch.php?'+params,30000,signal)
 const docs=result?.response?.docs
 if(!Array.isArray(docs))throw Object.assign(Error('search'),{userMessage:'公开曲库返回了无法识别的检索结果。'})
 const blocked=new Set(exclude.filter(x=>typeof x==='string'))
 const ranked=[]
 for(const doc of docs){
  if(!doc?.identifier||blocked.has(String(doc.identifier)))continue
  const lic=licenseInfo(doc.licenseurl)
  if(!lic)continue
  if(/\b(podcast|episode|interview|audiobook|radio show)\b/i.test(text(doc.title)+' '+text(doc.subject)))continue
  ranked.push({doc,lic,score:scoreDoc(doc,clean,lic)})
 }
 ranked.sort((a,b)=>b.score-a.score)
 return {query:clean,candidates:ranked.slice(0,8)}
}
async function inspectCandidate(entry,query,signal){
 const identifier=encodeURIComponent(String(entry.doc.identifier))
 const meta=await jsonFetch('https://archive.org/metadata/'+identifier,20000,signal)
 if(!meta?.metadata||String(meta.metadata.identifier||'')!==String(entry.doc.identifier))return null
 const lic=licenseInfo(meta.metadata.licenseurl||entry.doc.licenseurl)
 if(!lic||lic.code!==entry.lic.code)return null
 const track=chooseFile(entry.doc,meta,lic)
 return track?{...track,score:entry.score,query}:null
}
async function pick(query,{style='',exclude=[]}={},signal){
 const tries=[...new Set([safeQuery(query,style),styleQueries[style],fallbackQuery,'gentle piano instrumental calm'].filter(Boolean))]
 let lastQuery=safeQuery(query,style)
 for(const term of tries){
  lastQuery=term
  const first=await candidates(term,style,exclude,signal)
  const checked=await Promise.all(first.candidates.slice(0,6).map(x=>inspectCandidate(x,first.query,signal).catch(()=>null)))
  const found=checked.filter(Boolean).sort((a,b)=>b.score-a.score)
  if(found[0])return {...found[0],requestedQuery:safeQuery(query,style)}
 }
 return null
}
async function probe(file){
 const {stdout}=await promisify(execFile)(runtime.ffprobe,['-v','error','-show_entries','stream=codec_type,codec_name,duration:format=duration,size','-of','json',file],{windowsHide:true,timeout:15000,maxBuffer:2**20,env:runtime.childEnv()})
 const data=JSON.parse(stdout),audio=data.streams?.find(x=>x.codec_type==='audio')
 const duration=Number(audio?.duration||data.format?.duration)||0
 if(!audio||duration<1||Number(data.format?.size||0)>25_000_000)throw Error('audio')
 return {duration,codec:audio.codec_name}
}
async function download(track,dir,signal){
 if(!track?.downloadUrl||!/^https:\/\/archive\.org\/download\/[^/]+\/[^/]+$/.test(track.downloadUrl))throw Object.assign(Error('url'),{userMessage:'配乐下载地址不安全，已停止。'})
 await fs.promises.mkdir(dir,{recursive:true})
 const file=path.join(dir,'配乐-'+Date.now()+'-'+Math.random().toString(36).slice(2,10)+'.mp3')
 const response=await fetch(track.downloadUrl,{
  redirect:'follow',
  signal:signal?AbortSignal.any([AbortSignal.timeout(60000),signal]):AbortSignal.timeout(60000),
  headers:{'User-Agent':'WanzhiTalkStudio/1.17 (public-license music download)'}
 })
 if(!response.ok||!response.body){await response.body?.cancel();throw Object.assign(Error('download'),{userMessage:'配乐文件暂时无法下载，请换一首或稍后再试。'})}
 const length=Number(response.headers.get('content-length'))||0
 if(length>25_000_000){await response.body.cancel();throw Object.assign(Error('large'),{userMessage:'配乐文件超过 25 MB，已停止下载。'})}
 const out=fs.createWriteStream(file,{flags:'wx'})
 let bytes=0
 try{
  for await(const chunk of Readable.fromWeb(response.body)){
   bytes+=chunk.length
   if(bytes>25_000_000)throw Object.assign(Error('large'),{userMessage:'配乐文件超过 25 MB，已停止下载。'})
   if(!out.write(chunk))await new Promise((resolve,reject)=>{
    const finish=error=>{out.off('drain',drain);out.off('error',finish);error?reject(error):resolve()}
    const drain=()=>finish()
    out.once('drain',drain);out.once('error',finish)
   })
  }
  await new Promise((resolve,reject)=>{
   const finish=error=>{out.off('error',finish);error?reject(error):resolve()}
   out.once('error',finish);out.end(()=>finish())
  })
 }catch(e){
  out.destroy()
  throw e.userMessage?e:Object.assign(Error('download'),{userMessage:'配乐下载中断，请稍后再试。'})
 }
 try{return {file,...await probe(file),bytes}}catch{throw Object.assign(Error('probe'),{userMessage:'下载的配乐无法解码，未采用。'})}
}
module.exports={search:candidates,pick,inspectCandidate,chooseFile,durationSeconds,licenseInfo,safeQuery,download,probe,fallbackQuery,styleQueries}
