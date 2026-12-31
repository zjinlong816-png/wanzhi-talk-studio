'use strict'
const fs=require('node:fs'),path=require('node:path')
const gate=require('./personal_gate.cjs')
const {personalPreview}=require(process.argv.includes('--package')?'../release/V1.06-final/resources/app/movie.cjs':'../app/movie.cjs')
async function run(){
 if(process.argv[2]!=='--personal')throw Error('Use --personal only with an existing on-device grant')
 const g=await gate(),root=path.join(g.home,'个人预览'),src=path.join(root,'V105-Vidu-单次')
 if(JSON.parse(fs.readFileSync(path.join(src,'source.json'))).stamp!==g.stamp)throw Error('grant')
 const audio=path.join(src,'本地配音.wav')
 const rows={avatar:{file:g.media.avatar},trial:{file:audio}}
 const lines=JSON.parse(fs.readFileSync(path.join(g.home,'本人配音','V104-full-Pe3SyB','natural.wav.json'))).segments.filter(s=>s.startMs<5000).map(s=>({...s,endMs:Math.min(5000,s.endMs)}))
 for(const fps of (process.argv.includes('--baseline')?[25]:[30,60])){
  const job={profile:{fps,grid:fps===25?96:256}},t=Date.now()
  let checking=false
  const timer=setInterval(async()=>{
   if(checking)return
   checking=true
   try{if((await gate()).stamp!==g.stamp)throw Error('grant')}
   catch{job.cancelled=true;job.child?.kill()}finally{checking=false}
  },1600)
  try{
   if((await gate()).stamp!==g.stamp)throw Error('grant')
   const out=await personalPreview(job,rows,lines,5,root,false,()=>{},()=>{if(job.cancelled)throw Error('cancel')})
   if((await gate()).stamp!==g.stamp)throw Error('grant')
   const data={...job.info,elapsed:(Date.now()-t)/1000}
   fs.writeFileSync(path.join(job.dir,'推理信息.json'),JSON.stringify(data),{flag:'wx'})
   console.log(path.basename(job.dir),JSON.stringify(data))
  }finally{clearInterval(timer)}
 }
}
run().catch(e=>{console.error(e.display||e.message);process.exitCode=1})