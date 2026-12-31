'use strict'
const {execFile}=require('node:child_process'),path=require('node:path')
const voice=require('./modules/voice.cjs')
const {clean}=require('./clean110.cjs')
const runtime=require('./runtime.cjs')
const fail=message=>({ok:false,message})
const numbers=s=>(s.match(/\d+(?:[.,:：]\d+)*|第[一二三四五六七八九十]+步/g)||[]).join('|')
function inspect(raw,p){
 const chars=Number(p.target)*(p.unit==='秒'?4:1)
 const variants=[]
 const source=clean(p.text)
 for(const k of ['A','B']){
  const text=raw[k]?.trim(),title=raw['title'+k]?.trim()
  if(!text||!title||text.length>2000||/[｜]|<think>|\b(?:undefined|null)\b/.test(text))return fail('模型输出不完整，请重新生成或缩短原文。')
  if(numbers(p.text)!==numbers(text))return fail('模型改变了原稿的数字或步骤，已拦截。请重试或改用规则整理。')
  const parts=text.split(/[，。！？；\n]/).map(x=>x.trim()).filter(x=>x.length>=4)
  if(parts.some((x,i)=>parts.indexOf(x)!==i)||/(.{5,})\1/u.test(text))return fail('检测到重复语句，未采用，请重新生成。')
  const n=voice.countChars(text),warnings=voice.scanRisks(text)
  if(Math.abs(n-chars)>chars*.1)warnings.push({message:'与目标长度相差超过 10%，请再调整。'})
  variants.push({title,text,topics:['#'+p.style],intro:text.split(/[。！？]/)[0],chars:n,estimatedSeconds:+(n/4).toFixed(1),warnings})
 }
 const grams=s=>new Set(Array.from(s.matchAll(/(?=(.{6}))/gu),m=>m[1]))
 const [a,b]=variants.map(v=>grams(v.text))
 if(variants[0].text===variants[1].text||[...a].filter(x=>b.has(x)).length>Math.min(a.size,b.size)*.55)return fail('两稿内容过于接近，未采用，请重试。')
 return {ok:true,data:{variants,engine:'Qwen3 4B · '+(raw.device==='vulkan'?'Vulkan':'CPU'),cleaned:source!==p.text.trim()}}
}
let active
function generate(p,device){
 if(active)return fail('已有本机改写任务进行中。')
 if(voice.countChars(p.text)<voice.MIN_CHARS)return fail('原文过短，请补充后重试。')
 if(!voice.STYLES.includes(p.style)||!voice.PLATFORMS.includes(p.platform))return fail('请选择有效的平台和风格。')
 return new Promise(resolve=>{
  const child=active=execFile(runtime.node,[path.join(__dirname,'qwen110.mjs')],{windowsHide:true,timeout:600000,maxBuffer:2097152,env:runtime.childEnv({ELECTRON_RUN_AS_NODE:'1'})},(err,out)=>{
   active=null
   if(err)return resolve(fail(err.killed?'改写已取消或超时，原稿已保留。':'本机千问加载或运行失败，请在模型设置中切换设备或改用规则整理。'))
   try{resolve(inspect(JSON.parse(out.split(/\r?\n/).find(s=>s.startsWith('RESULT')).slice(6)),p))}
   catch{resolve(fail('本机模型返回格式异常，原稿已保留。'))}
  })
  child.stdin.on('error',()=>{})
  child.stdin.end(JSON.stringify({text:p.text,platform:p.platform,style:p.style,chars:Number(p.target)*(p.unit==='秒'?4:1),device}))
 })
}
module.exports={generate,inspect,cancel:()=>active?.kill()}
