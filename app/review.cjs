'use strict'
const path=require('node:path'), fs=require('node:fs')
const {createHash,randomUUID}=require('node:crypto')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const folder='V104-盲听与看片'
function setup(home,db){
 const query=(sql,...args)=>db.prepare(sql).get(...args)
 const fileRow=t=>query('SELECT * FROM media WHERE token=?',t)
 const unchanged=row=>{
  const s=fs.lstatSync(row.file)
  return s.isFile()&&s.size===row.bytes&&s.mtimeMs===row.stamp
 }
 const dir=path.join(home,'本人配音',folder)
 const clips=path.join(home,'个人预览')
 const allowed=new Map()
 let proof,signature,model
 function state(){
  const workspace=query('SELECT body FROM workspace WHERE id=1').body
  const grants=query('SELECT body FROM personal_library WHERE id=1').body
  const rights=JSON.parse(workspace).projects.map(p=>[p.id,p.voice?.token,p.avatar?.token,p.rights?.voice,p.rights?.avatar])
  return {workspace,signature:hash(JSON.stringify(rights)+'\n'+grants)}
 }
 function active(){
  try{
   if(!signature||state().signature!==signature)return false
   return proof.every(row=>unchanged(row)&&fileRow(row.token)?.file===row.file)
  }catch{return false}
 }
 async function open(){
  signature=null;allowed.clear()
  const snapshot=state()
  const insert=sql=>{if(!sql.startsWith('CREATE TABLE IF NOT EXISTS personal_library'))throw Error('read-only')}
  const library=require('./library.cjs').setup({home,query,fileRow,unchanged,insert})
  const defaults=await library.defaults(), rights={}
  const projects=JSON.parse(snapshot.workspace).projects
  proof=[]
  for(const kind of ['voice','avatar']){
   const r=defaults[kind].right
   const project=projects.find(p=>p.id===r.originProject)
   if(project?.[kind]?.token!==r.originToken||project.rights[kind]?.at!==r.at||!await library.verify(project,kind))throw Error('grant')
   rights[kind]=r
   proof.push(fileRow(r.key))
  }
  const list=JSON.parse(fs.readFileSync(path.join(dir,'清单.json'),'utf8'))
  if(list.stamp!==hash(JSON.stringify(rights)))throw Error('stale')
  function load(item,video){
   const root=video?clips:dir
   if(video?!/^预览-[a-zA-Z0-9_-]{6}$/.test(item.name):!/^[-a-zA-Z0-9_]+\.wav$/.test(item.name))throw Error('file')
   const file=video?path.join(root,item.name,'仅个人预览.mp4'):path.join(root,item.name)
   const s=fs.lstatSync(file)
   if(!s.isFile()||s.size>160*1024*1024||fs.realpathSync(file)!==file||hash(fs.readFileSync(file))!==item.digest)throw Error('changed')
   const token=randomUUID()
   allowed.set(token,{file,bytes:s.size,stamp:s.mtimeMs})
   return {token,label:String(item.label)}
  }
  model={sets:list.sets.map(x=>({title:String(x.title),blind:!!x.blind,items:x.items.map(y=>load(y,false))})),
         videos:list.videos.map(x=>x.map(y=>load(y,true)))}
  signature=snapshot.signature
  if(!active())throw Error('revoked')
  return model
 }
 function resource(token){
  const row=allowed.get(token)
  try{return row&&active()&&unchanged(row)?row.file:undefined}catch{return undefined}
 }
 return {open,resource,active}
}
module.exports={setup,hash,folder}
