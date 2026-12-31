'use strict'
const fs=require('node:fs'),path=require('node:path'),processes=require('node:child_process')
const {promisify}=require('node:util')
const exec=promisify(processes.execFile)
const runtime=require('./runtime.cjs'),python=runtime.python
function text(value,max){
 return Array.from(String(value??'').replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim()).slice(0,max).join('')
}
function configFor(info,landscape){
 return {
  headline:text(info.coverHeadline||info.title||info.fallback||'口播分享',18),
  subtext:text(info.coverSubtext||info.subtitle||'',34),
  tag:text(info.coverTag||info.style||'口播',8),
  width:landscape?1920:1080,height:landscape?1080:1920
 }
}
async function frameFrom(video,output){
 try{
  await exec(python,['-B','-u','-X','utf8',path.join(__dirname,'avatar_frame.py'),video,output],{windowsHide:true,timeout:90000,maxBuffer:2**20,env:runtime.childEnv()})
  if(fs.existsSync(output)&&fs.statSync(output).size>1000)return '清晰正脸选帧'
 }catch{}
 await exec(runtime.ffmpeg,['-hide_banner','-v','error','-nostdin','-n','-ss','1','-i',video,'-an','-frames:v','1','-q:v','2',output],{windowsHide:true,timeout:30000,maxBuffer:2**20,env:runtime.childEnv()})
 if(!fs.existsSync(output)||fs.statSync(output).size<1000)throw Error('无法从人物录像提取封面画面')
 return '开头画面选帧'
}
async function make({video,info,landscape,workRoot}){
 await fs.promises.mkdir(workRoot,{recursive:true})
 const folder=await fs.promises.mkdtemp(path.join(workRoot,'封面-'))
 const frame=path.join(folder,'原帧.jpg'),output=path.join(folder,'自动封面.jpg')
 const source=await frameFrom(video,frame)
 const cfg=configFor(info,landscape)
 const contract=path.join(folder,'排版信息.json')
 await fs.promises.writeFile(contract,JSON.stringify({frame,output,...cfg},null,2),{flag:'wx'})
 const result=await exec(python,['-B','-X','utf8',path.join(__dirname,'cover117.py'),contract],{windowsHide:true,timeout:60000,maxBuffer:2**20,env:runtime.childEnv()})
 let parsed
 try{parsed=JSON.parse(result.stdout)}catch{}
 if(!parsed?.ok||!fs.existsSync(output)||fs.statSync(output).size<10000)throw Error(parsed?.message||'封面排版失败，请检查中文字体或磁盘空间。')
 return {file:output,folder,frame,source,...parsed,info}
}
module.exports={make,configFor,text}
