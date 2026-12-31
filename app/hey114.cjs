'use strict'
const fs=require('node:fs'),disk=fs.promises,path=require('node:path'),http=require('node:http')
const {randomUUID,createHash}=require('node:crypto')
const cp=require('node:child_process'),run=require('node:util').promisify(cp.execFile)
const runner=path.join(__dirname,'hey-run.ps1')
const runtime=require('./runtime.cjs')
const fingerprint=s=>createHash('sha256').update(s).digest('hex')
const guard=(ok,display)=>{if(!ok)throw Object.assign(Error('HeyGem'),{display})}
const actions=['hey10','heyFull','heyPack10','heyPackFull','heyImport']
const taskRoot=home=>path.join(home,'HeyGem评测','任务包')
const receipt=(home,id)=>path.join(home,'HeyGem评测','记录',id+'.json')
const fresh=(f,t)=>disk.writeFile(f,t,{flag:'wx'})
async function probe(port=runtime.digitalHumanPort,folder=runtime.digitalHumanDataDir){
 const mounted=fs.existsSync(folder)&&fs.lstatSync(folder).isDirectory()
 const online=await new Promise(resolve=>{
  const req=http.get({hostname:'127.0.0.1',port,path:'/easy/query?code='+randomUUID(),agent:false},res=>{
   let data=''
   res.on('data',b=>{data+=b;if(data.length>65536)req.destroy()})
   res.on('error',()=>resolve(false))
   res.on('end',()=>{try{resolve(res.statusCode===200&&[9999,10000,10002,10003].includes(JSON.parse(data).code))}catch{resolve(false)}})
  })
  req.on('error',()=>resolve(false))
  const timer=setTimeout(()=>{req.destroy();resolve(false)},3000)
  req.once('close',()=>clearTimeout(timer))
 })
 return {online,mounted,ready:online&&mounted}
}
async function record(f){
 const s=await disk.lstat(f)
 guard(s.isFile()&&s.size<1024*1024,'评测记录异常。')
 return JSON.parse((await disk.readFile(f,'utf8')).replace(/^\uFEFF/,''))
}
function invoke(dir,job,progress,options={}){
 const folder=options.folder||runtime.digitalHumanDataDir,port=options.port||runtime.digitalHumanPort
 if(!folder)return Promise.reject(Object.assign(Error('digital human folder missing'),{display:'请先在“接口与组件”中配置数字人服务临时目录。'}))
 const args=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',runner,'-Bundle',dir,'-DataDir',folder,'-Port',String(port)]
 return new Promise((resolve,reject)=>{
  const child=job.child=cp.spawn('powershell.exe',args,{windowsHide:true,stdio:['ignore','pipe','ignore'],env:runtime.childEnv()})
  child.stdout.on('data',chunk=>{const m=String(chunk).match(/Progress (\d+)/);if(m)progress(20+Math.floor(+m[1]*.65))})
  child.once('error',reject)
  child.once('close',code=>{job.child=null;code===0?resolve():reject(Error('worker'))})
 })
}
async function makeBundle(ctx){
 const {job,home,p,rows,version,seconds,digest,check,encode,progress,lines,source,base}=ctx
 const code=randomUUID(),dir=job.dir=path.join(taskRoot(home),code)
 await disk.mkdir(taskRoot(home),{recursive:true})
 await disk.mkdir(path.dirname(receipt(home,code)),{recursive:true})
 await disk.mkdir(dir)
 const video=path.join(dir,'video.mp4'),audio=path.join(dir,'audio.wav')
 check()
 await encode(job,[...base,...source(rows.avatar.file),'-map','0:v:0','-an','-sn','-dn','-map_metadata','-1','-t',String(seconds),'-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,format=yuv420p','-c:v','libx264','-preset','veryfast','-crf','14','-threads','4',video],seconds,n=>progress(Math.floor(n*.15)))
 check()
 await encode(job,[...base,...source(rows.trial.file),'-map','0:a:0','-vn','-map_metadata','-1','-t',String(seconds),'-ar','16000','-ac','1','-c:a','pcm_s16le',audio],seconds,()=>{})
 await ctx.recheck()
 const manifest={code,video:await digest(video,job),audio:await digest(audio,job)}
 const trial=p.trials[p.chosen]
 const meta={...manifest,seconds,lines,project:p.id,stamp:fingerprint(version),draft:p.chosen,trial:trial.token,
  mode:trial.voiceMode,scope:ctx.full?'full':'short',voice:p.rights.voice,avatar:p.rights.avatar}
 check()
 await fresh(receipt(home,code),JSON.stringify(meta))
 await fresh(path.join(dir,'job.json'),JSON.stringify(manifest))
 await disk.copyFile(runner,path.join(dir,'hey-run.ps1'),fs.constants.COPYFILE_EXCL)
 await fresh(path.join(dir,'Run-HeyGem.cmd'),'@echo off\r\nsetlocal\r\nif "%TALK_DIGITAL_HUMAN_DATA_DIR%"=="" (\r\n echo 请先设置 TALK_DIGITAL_HUMAN_DATA_DIR 为 Duix-Avatar 的临时目录。\r\n pause\r\n exit /b 1\r\n)\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0hey-run.ps1" -DataDir "%TALK_DIGITAL_HUMAN_DATA_DIR%"\r\npause\r\n')
 await fresh(path.join(dir,'使用说明.txt'),'\uFEFF本包包含个人肖像和合成声音，仅供本人授权评测，不可发布。\r\n仅在可信的 Windows NVIDIA 设备运行，需已部署 Duix-Avatar 官方 Lite 或完整版，127.0.0.1:8383，并由目标机管理员设置 TALK_DIGITAL_HUMAN_DATA_DIR 指向其临时目录。\r\n在目标机本地磁盘双击 Run-HeyGem.cmd。服务会保留输入与结果。已提交时再次运行仅查询。将生成的 HeyGem-编号.mp4 与同名 .json 一起带回，工坊第 5 步选择 HeyGem → 取回成片，选中 MP4。保留原设备的评测记录。\r\n')
 return {dir,code}
}
async function receive(ctx,file,local){
 const {home,personal,p,job,digest,check,encode,base,source,inspect,captions,progress,personalLabel}=ctx
 const match=/^HeyGem-([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\.mp4$/i.exec(path.basename(file))
 guard(match&&path.isAbsolute(file)&&!file.startsWith('\\\\'),'请选择评测包返回的 HeyGem-编号.mp4，请勿改名。')
 const code=match[1]
 const m=await record(receipt(home,code)).catch(()=>null)
 guard(m&&m.code===code&&m.project===p.id&&['voice','avatar'].every(k=>m[k].key===p.rights[k].key&&m[k].at===p.rights[k].at),'找不到对应任务，或原项目、人物、声音授权不匹配。')
 const r=await record(file.slice(0,-4)+'.json').catch(()=>null)
 guard(r&&r.code===code&&r.audio===m.audio&&r.video===m.video&&r.result!==m.video,'请将成片与同名 JSON 回执放在一起，确保来自同一评测包。')
 const st=await disk.lstat(file)
 guard(st.isFile()&&st.size>0&&st.size<=4294967296,'成片无效或超过 4 GB。')
 check()
 await disk.mkdir(personal,{recursive:true})
 job.dir=await disk.mkdtemp(path.join(personal,'HeyGem-'))
 const raw=path.join(job.dir,'HeyGem原片.mp4')
 await disk.copyFile(file,raw,fs.constants.COPYFILE_EXCL)
 guard(await digest(raw,job)===r.result,'文件与回执校验不一致，未登记。')
 const {stdout}=await run(runtime.ffprobe,['-v','error','-protocol_whitelist','file,pipe','-f','mov','-show_entries','stream=codec_type,width,height,duration','-of','json',raw],{windowsHide:true,timeout:15000})
 const streams=JSON.parse(stdout).streams,v=streams.find(x=>x.codec_type==='video'),a=streams.find(x=>x.codec_type==='audio')
 guard(v?.width>200&&v.height>200&&v.width<=8192&&v.height<=8192&&a&&Math.abs(Number(v.duration)-m.seconds)<.6&&Math.abs(Number(a.duration)-m.seconds)<.6,'HeyGem 成片缺少音画、画幅不支持或时长不符，已保留原片。')
 check()
 const w=v.width&~1,h=v.height&~1
 const size=[w,h].map(n=>Math.round(1080*n/Math.min(w,h)))
 await fresh(path.join(job.dir,'words.ass'),captions(m.lines,w>h,'',true,size).ass)
 const out=path.join(job.dir,'仅个人预览.mp4')
 await encode(job,[...base,'-f','mov',...source(raw),'-map','0:v:0','-map','0:a:0','-vf','scale='+w+':'+h+',tpad=stop_mode=clone:stop_duration=0.6,ass=words.ass,format=yuv420p','-af','apad','-map_metadata','-1','-metadata','comment='+personalLabel,'-c:v','libx264','-threads','4','-preset','veryfast','-crf','14','-c:a','aac','-b:a','192k','-movflags','+faststart','-t',String(m.seconds),out],m.seconds,n=>progress(86+Math.floor(.12*n)))
 await inspect(out,w,h,m.seconds,true)
 check()
 const registered=await ctx.register('movie',out)
 guard(registered?.token,'无法登记 HeyGem 试片。')
 check()
 progress(100)
 return {previewOnly:true,token:registered.token,seconds:m.seconds,scope:m.scope,source:'hey',route:'hey',
  engine:'HeyGem · '+(local?'本机服务':'评测包导入')+' · '+w+'×'+h,original:{trial:m.trial,stamp:m.stamp,draft:m.draft,mode:m.mode}}
}
async function handle(ctx){
 const {action,test,job,check,hey,p,progress}=ctx
 if(action==='heyImport'){
  const file=await hey.pick()
  if(!file)return {aborted:true}
  check()
  return receive(ctx,file,false)
 }
 const pack=action.startsWith('heyPack')
 if(!pack)guard(!test&&(await probe()).ready,'未检出可用的本机 Duix-Avatar 服务。请使用离线评测包。')
 check()
 guard(ctx.seconds>=1,'请先生成至少 1 秒的克隆配音。')
 if(!await hey.confirm(pack,ctx.seconds))return {aborted:true}
 check()
 const {dir,code}=await makeBundle(ctx)
 check()
 if(pack)return {bundle:dir}
 progress(20)
 await invoke(dir,job,progress).catch(()=>guard(false,'HeyGem 任务未完成，已保留评测包。请在原包运行 Run-HeyGem.cmd 检查进度，避免重复提交。'))
 check()
 return receive(ctx,path.join(dir,'HeyGem-'+code+'.mp4'),true)
}
module.exports={actions,probe,handle,taskRoot,invoke}
