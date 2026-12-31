'use strict'
const fs=require('node:fs'),path=require('node:path'),processes=require('node:child_process')
const {createInterface}=require('node:readline')
const {promisify}=require('node:util'),{randomUUID,createHash}=require('node:crypto')
const heyAdapter=require('./hey114.cjs')
const {approved}=require('./production.cjs')
const runtime=require('./runtime.cjs')
const disk=fs.promises
const label=(cloned,visual)=>visual?'云端原视频对口型 · 当前授权配音':cloned?'克隆配音 · 未对口型':'系统试读 · 未对口型'
const personalLabel='AI 对口型 · 仅个人非商业预览 · 不可发布'
const privateOnly='对口型仅供个人非商业预览，不能导出或发布。请重新制作普通试片。'
const platforms={抖音:'https://creator.douyin.com/creator-micro/content/upload',快手:'https://cp.kuaishou.com/article/publish/video',小红书:'https://creator.xiaohongshu.com/publish/publish'}
function guard(ok,message){if(!ok){const e=new Error(message);e.display=message;throw e}}
function snapshot(p){
 return JSON.stringify([p.id,p.platform,p.text,p.base,p.chosen,p.drafts[p.chosen],p.trials?.[p.chosen],p.rights,p.voice,p.avatar,p.music,p.volume,p.cover,!!p.landscape,p.title,p.topics,p.intro])
}
function materials(p,fileRow,unchanged,lip=false){
 guard(approved(p),'请回到第 1 步确认文案授权，再核对第 2 步的草稿。')
 const rows={}
 for(const [k,name,step] of [['voice','声音',3],['avatar','肖像',4],['music','音乐',6],['cover','封面',6]]){
  if(step===6&&(lip||!p[k]))continue
  const key=p[k]?.token
  guard(key&&p.rights?.[k]?.key===key&&p.rights[k].at,'请在第 '+step+' 步确认'+name+'授权。')
  const row=fileRow(key)
  guard(row?.kind===k&&unchanged(row),name+'文件已变化，请重新选择并授权。')
  rows[k]=row
 }
 const t=p.trials?.[p.chosen]
 if(lip)guard(t?.cloned===true,'请在第 3 步确认声音授权，用我的声音生成克隆配音后再预览口型。')
 guard(t?.script===p.drafts[p.chosen]&&t.source===p.text&&t.token,'请在第 2 步为当前稿生成本机试读。')
 guard(matchesVoice(t,p),'声音或授权已变动，请用当前声音重新配音。')
 rows.trial=fileRow(t.token)
 guard(rows.trial?.kind==='trial'&&unchanged(rows.trial),'试读文件已变动，请回第 2 步重新试读。')
 if(lip)return rows
 guard(p.title.trim()&&p.topics.trim()&&p.intro.trim(),'请在第 6 步填好标题、话题和简介。')
 guard(Array.from(p.title.trim()).length<=60,'请把标题缩短到 60 字以内，以免封面放不下。')
 guard(Number(p.volume)>=0&&Number(p.volume)<=100,'请把音乐音量调到 0 至 100%。')
 return rows
}
function matchesVoice(t,p){
 return t.cloned===true ? t.voiceToken===p.voice.token&&t.voiceAt===p.rights.voice.at :
  (t.cloned===undefined||t.cloned===false)&&t.voiceToken===undefined&&t.voiceAt===undefined
}
const srtTime=ms=>new Date(ms).toISOString().slice(11,23).replace('.',',')
const assTime=ms=>new Date(Math.round(ms/10)*10).toISOString().slice(12,22)
function plain(s){return s.replace(/[\\{}\u0000-\u001f]/g,x=>({'\\':'＼','{':'｛','}':'｝'}[x]||' ')).trim()}
function wrap(text,cols){
 const a=Array.from(plain(text)),n=Math.ceil(a.length/cols),w=Math.ceil(a.length/n),lines=[]
 while(a.length){let cut=Math.min(w,a.length);if(/[，。！？；、：,.!?]/u.test(a[cut]||''))cut++;lines.push(a.splice(0,cut).join(''))}
 return lines.join('\\N')
}
async function cues(p,trial){
 const t=p.trials[p.chosen]
 let data
 try{data=JSON.parse(await disk.readFile(trial.file+'.json','utf8'))}
 catch{guard(false,'找不到对应的配音记录，请重新试读。')}
 guard(matchesVoice(data,p)&&!!data.cloned===!!t.cloned,'试读与克隆配音记录不匹配，请重新配音。')
 guard(data.id===p.id&&data.source===p.text&&data.script===t.script&&data.segments.length===t.segments.length&&data.segments.length,'试读和草稿不匹配，请重新试读。')
 let last=0
 return data.segments.map(({startMs,endMs},i)=>{
  const text=String(t.segments[i].text).replace(/[\r\n]+/g,' ').trim()
  guard(text&&Array.from(text).length<=40,'第 '+(i+1)+' 句字幕请保留 1 至 40 字，太长可以在草稿中分句后重新试读。')
  guard(Number.isInteger(endMs)&&startMs===last&&endMs>startMs&&endMs<=300000&&t.segments[i].startMs===startMs&&t.segments[i].endMs===endMs,'试读时间有误或超过 5 分钟，请重新试读。')
  last=endMs
  return {startMs,endMs,text}
 })
}
function captions(lines,wide,title,cloned,personal,visual=false){
 const [w,h]=personal|| (wide?[1920,1080]:[1080,1920])
 const bottom=personal?Math.round(h*.125):(wide?103:342)
 const header=['[Script Info]','ScriptType: v4.00+','PlayResX: '+w,'PlayResY: '+h,'ScaledBorderAndShadow: yes','WrapStyle: 2','[V4+ Styles]',
 'Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding',
 'Style: Words,Microsoft YaHei,'+(wide?57:64)+',&H00FFFFFF,&H00FFFFFF,&H00182122,&H70000000,-1,0,0,0,100,100,0,0,1,4,1,2,55,55,'+bottom+',1',
 personal?'Style: Flag,Microsoft YaHei,50,&H008CE6FF,&H00FFFFFF,&H30101519,&H30101519,-1,0,0,0,100,100,0,0,3,13,0,8,32,32,60,1':
 'Style: Flag,Microsoft YaHei,36,&H00FFFFFF,&H00FFFFFF,&H60132325,&H60132325,0,0,0,0,100,100,0,0,3,9,0,7,62,50,72,1',
 'Style: Cover,Microsoft YaHei,'+(wide?86:88)+',&H00FFFFFF,&H00FFFFFF,&H00232821,&H88000000,-1,0,0,0,100,100,1,0,1,4,2,5,50,50,0,1',
 '[Events]','Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text','Dialogue: 1,0:00:00.00,0:05:01.00,Flag,,0,0,0,,'+(personal?personalLabel:label(cloned))].join('\n')+'\n'
 const cols=personal?Math.min(24,Math.floor((w-110)/68)):(wide?24:14)
 const heading=header.replace('Dialogue: 1,0:00:00.00,0:05:01.00,Flag,,0,0,0,,'+(personal?personalLabel:label(cloned)),'Dialogue: 1,0:00:00.00,0:05:01.00,Flag,,0,0,0,,'+(personal?personalLabel:label(cloned,visual)))
 return {w,h,ass:heading+lines.map(s=>'Dialogue: 0,'+assTime(s.startMs)+','+assTime(s.endMs)+',Words,,0,0,0,,'+wrap(s.text,cols)).join('\n'),
 poster:header+'Dialogue: 0,0:00:00.00,0:00:05.00,Cover,,0,0,0,,'+wrap(title,wide?18:10),
 srt:lines.map((s,i)=>[i+1,srtTime(s.startMs)+' --> '+srtTime(s.endMs),s.text,''].join('\r\n')).join('\r\n')}
}
const source=f=>['-protocol_whitelist','file,pipe','-i',f]
const base=['-hide_banner','-v','error','-nostdin','-n','-progress','pipe:1','-nostats','-filter_complex_threads','3']
function plan(p,rows,seconds,w,h){
 const volume=Number(p.volume)/100,mix=rows.music&&volume>0
 const fit='scale='+w+':'+h+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2:color=0x102E32,setsar=1'
 const voice='[1:a:0]aresample=48000,aformat=channel_layouts=stereo,highpass=f=65,loudnorm=I=-16:TP=-2:LRA=9,aresample=48000,atrim=duration='+seconds+',asetpts=PTS-STARTPTS'
 const filters=['[0:v:0]setpts=PTS-STARTPTS,fps=25,'+fit+',ass=words.ass,format=yuv420p[v]']
 if(mix){
  filters.push(voice+',asplit=2[main][control]',
   '[2:a:0]aresample=48000,aformat=channel_layouts=stereo,atrim=duration='+seconds+',asetpts=PTS-STARTPTS,loudnorm=I=-18:TP=-3:LRA=9,aresample=48000,volume='+volume+',afade=t=out:st='+Math.max(0,seconds-.5)+':d=0.5[bed]',
   '[bed][control]sidechaincompress=threshold=0.015:ratio=10:attack=8:release=330[duck]',
   '[main][duck]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.89:latency=1[a]')
 }else filters.push(voice+'[a]')
 // Verified Vidu original-video output is a visual source only. Its audio
 // track is never mapped; the current authorised trial WAV supplies voice.
 const movie=[...base,...(rows.visual?[]:['-stream_loop','-1']),...source(rows.visual?.file||rows.avatar.file),...source(rows.trial.file),...(mix?['-stream_loop','-1',...source(rows.music.file)]:[]),'-filter_complex',filters.join(';'),'-map','[v]','-map','[a]','-map_metadata','-1','-c:v','libx264','-threads','4','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2','-b:a','160k','-movflags','+faststart','-t',String(seconds),'试片.mp4']
 const cover=[...base,...source(rows.cover?.file||rows.avatar.file),'-an','-vf','setpts=PTS-STARTPTS,'+fit+',drawbox=color=black@0.29:t=fill,ass=title.ass','-frames:v','1','-q:v','2','-update','1','封面.jpg']
 return {movie,cover}
}
function encode(job,args,seconds,onProgress){
 guard(!job.cancelled,'已取消制作，之前导出的文件仍在。')
 return new Promise((resolve,reject)=>{
   const child=processes.spawn(runtime.ffmpeg,args,{cwd:job.dir,windowsHide:true,stdio:['ignore','pipe','pipe'],env:runtime.childEnv()})
  job.child=child
  const timer=setTimeout(()=>{job.timedOut=true;child.kill()},1800000)
  let errors=''
  child.stderr.on('data',d=>errors=(errors+d).slice(-800))
  child.stdout.on('data',d=>{const m=/out_time_us=(\d+)/.exec(d.toString());if(m&&onProgress)onProgress(Math.min(98,Math.floor(+m[1]/10000/seconds)))})
  child.on('error',()=>{})
  child.once('close',code=>{
   clearTimeout(timer);job.child=null
   if(code===0&&!job.cancelled)return resolve()
   const e=new Error('ffmpeg '+code)
    e.display=job.cancelled?'已取消制作，之前导出的文件仍在。':job.timedOut?'处理超时，请缩短视频再试。':/No space|disk full/i.test(errors)?'本机磁盘空间不足，请腾出空间再试。':onProgress?'试片制作失败，请检查人物视频、音乐和本机视频组件。':'封面生成失败，请换一张图片或取消自选封面。'
   reject(e)
  })
 })
}
async function inspect(file,w,h,seconds,cloud=false){
 const {stdout}=await promisify(processes.execFile)(runtime.ffprobe,['-v','error','-show_entries','stream=codec_type,codec_name,width,height,duration,pix_fmt','-of','json',file],{windowsHide:true,timeout:15000,env:runtime.childEnv()})
 const streams=JSON.parse(stdout).streams,v=streams.find(x=>x.codec_type==='video'),a=streams.find(x=>x.codec_type==='audio')
 guard(v?.width===w&&v.height===h&&v.codec_name==='h264'&&(v.pix_fmt==='yuv420p'||(cloud&&v.pix_fmt==='yuvj420p'))&&a?.codec_name==='aac'&&Math.abs(v.duration-seconds)<.1&&Math.abs(a.duration-seconds)<.1,'试片尺寸或音画时长异常，未交付，请检查素材。')
}
async function videoStream(file){
 const {stdout}=await promisify(processes.execFile)(runtime.ffprobe,['-v','error','-protocol_whitelist','file,pipe','-show_entries','stream=codec_type,codec_name,width,height,duration,pix_fmt,r_frame_rate','-of','json',file],{windowsHide:true,timeout:15000,env:runtime.childEnv()})
 return JSON.parse(stdout).streams.find(x=>x.codec_type==='video')
}
const cancelled='已取消制作，之前导出的文件仍在。'
const outdated='预览或当前内容已变化，请重新制作预览。'
const save=(file,text)=>disk.writeFile(file,text,{flag:'wx'})
async function readRecord(file){
 try{return JSON.parse(await disk.readFile(file,'utf8'))}
 catch{guard(false,outdated)}
}
async function digest(file,job){
 const hash=createHash('sha256')
 for await(const bytes of fs.createReadStream(file,{highWaterMark:1024*1024})){
  guard(!job.cancelled,cancelled)
  hash.update(bytes)
 }
 return hash.digest('hex')
}
async function inputs(rows,job){
 const values=[]
 for(const row of Object.values(rows))values.push(await digest(row.file,job))
 values.push(await digest(rows.trial.file+'.json',job))
 return values.join('/')
}
const packageText=(p,srt)=>({
 '逐句字幕.srt':'\ufeff'+srt,'标题.txt':p.title,'话题.txt':p.topics,'简介.txt':p.intro,
 '发布信息.txt':[p.title,p.topics,p.intro].join('\n')
})
async function lipFrames(job,rows,raw,cpu,progress,check){
 check()
  const bin=runtime.python
 const args=['-B','-u','-X','utf8',path.join(__dirname,'lip_preview.py'),rows.avatar.file,rows.trial.file,raw]
 const {grid=96,fps=25}=job.profile||{}
 if(job.profile)args.push('--fps',String(fps),'--grid',String(grid))
 if(cpu)args.push('--cpu')
 const result=await new Promise((resolve,reject)=>{
   const child=processes.spawn(bin,args,{cwd:job.dir,windowsHide:true,stdio:['ignore','pipe','ignore'],env:runtime.childEnv()})
  job.child=child
  const timer=setTimeout(()=>{job.timedOut=true;child.kill()},3600000)
  const lines=createInterface({input:child.stdout,crlfDelay:Infinity})
  let data,change,last=0
  lines.on('line',line=>{
   const m=/^PROGRESS (\d+)$/.exec(line)
   if(m){
    const n=1+Math.floor(Math.min(100,Number(m[1]))*.82)
    if(n<=last||change)return
    try{check();progress(n);last=n}catch(e){change=e;child.kill()}
   }else if(line.startsWith('{')){
    try{data=JSON.parse(line)}catch{}
   }
  })
  child.once('error',()=>{})
  child.once('close',code=>{
   clearTimeout(timer);job.child=null
   if(change)return reject(change)
   resolve(code===0?data:{ok:false,message:data?.message})
  })
 })
 check()
 guard(!job.timedOut,'对口型超时，请缩短文案再试。')
 guard(result?.ok&&result.previewOnly===true&&result.fps===fps&&result.grid===grid,result?.message||'本机对口型失败，请检查 Python 环境和本机模型。')
 return result
}
function previewSize(info,edge){
 const limit=['3840','7680'].includes(edge)?Number(edge):1920
 const scale=Math.min(1,limit/Math.max(info.width,info.height))
 return [info.width,info.height].map(n=>Math.floor(n*scale/2)*2)
}
async function personalPreview(job,rows,lines,seconds,personal,cpu,progress,check){
 await disk.mkdir(personal,{recursive:true})
 job.dir=await disk.mkdtemp(path.join(personal,'预览-'))
 const raw=path.join(job.dir,randomUUID()+'.mp4'),file=path.join(job.dir,'仅个人预览.mp4')
 try{
  const info=await lipFrames(job,rows,raw,cpu,progress,check)
  job.sourceStart=info.sourceStart
  job.info=info
  guard(Math.abs(info.seconds-seconds)<.05,'对口型时长与配音不一致，请重新生成配音。')
  const [w,h]=previewSize(info,job.profile?.edge)
  job.size=w+'×'+h
  guard(w>0&&h>0,'无法读取原片画幅，请重新选择人物录像。')
  const size=[w,h].map(n=>Math.round(1080*n/Math.min(w,h)))
  const {ass}=captions(lines,w>h,'',true,size)
  await save(path.join(job.dir,'words.ass'),ass)
  const command=[...base,...source(raw),...source(rows.trial.file),'-map','0:v:0','-map','1:a:0',
   '-vf','scale='+w+':'+h+',setsar=1,ass=words.ass,format=yuv420p',
   '-map_metadata','-1','-metadata','comment='+personalLabel,'-c:v','libx264','-threads','4','-preset','veryfast','-crf',job.profile?.grid===256?'9':'15',
   '-c:a','aac','-ar','48000','-b:a','160k','-movflags','+faststart','-t',String(seconds),file]
  check()
  await encode(job,command,seconds,n=>progress(84+Math.floor(.15*n)))
  await inspect(file,w,h,seconds)
  return file
 }finally{
  // This UUID file is the private, generated silent intermediate, never an input.
  await disk.unlink(raw).catch(e=>{if(e.code!=='ENOENT')throw e})
 }
}
async function originalClip(job,rows,seconds,check){
 require('./vidu.cjs').originalQuote(seconds)
 const pathVideo=path.join(job.dir,'无声原片.mp4'),pathAudio=path.join(job.dir,'本地配音.wav')
 const inspectInput=async file=>{
  const {stdout}=await promisify(processes.execFile)(runtime.ffprobe,['-v','error','-protocol_whitelist','file,pipe','-show_entries','stream=codec_type,width,height,duration,codec_name','-of','json',file],{windowsHide:true,timeout:15000,env:runtime.childEnv()})
  return JSON.parse(stdout).streams
 }
 const input=(await inspectInput(rows.avatar.file)).find(x=>x.codec_type==='video')
 guard(input&&!(Number(input.duration)+.04<seconds),'人物录像比配音短，请换更长的录像或缩短配音。不会循环补帧。')
 check()
 await encode(job,[...base,...source(rows.avatar.file),'-map','0:v:0','-an','-sn','-dn','-map_metadata','-1','-map_chapters','-1','-t',String(seconds),'-vf','setpts=PTS-STARTPTS,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,format=yuv420p','-c:v','libx264','-threads','4','-preset','veryfast','-crf','16','-movflags','+faststart',pathVideo],seconds,()=>{})
 check()
 await encode(job,[...base,...source(rows.trial.file),'-map','0:a:0','-vn','-map_metadata','-1','-t',String(seconds),'-ar','24000','-ac','1','-c:a','pcm_s16le',pathAudio],seconds,()=>{})
 const streams=await inspectInput(pathVideo),v=streams[0],a=(await inspectInput(pathAudio))[0]
 guard(streams.length===1&&v.codec_name==='h264'&&Math.min(v.width,v.height)>=360&&Math.max(v.width,v.height)<=4096,'需要单边 360 至 4096 像素的清晰视频。未提交。')
 guard(Math.abs(v.duration-seconds)<.08&&Math.abs(a.duration-seconds)<.01,'录像与配音时长未对齐，未提交。')
 guard((await disk.stat(pathVideo)).size<=512*1024*1024,'本机传输上限 512 MB，请缩短试片。')
 check()
 return {kind:'original',frame:0,seconds,video:await disk.readFile(pathVideo),audio:await disk.readFile(pathAudio)}
}
async function cloudPreview(job,rows,lines,seconds,personal,progress,check,authorize,credential){
 const vidu=require('./vidu.cjs')
 await disk.mkdir(personal,{recursive:true})
 job.dir=await disk.mkdtemp(path.join(personal,job.original?'LipSync-':'Vidu-'))
 job.controller=new AbortController()
 const signal=job.controller.signal
 const clip=job.original?await originalClip(job,rows,seconds,check):await vidu.prepare(rows.avatar.file,rows.trial.file,seconds,job.dir).catch(()=>guard(false,'未能选出单人正脸或生成配音片段，未提交。'))
 job.sourceStart=clip.frame
 const raw=await vidu.generate({dir:job.dir,clip,check,authorize,signal,progress,credential})
 return finishCloud(job,rows,lines,seconds,raw,progress,check)
}
async function finishCloud(job,rows,lines,seconds,raw,progress,check){
 job.downloaded=true
 job.raw=raw
 progress(94)
 check()
 const result=await promisify(processes.execFile)(runtime.ffprobe,['-v','error','-protocol_whitelist','file,pipe','-show_entries','stream=codec_type,width,height,duration','-of','json',raw],{windowsHide:true,timeout:15000,env:runtime.childEnv()})
 const v=JSON.parse(result.stdout).streams.find(s=>s.codec_type==='video')
 // A service response may include padding to the next whole second.
 guard(v?.width&&v.height&&(Math.abs(Number(v.duration)-seconds)<.55||Math.abs(Number(v.duration)-Math.ceil(seconds))<.05),'云端片长有偏差，已保留云端原片，请核对后再用。')
 const file=path.join(job.dir,'仅个人预览.mp4')
 const {ass}=captions(lines,v.width>v.height,'',true,[v.width,v.height])
 await save(path.join(job.dir,'words.ass'),ass)
 await encode(job,[...base,...source(raw),...source(rows.trial.file),'-map','0:v:0','-map','1:a:0',
  '-vf','tpad=stop_mode=clone:stop_duration=0.6,ass=words.ass,format=yuv420p','-map_metadata','-1','-metadata','comment='+personalLabel,
  '-c:v','libx264','-preset','veryfast','-crf','15','-c:a','aac','-b:a','160k','-t',String(seconds),file],seconds,()=>{})
 progress(98)
 await inspect(file,v.width,v.height,seconds,true)
 return file
}
function setup({home,register,fileRow,unchanged,getProject,shell,test,authorizeCloud,viduCredential,hey,visuals}){
 const work=path.join(home,'试片制作'),packages=path.join(home,'发布包'),personal=path.join(home,'个人预览')
 let active
 return async(event,id,action)=>{
  if(action==='cancel'){
   if(active?.id!==id||!active?.cancellable)return {error:'当前没有可以取消的制作任务。'}
   active.cancelled=true
   active.controller?.abort();active.child?.kill()
   return {cancelled:true}
  }
  if(active)return {error:'正在处理试片，请等待完成或先取消。'}
  const original=action==='original10'||action==='originalFull'
  const cloud=original||action==='cloud5'||action==='cloudFull'
  const digital=heyAdapter.actions.includes(action)
  const lip=digital||cloud||action==='lip'||action==='lipCPU'
  const job=active={id,original,cancellable:lip||action==='preview'||action==='export'}
  const progress=n=>{
   if(!job.cancelled&&!event.sender.isDestroyed?.())event.sender.send('movie-progress',n)
  }
  try{
   const p=getProject(id)
   guard(p&&p.id===id,'请先打开要处理的项目。')
   if(digital){
    guard(p.heyMode===true&&hey,'请先切换到 HeyGem 数字人。')
    const version=snapshot(p)
    const check=()=>{
     guard(!job.cancelled,'已停止本机操作。已提交的 HeyGem 服务任务可能继续运行，旧片未改动。')
     const current=getProject(id)
     guard(current?.heyMode&&snapshot(current)===version&&current.rights.voice&&current.rights.avatar,'项目或授权已变化，已停止。')
    }
    const ctx={home,job,action,p,version,test,personal,hey,digest,check,progress,register,encode,base,source,inspect,captions,personalLabel}
    check()
    if(action==='heyImport')return await heyAdapter.handle(ctx)
    const rows=materials(p,fileRow,unchanged,true)
    const relative=path.relative(personal,rows.avatar.file)
    guard(relative.startsWith('..'+path.sep)||path.isAbsolute(relative),privateOnly)
    const all=await cues(p,rows.trial),total=all.at(-1).endMs/1000
    const seconds=action.endsWith('10')?Math.min(total,10):total
    const lines=all.filter(l=>l.startMs<seconds*1000).map(l=>({...l,endMs:Math.min(l.endMs,Math.round(seconds*1000))}))
    const initial=await inputs(rows,job)
    const recheck=async()=>{check();guard(await inputs(rows,job)===initial,'评测素材已变化，请重新选择。');check()}
    return await heyAdapter.handle({...ctx,rows,seconds,lines,full:seconds===total,recheck})
   }
   if(lip){
    guard(!p.heyMode,'请切回原方案后再制作。')
    guard(original?p.lipRoute==='original':p.lipRoute!=='original','请先切换到对应的方案。')
    guard(cloud?p.lipRoute!=='local':p.lipRoute!=='cloud','请先切换口型方案。')
    if(!cloud)job.profile={edge:p.lipEdge??'7680',grid:p.lipGrid==='96'?96:256,fps:['25','30'].includes(p.lipFps)?Number(p.lipFps):60}
   }
   if(action==='platform'){
    guard(Object.hasOwn(platforms,p.platform),'请选择抖音、快手或小红书。')
    if(!test)await shell.openExternal(platforms[p.platform])
    return {ok:true}
   }
   guard(lip||['preview','export','open'].includes(action),'未识别的试片操作。')
   const consumesPreview=action==='export'||action==='open'
   if(consumesPreview)guard(!p.preview?.previewOnly,privateOnly)
   const rows=materials(p,fileRow,unchanged,lip),version=snapshot(p),preview=p.preview
   const relative=path.relative(personal,rows.avatar.file)
   guard(relative.startsWith('..'+path.sep)||path.isAbsolute(relative),privateOnly)
   const check=()=>{
    guard(!job.cancelled,cancelled)
    const current=getProject(id)
    if(lip)guard(current&&!current.heyMode&&current.lipRoute===p.lipRoute,'口型方案已改变，请重新选择。')
    guard(current&&snapshot(current)===version,'文案、素材或授权已变化，请重新制作预览。')
    materials(current,fileRow,unchanged,lip)
    if(consumesPreview)guard(!current.preview?.previewOnly&&current.preview?.token===preview?.token&&current.preview?.coverToken===preview?.coverToken&&
     current.preview?.visualToken===preview?.visualToken&&current.preview?.visual?.previewToken===preview?.visual?.previewToken&&current.preview?.snapshot===version,outdated)
   }
   if(consumesPreview)guard(preview?.snapshot===version,outdated)
   if(job.cancellable)progress(0)
   const lines=await cues(p,rows.trial),seconds=lines.at(-1).endMs/1000
   if(!lip&&action==='preview'){
    const hit=visuals?.bestOriginal?.(p)
    if(hit){
     const visual=await register('visual',hit.raw)
     const row=fileRow(visual?.token)
     guard(row?.kind==='visual'&&unchanged(row)&&visuals.visualFile?.(row.file),'云端原视频整稿已变化，请重新生成或恢复后再试。')
     const info=await videoStream(row.file)
     guard(info?.codec_name==='h264'&&info.width>0&&info.height>0&&Number(info.duration)+.06>=seconds,'云端原视频整稿不完整或时长不足，请重新生成后再合成。')
     rows.visual={...row,meta:{source:'original',previewToken:hit.previewToken,engine:'Vidu · 原视频对口型',route:'original',scope:'full',at:hit.info?.at}}
    }else if(p.lipRoute==='original'&&p.trials[p.chosen]?.cloned){
     guard(false,'还没有与当前 '+(p.chosen?'B':'A')+' 稿配音匹配的云端原视频对口型整稿。请先到第 5 步生成整稿；这里不会拿原录像假装已经对口型。')
    }
   }else if(!lip&&consumesPreview&&preview?.visualToken){
    const row=fileRow(preview.visualToken)
    guard(row?.kind==='visual'&&unchanged(row)&&visuals?.visualFile?.(row.file),outdated)
    const hit=visuals?.bestOriginal?.(p)
    guard(hit&&hit.raw===row.file&&hit.previewToken===preview.visual?.previewToken,outdated)
    rows.visual=row
   }
   const fingerprints=await inputs(rows,job)
   check()
   if(lip){
    const length=action==='original10'?Math.min(10,seconds):action==='cloud5'?Math.min(5,seconds):seconds
    const confirm=async(...args)=>{
     guard(!test&&authorizeCloud,'隔离测试禁止提交云端。')
     const yes=await authorizeCloud(...args)
     check()
     if(yes)guard(await inputs(rows,job)===fingerprints,'素材已修改，未提交。')
     return yes
    }
    const file=cloud?await cloudPreview(job,rows,lines.filter(s=>s.startMs<length*1000).map(s=>({...s,endMs:Math.min(length*1000,s.endMs)})),length,personal,progress,check,confirm,viduCredential):await personalPreview(job,rows,lines,seconds,personal,action==='lipCPU'||p.lipDevice==='cpu',progress,check)
    guard(await inputs(rows,job)===fingerprints,'原文件在制作时变化，请重新选择并授权。')
    check()
    const movie=await register('movie',file)
    guard(movie?.token,'个人预览无法读取，请重新制作。')
    const raw=original&&length===seconds&&job.raw?await register('visual',job.raw):null
    check()
    progress(100)
    return {token:movie.token,seconds:length,source:original?'original':cloud?'cloud':'local',route:p.lipRoute||'hybrid',
     scope:length<seconds?'short':'full',engine:original?'Vidu · 原视频对口型':cloud?"Vidu S3":"本机 · "+job.info.grid+"×"+job.info.grid+" · "+job.info.fps+" 帧/秒 · "+job.info.device+" · 画面 "+job.size,
     ...(raw?.token?{rawToken:raw.token}:{}),snapshot:version,previewOnly:true,sourceStart:job.sourceStart}
   }
   const {w,h,ass,poster,srt}=captions(lines,p.landscape,p.title,p.trials[p.chosen].cloned,false,!!rows.visual)
   if(action==='preview'){
    await disk.mkdir(work,{recursive:true})
    job.dir=await disk.mkdtemp(path.join(work,'预览-'))
    const file=name=>path.join(job.dir,name)
    await save(file('words.ass'),ass)
    await save(file('title.ass'),poster)
    const args=plan(p,rows,seconds,w,h)
    await encode(job,args.movie,seconds,progress)
    check()
    await encode(job,args.cover,seconds)
    await inspect(file('试片.mp4'),w,h,seconds)
    guard(await inputs(rows,job)===fingerprints,'原文件在制作时变化，请重新选择并授权。')
    check()
    const video=await register('movie',file('试片.mp4')),cover=await register('cover',file('封面.jpg'))
    guard(video?.token&&cover?.token,'试片或封面无法读取，请重新制作。')
    const visual=rows.visual?{source:'original',token:rows.visual.token,previewToken:rows.visual.meta?.previewToken,
     engine:'Vidu · 原视频对口型',route:'original',scope:'full'}:null
    const result={token:video.token,coverToken:cover.token,seconds,snapshot:version,...(visual?{visualToken:visual.token,visual}: {})}
    await save(file('preview.json'),JSON.stringify({...result,fingerprints,
     video:await digest(file('试片.mp4'),job),cover:await digest(file('封面.jpg'),job)}))
    check()
    progress(100)
    return result
   }

   // Trust the registered local preview and its receipt, never a renderer-provided path.
   const video=fileRow(preview.token),cover=fileRow(preview.coverToken)
   guard(video?.kind==='movie'&&cover?.kind==='cover'&&unchanged(video)&&unchanged(cover),outdated)
   const dir=path.dirname(video.file)
   guard(path.dirname(dir)===work&&path.dirname(cover.file)===dir,outdated)
   const record=await readRecord(path.join(dir,'preview.json'))
   guard(record.snapshot===version&&record.token===preview.token&&record.coverToken===preview.coverToken&&
    record.fingerprints===fingerprints&&record.seconds===seconds&&preview.seconds===seconds&&
    record.visualToken===preview.visualToken&&record.visual?.previewToken===preview.visual?.previewToken,outdated)
   guard(await digest(video.file,job)===record.video&&await digest(cover.file,job)===record.cover,outdated)
   check()
   const texts=packageText(p,srt)
   if(action==='open'){
    const folder=preview.folder
    guard(typeof folder==='string'&&path.dirname(folder)===packages&&path.resolve(folder)===folder,'请先导出当前试片的发布包。')
    const receipt=await readRecord(path.join(dir,path.basename(folder)+'.json'))
    guard(receipt.folder===folder&&receipt.token===preview.token&&!(await disk.lstat(folder)).isSymbolicLink(),outdated)
    guard(await digest(path.join(folder,'试片.mp4'),job)===record.video&&await digest(path.join(folder,'封面.jpg'),job)===record.cover,outdated)
    for(const [name,text] of Object.entries(texts))guard(await disk.readFile(path.join(folder,name),'utf8')===text,outdated)
    check()
    if(!test)guard(!await shell.openPath(folder),'打开文件夹失败，请检查发布包路径。')
    return {folder}
   }
   progress(25)
   // Finish and revalidate in a private staging directory before exposing the package.
   await disk.mkdir(packages,{recursive:true})
   const stage=await disk.mkdtemp(path.join(work,'打包-'))
   const folder=path.join(packages,'试片-'+new Date().toISOString().slice(0,10)+'-'+randomUUID())
   await disk.copyFile(video.file,path.join(stage,'试片.mp4'),fs.constants.COPYFILE_EXCL)
   check()
   progress(60)
   await disk.copyFile(cover.file,path.join(stage,'封面.jpg'),fs.constants.COPYFILE_EXCL)
   for(const [name,text] of Object.entries(texts))await save(path.join(stage,name),text)
   guard(await digest(path.join(stage,'试片.mp4'),job)===record.video&&await digest(path.join(stage,'封面.jpg'),job)===record.cover,outdated)
   await save(path.join(dir,path.basename(folder)+'.json'),JSON.stringify({folder,token:preview.token}))
   check()
   job.cancellable=false
   await disk.rename(stage,folder)
   progress(100)
   return {folder}
  }catch(e){
   if(digital&&job.cancelled)return {error:'已停止工坊处理，原片和既有评测结果未改动。已提交的服务任务可能仍在运行。'}
   if(digital&&!e.display)return {error:'HeyGem 处理未完成。请核对评测文件、配套服务及本机磁盘空间，未切换到其他模型。'}
   if(cloud&&job.downloaded)return {error:'Vidu 视频已下载，'+(job.cancelled?'已停止本机处理。':(e.display||'本机试片处理失败。'))+'请勿重复付费提交。'}
   return {error:job.cancelled?(cloud&&job.dir&&fs.existsSync(path.join(job.dir,'提交记录.json'))?'已停止本机处理。若云端已受理仍可能扣费，请先核对订单。':cancelled):e.display||(e.code==='ENOSPC'?'本机磁盘空间不足，请腾出空间再试。':
    action==='platform'?'无法打开发布页，请检查默认浏览器。':action==='open'?'发布包已移动或不完整，请重新导出。':'试片处理失败，请检查素材、配音记录及本机磁盘空间。')}
  }finally{active=null}
 }
}
module.exports={previewSize,finishCloud,setup,snapshot,personalPreview,inspect,captions}

