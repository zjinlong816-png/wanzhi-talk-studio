'use strict'
const verified=require('./personal_gate.cjs'),fs=require('node:fs'),path=require('node:path'),runtime=require('../app/runtime.cjs')
const {execFile}=require('node:child_process')
async function main(){
 if(process.argv[2]==='--help')return console.log('本机已授权整稿试音 --personal natural|steady，写入独立目录。')
 const mode=process.argv[3]
 if(process.argv[2]!=='--personal'||!['natural','steady'].includes(mode))throw Error('arguments')
 const data=await verified()
 const old=JSON.parse(fs.readFileSync(data.waves[0]+'.json','utf8'))
 const dir=fs.mkdtempSync(path.join(data.home,'本人配音','V104-full-'))
 const file=path.join(dir,mode+'.wav')
 console.log(path.basename(dir))
 const r=await new Promise((resolve,reject)=>{
  const child=execFile(runtime.localVoicePython,['-B','-X','utf8',path.resolve(__dirname,'../app/local_voice.py'),file],{windowsHide:true,timeout:2400000},(err,stdout)=>{
   clearInterval(timer)
   if(err)return reject(Error('process'))
   try{resolve(JSON.parse(stdout))}catch{reject(Error('response'))}
  })
  let checking=false
  const timer=setInterval(async()=>{
   if(checking)return
   checking=true
   try{if((await verified()).stamp!==data.stamp)throw Error('authorization')}
   catch{child.kill()}finally{checking=false}
  },2000)
  child.stderr.on('data',x=>{const m=/PROGRESS \d+ \d+/.exec(x);if(m)console.log(m[0])})
  child.stdin.end(JSON.stringify({authorized:true,sample:data.media.voice,script:old.script,mode}))
 })
 if(!r.ok||data.stamp!==(await verified()).stamp)throw Error(r.message||'authorization')
 fs.writeFileSync(file+'.json',JSON.stringify(r),{flag:'wx'})
 console.log(r.voiceMode,r.guidedLines,r.seconds,r.segments.map(x=>x.endMs-x.startMs))
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
