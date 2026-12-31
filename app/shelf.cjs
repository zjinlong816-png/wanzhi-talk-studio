'use strict'
const path=require('node:path'),fs=require('node:fs'),{createHash}=require('node:crypto')
const {snapshot}=require('./movie.cjs')
const schema='CREATE TABLE IF NOT EXISTS local_previews(token TEXT PRIMARY KEY, body TEXT NOT NULL)'
const digest=s=>createHash('sha256').update(s).digest('hex')
function details(p,v){
 const t=p.trials?.[p.chosen]
 return {engine:v.engine,route:v.route||p.lipRoute||'hybrid',scope:v.scope||'full',
  trial:t?.token,draft:p.chosen,mode:t?.voiceMode,stamp:v.snapshot?digest(v.snapshot):null,
  ...(v.rawToken?{rawToken:v.rawToken}:{}),...(v.source==='hey'?v.original:{})}
}
function setup({home,query,all,insert,fileRow,unchanged,library}){
 const root=path.join(home,'个人预览')
  const rawName='Vidu原视频对口型返回.mp4'
 const projects=()=>JSON.parse(query('SELECT body FROM workspace WHERE id=1')?.body||'{}').projects||[]
 function intact(row){
  try{return row?.kind==='movie'&&path.dirname(path.dirname(row.file))===root&&unchanged(row)&&
   fs.lstatSync(row.file).isFile()&&!fs.lstatSync(path.dirname(row.file)).isSymbolicLink()}
  catch{return false}
 }
 function matches(p,info){
  return !!p&&['voice','avatar'].every(k=>library.valid(p,k)&&p.rights[k].key===info[k]?.key&&p.rights[k].at===info[k]?.at)
 }
 function allowed(row){
  if(row.kind!=='movie'||path.dirname(path.dirname(row.file))!==root)return true
  try{
   const info=JSON.parse(query('SELECT body FROM local_previews WHERE token=?',row.token)?.body)
   return intact(row)&&matches(projects().find(p=>p.id===info.project),info)
  }catch{return false}
 }
  function visualFile(file){
   try{
    if(!path.isAbsolute(file)||path.basename(file)!==rawName)return false
    const dir=path.dirname(file),st=fs.lstatSync(file)
    return path.dirname(dir)===root&&path.basename(dir).startsWith('LipSync-')&&
     !fs.lstatSync(dir).isSymbolicLink()&&st.isFile()&&st.size>0
   }catch{return false}
  }
  function bestOriginal(p){
   try{
    const t=p?.trials?.[p.chosen]
    if(!p?.id||!t?.token||!t.cloned||!t.seconds||!matches(p,{voice:p.rights?.voice,avatar:p.rights?.avatar}))return null
    for(const r of (all?all('SELECT token,body FROM local_previews ORDER BY rowid DESC'):[])){
     const info=JSON.parse(r.body)
     if(info.project!==p.id||info.route!=='original'||info.scope!=='full'||
      info.trial!==t.token||info.draft!==p.chosen||info.mode!==t.voiceMode||
      Math.abs(Number(info.seconds)-Number(t.seconds))>.02||!matches(p,info))continue
     const row=fileRow(r.token)
     if(!intact(row))continue
     const dir=path.dirname(row.file),raw=path.join(dir,rawName)
     if(!visualFile(raw))continue
     return {previewToken:r.token,rawToken:info.rawToken||null,raw,info,seconds:t.seconds}
    }
   }catch{}
   return null
  }
 function remember(p,preview,at=Date.now()){
  if(!preview?.previewOnly||!p?.rights?.voice||!p.rights.avatar)throw Error('preview')
  const row=fileRow(preview.token)
  if(!intact(row))throw Error('movie')
  const info={project:p.id,title:p.title?.trim()||p.name,voice:p.rights.voice,avatar:p.rights.avatar,
   seconds:preview.seconds,at,...details(p,preview)}
  insert('INSERT INTO local_previews VALUES(?,?)',preview.token,JSON.stringify(info))
 }
 function list(db){
  const all=projects(),items=[],history=new Map()
  // V1.12 and earlier saved no source on the shelf. Join only the original
  // completion event by token, never the route selected later.
  function legacy(id){
   if(!history.has(id)){
    const map=new Map()
    for(const h of db.prepare("SELECT body FROM history WHERE project=? AND event IN ('完成个人对口型预览','处理器完成个人对口型预览','完成 Vidu 短片','完成 Vidu 整稿') ORDER BY at").iterate(id)){
     try{
      const q=JSON.parse(h.body),v=q.lipPreview
      if(v?.token&&!map.has(v.token))map.set(v.token,details(q,{...v,scope:v.seconds<q.trials?.[q.chosen]?.seconds?'short':'full'}))
     }catch{}
    }
    history.set(id,map)
   }
   return history.get(id)
  }
  for(const r of db.prepare('SELECT token,body FROM local_previews ORDER BY rowid DESC').all()){
   const info=JSON.parse(r.body),p=all.find(x=>x.id===info.project)
   if(!matches(p,info))continue
   const row=fileRow(r.token)
   if(!intact(row))continue
   const meta=info.stamp?info:legacy(p.id).get(r.token)||{}
   const dir=path.basename(path.dirname(row.file))
   const source=dir.startsWith('LipSync-')?'original':dir.startsWith('HeyGem-')?'hey':dir.startsWith('Vidu-')?'cloud':dir.startsWith('预览-')?'local':'unknown'
   items.push({token:r.token,project:p.id,name:p.name,seconds:info.seconds,title:info.title,at:info.at,
    source,route:meta.route,scope:meta.scope,engine:meta.engine,draft:meta.draft,mode:meta.mode,
    audioGroup:meta.trial?digest(meta.trial):null,current:!!meta.stamp&&digest(snapshot(p))===meta.stamp,sameAudio:!!meta.trial&&meta.trial===p.trials?.[p.chosen]?.token})
  }
  return items.sort((a,b)=>b.at-a.at)
 }
  return {remember,list,allowed,bestOriginal,visualFile}
}
module.exports={schema,setup}
