'use strict'
const {personalPreview}=require('../app/movie.cjs')
const verified=require('./personal_gate.cjs')
const fs=require('node:fs'),path=require('node:path')
const {execFileSync}=require('node:child_process')
async function main(){
 const combined=process.argv[3]==='combined'
 const i=combined?0:Number(process.argv[3])-1
 if(process.argv[2]==='--help')return console.log('本机对照测试 --personal 1|2|3，或 --personal combined 整稿文件夹。仅复用通过双授权核验的试片。')
 if(process.argv[2]!=='--personal'||![0,1,2].includes(i))throw Error('argument')
 const data=await verified()
 if(combined&&!/^V104-full-[a-zA-Z0-9_-]+$/.test(process.argv[4]))throw Error('argument')
 const voice=combined?path.join(data.home,'本人配音',process.argv[4],'natural.wav'):data.waves[i]
 const meta=JSON.parse(fs.readFileSync(voice+'.json','utf8'))
 if(combined){
  const prev=JSON.parse(fs.readFileSync(data.waves[0]+'.json','utf8'))
  if(!meta.cloned||meta.voiceMode!=='natural'||prev.segments.map(s=>s.text).join('')!==meta.segments.map(s=>s.text).join(''))throw Error('draft')
 }
 const rows={avatar:{file:data.media.avatar},trial:{file:voice}},job={}
 const root=path.join(data.home,'个人预览')
 let invalid=false,checking=false
 const check=()=>{if(invalid)throw Error('authorization')}
 const tick=setInterval(async()=>{
  if(checking)return
  checking=true
  try{if((await verified()).stamp!==data.stamp)throw Error('grant')}
  catch{invalid=true;job.cancelled=true;job.child?.kill()}
  finally{checking=false}
 },1800)
 const t=Date.now()
 try{
  const out=await personalPreview(job,rows,meta.segments,meta.seconds,root,false,()=>{},check)
  check()
  if(job.sourceStart!==10.25||(await verified()).stamp!==data.stamp)throw Error('source')
  const tags=execFileSync('ffprobe',['-v','error','-show_entries','format_tags=comment','-of','json',out],{windowsHide:true,encoding:'utf8'})
  if(!JSON.parse(tags).format.tags.comment.includes('不可发布'))throw Error('watermark')
  console.log('clip',i+1,'start',job.sourceStart,'duration',meta.seconds,'elapsed',(Date.now()-t)/1000,'dir',path.basename(job.dir))
  if(combined)return
  const comparison=execFileSync('python',['-B','-X','utf8',path.join(__dirname,'lip_compare.py'),'--personal','--clip',String(i+1),'--new',out],{encoding:'utf8',windowsHide:true,timeout:400000})
  fs.writeFileSync(path.join(job.dir,'对照指标.json'),comparison,{flag:'wx'})
  console.log(comparison)
 }finally{clearInterval(tick)}
}
main().catch(e=>{console.error(e.display||e.message.slice(0,140));process.exitCode=1})
