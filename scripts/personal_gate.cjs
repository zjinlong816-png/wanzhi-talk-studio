// Only for the opt-in, on-device comparison. Never edit the workspace or issue a grant.
'use strict'
const path=require('node:path'),fs=require('node:fs'),{DatabaseSync}=require('node:sqlite'),runtime=require('../app/runtime.cjs')
const home=runtime.home()
async function verified(){
 const db=new DatabaseSync(path.join(home,'studio.sqlite'),{readOnly:true})
 try{
  const query=(q,...args)=>db.prepare(q).get(...args)
  const fileRow=k=>query('SELECT * FROM media WHERE token=?',k)
  const unchanged=r=>{try{const s=fs.lstatSync(r.file);return s.isFile()&&s.size===r.bytes&&s.mtimeMs===r.stamp}catch{return false}}
  function insert(sql){if(!sql.startsWith('CREATE TABLE IF NOT EXISTS personal_library'))throw Error('read-only')}
  const env={home,query,fileRow,unchanged,insert}
  const library=require('../app/library.cjs').setup(env)
  const shelf=require('../app/shelf.cjs').setup({...env,library})
  const load=()=>JSON.parse(query('SELECT body FROM workspace WHERE id=1').body)
  const picks=await library.defaults(), media={},source={}
  for(const k of ['voice','avatar']){
   const grant=picks[k]?.right
   const project=load().projects.find(x=>x.id===grant?.originProject)
   if(!project||project.rights?.[k]?.at!==grant.at||project[k]?.token!==grant.originToken||!await library.verify(project,k))throw Error('authorization')
   const row=library.stored(grant.originToken)
   if(!row||row.token!==picks[k].media.token||!unchanged(row))throw Error('modified')
   const orig=fileRow(grant.originToken)
   const digest=f=>require('node:crypto').createHash('sha256').update(fs.readFileSync(f)).digest('hex')
   if(!orig||!unchanged(orig)||digest(orig.file)!==digest(row.file))throw Error('original')
   source[k]=grant
   media[k]=row.file
  }
  const allowed=shelf.list(db).map(x=>fileRow(x.token).file)
  const clips=['BZE4Ho','r4DFvL','7MMMUt'].map(id=>path.join(home,'个人预览','预览-'+id,'仅个人预览.mp4'))
  if(!clips.every(f=>allowed.includes(f)))throw Error('shelf')
  const waves=['本人声音整稿1','本人口型短测2','本人口型短测3'].map(s=>path.join(home,'本人配音','V103-'+s+'.wav'))
  for(const wav of waves){
   const meta=JSON.parse(fs.readFileSync(wav+'.json','utf8'))
   if(!meta.cloned||![source.voice.key,source.voice.originToken].includes(meta.voiceToken)||!fs.lstatSync(wav).isFile())throw Error('sample')
  }
  return {home,media,waves,clips,stamp:require('node:crypto').createHash('sha256').update(JSON.stringify(source)).digest('hex')}
 }finally{db.close()}
}
module.exports=verified
if(require.main===module){
 if(process.argv[2]==='--help')console.log('只读核验本人声音、肖像、授权和旧试片。--check 或内部管道 --private-json')
 else if(['--check','--private-json'].includes(process.argv[2]))verified().then(r=>console.log(process.argv[2]==='--check'?'两项授权与原件、副本指纹一致，三组试片可读。':JSON.stringify(r))).catch(e=>{console.error('未通过核验',e.message.split(' ')[0]);process.exitCode=1})
 else process.exitCode=2
}
