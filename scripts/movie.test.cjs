'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto')
const {execFileSync}=require('node:child_process'),{setup,snapshot}=require('../app/movie.cjs'),runtime=require('../app/runtime.cjs')
const tools=path.dirname(runtime.ffmpeg)+path.sep
const run=(exe,args)=>execFileSync(tools+exe+'.exe',args,{windowsHide:true,timeout:20000})
fs.mkdirSync(path.join(__dirname,'..','testdata'),{recursive:true})
const home=fs.mkdtempSync(path.join(__dirname,'..','testdata','movie-'))
const source=(name,filter,args=[])=>{
 const file=path.join(home,name)
 run('ffmpeg',['-v','error','-n','-f','lavfi','-i',filter,...args,file])
 return file
}
const media={
 voice:source('voice.wav','anullsrc=r=16000:cl=mono:d=30'),
 avatar:source('avatar.mp4','color=c=teal:s=128x144:r=3:d=60',['-an','-c:v','libx264']),
 music:source('noise.wav','anoisesrc=duration=0.8:color=pink:amplitude=0.01'),
 cover:source('cover.png','color=c=blue:s=160x90:d=1',['-frames:v','1'])
}
function fixture({wide=false,clone=false,seconds=2,avatar=media.avatar}={}){
 const rows=new Map(),events=[]
 const register=(kind,file)=>{
  const token=randomUUID(),stat=fs.statSync(file)
  rows.set(token,{token,kind,file,bytes:stat.size,stamp:stat.mtimeMs})
  return {token,name:path.basename(file)}
 }
 const unchanged=row=>{
  const stat=fs.statSync(row.file)
  return row.bytes===stat.size&&row.stamp===stat.mtimeMs
 }
 const text='自制测试。核对字幕。',at='2026-12-25T00:01:00.000Z'
 const p={id:randomUUID(),text,base:text,drafts:[text],chosen:0,platform:'抖音',landscape:wide,
  rights:{text:{key:text,at}},volume:12,title:'自制测试',topics:'#测试',intro:'合成画面和测试音。'}
 for(const [kind,file] of Object.entries({...media,avatar})){
  if(!wide&&['music','cover'].includes(kind))continue
  p[kind]=register(kind,file)
  p.rights[kind]={key:p[kind].token,at}
 }
 const trial=source(p.id+'.wav','sine=frequency=380:sample_rate=22050:duration='+seconds)
 const data={script:text,source:text,id:p.id,segments:[{text:'自制测试。',startMs:0,endMs:1000},{text:'核对字幕。',startMs:1000,endMs:seconds*1000}]}
 if(clone)Object.assign(data,{cloned:true,voiceToken:p.voice.token,voiceAt:at})
 fs.writeFileSync(trial+'.json',JSON.stringify(data),{flag:'wx'})
 p.trials=[{...data,token:register('trial',trial).token,seconds}]
 p.trials[0].segments[1].text='修正的字幕。'
 const handler=setup({home,register,fileRow:key=>rows.get(key),unchanged,getProject:id=>id===p.id?structuredClone(p):null,test:true})
 const event={sender:{send:(name,value)=>{assert.equal(name,'movie-progress');events.push(value)}}}
 const call=action=>handler(event,p.id,action)
 return {call,p,rows,events,event,handler,trial}
}
for(const wide of [false,true])test(wide?'横屏含自选封面、合成噪声混音和模拟克隆标识':'竖屏系统标识及自动封面',async()=>{
 const {p,call,events,rows}=fixture({wide,clone:wide})
 const result=await call('preview')
 assert.ifError(result.error)
 assert.equal(result.seconds,2)
 assert.equal(result.snapshot,snapshot(p))
 assert.equal(events.at(-1),100)
 assert.ok(events.length>2)
 p.preview=result
 const dir=path.dirname(rows.get(result.token).file)
 for(const name of ['words.ass','title.ass'])assert.match(fs.readFileSync(path.join(dir,name),'utf8'),wide?/克隆配音 · 未对口型/:/系统试读 · 未对口型/)
 const exported=await call('export')
 assert.ifError(exported.error)
 const folder=p.preview.folder=exported.folder
 assert.equal(path.dirname(folder),path.join(home,'发布包'))
 assert.deepEqual(fs.readdirSync(folder).sort(),['封面.jpg','试片.mp4','逐句字幕.srt','标题.txt','话题.txt','简介.txt','发布信息.txt'].sort())
 assert.equal(fs.readFileSync(path.join(folder,'发布信息.txt'),'utf8'),[p.title,p.topics,p.intro].join('\n'))
 assert.match(fs.readFileSync(path.join(folder,'逐句字幕.srt'),'utf8'),/00:00:01,000 --> 00:00:02,000\r\n修正的字幕。/)
 for(const file of ['试片.mp4','封面.jpg']){
  const {streams}=JSON.parse(run('ffprobe',['-v','error','-show_streams','-of','json',path.join(folder,file)]))
  assert.deepEqual([streams[0].width,streams[0].height],wide?[1920,1080]:[1080,1920])
  if(file.endsWith('mp4')){
   assert.equal(streams[0].codec_name,'h264')
   assert.equal(streams[1].codec_name,'aac')
   assert.ok(Math.abs(streams[0].duration-streams[1].duration)<.1)
  }
 }
 assert.deepEqual(await call('open'),{folder})
 const again=await call('export')
 assert.ok(again.folder&&again.folder!==folder)
 p.preview.folder=home
 assert.ok((await call('open')).error)
 p.preview.folder=folder
 p.title='新标题'
 assert.ok((await call('export')).error)
 p.preview.snapshot=snapshot(p)
 assert.ok((await call('export')).error)
 p.title='自制测试';p.preview.snapshot=snapshot(p)
 delete p.rights.avatar
 assert.match((await call('export')).error,/肖像/)
})
test('逐项拦截缺失授权、假克隆、试读记录错配、时间轴变化和非法平台',async()=>{
 const {p,call,trial}=fixture({wide:true})
 for(const k of ['text','voice','avatar','music','cover']){
  const old=p.rights[k];delete p.rights[k]
  assert.match((await call('preview')).error,/授权/)
  p.rights[k]=old
 }
 const t=p.trials[0]
 t.cloned=true
 assert.match((await call('preview')).error,/授权/)
 t.voiceToken=p.voice.token;t.voiceAt=p.rights.voice.at
 assert.match((await call('preview')).error,/克隆/)
 delete t.cloned;delete t.voiceToken;delete t.voiceAt
 t.segments[0].endMs=250
 assert.match((await call('preview')).error,/时间/)
 p.platform='file:///bad'
 assert.ok((await call('platform')).error)
 for(const platform of ['快手','抖音','小红书']){
  p.platform=platform
  assert.deepEqual(await call('platform'),{ok:true})
 }
 fs.appendFileSync(trial,'new')
 assert.match((await call('preview')).error,/变动/)
})
test('旧授权不能套用新配音，克隆配音也不能冒充系统试读',async()=>{
 const {p,call}=fixture({clone:true})
 p.rights.voice.at='2026-12-25T01:01:00.000Z'
 assert.match((await call('preview')).error,/声音/)
 const t=p.trials[0]
 delete t.cloned;delete t.voiceToken;delete t.voiceAt
 assert.match((await call('preview')).error,/克隆/)
})
test('任务可取消，其他项目不可误停，制作中撤权不会发出试片',async()=>{
 const {call,handler,event,p}=fixture()
 const preview=call('preview')
 assert.ok((await handler(event,'unrelated','cancel')).error)
 assert.ok((await call('preview')).error)
 assert.deepEqual(await call('cancel'),{cancelled:true})
 assert.match((await preview).error,/取消/)
 const again=call('preview')
 delete p.rights.avatar
 assert.match((await again).error,/授权/)
})
test('视频编码进行中能取消，取消后不返回预览文件',async()=>{
 const {call,event}=fixture({seconds:10})
 let updates=0,cancel
 event.sender.send=()=>{if(++updates===2)cancel=call('cancel')}
 const result=await call('preview')
 assert.deepEqual(await cancel,{cancelled:true})
 assert.match(result.error,/取消/)
 assert.equal(result.token,undefined)
})
test('个人口型预览拒绝系统试读、撤权和无脸原片',async()=>{
 const regular=fixture()
 assert.match((await regular.call('lip')).error,/克隆配音/)
 const {p,call}=fixture({clone:true})
 p.title=p.topics=p.intro=''
 assert.match((await call('lipCPU')).error,/单人正脸/)
 delete p.rights.avatar
 assert.match((await call('lip')).error,/肖像/)
})
test('口型预览运行中可取消，取消不注册个人试片',async()=>{
 const {call,event,rows}=fixture({clone:true})
 let cancel
 event.sender.send=(_,n)=>{if(n===1)cancel=call('cancel')}
 const result=await call('lip')
 assert.deepEqual(await cancel,{cancelled:true})
 assert.match(result.error,/取消/)
 assert.equal([...rows.values()].some(r=>r.kind==='movie'),false)
})
for(const action of ['lip','lipCPU'])test(action+' 使用模拟坐标走完本机模型、字幕和音轨，个人预览不能导出',async t=>{
 // Only fake the landmark coordinates on test color bars. The ONNX sessions,
 // CLI, ffmpeg, progress handling, media registration and export guard are real.
 const processes=require('node:child_process'),original=processes.spawn
 let calls=0
 t.mock.method(processes,'spawn',(bin,args,options)=>{
  if(!bin.endsWith('python.exe'))return original(bin,args,options)
  calls++
  assert.equal(args.includes('--cpu'),action==='lipCPU')
  const script=args.findIndex(a=>a.endsWith('lip_preview.py'))
  assert.ok(script>0)
  const driver='import sys;sys.path.insert(0,'+JSON.stringify(__dirname)+');from lip_test import lip,marker;lip.Tracker.locate=marker;sys.exit(lip.main())'
  return original(bin,[...args.slice(0,script),'-c',driver,...args.slice(script+1)],options)
 })
 const [w,h]=action==='lip'?[540,960]:[960,540]
 const avatar=source(action+'-avatar.mp4','color=c=teal:s='+w+'x'+h+':r=25:d=3',['-an','-c:v','libx264'])
 const {p,call,rows,events}=fixture({clone:true,wide:true,avatar})
 if(action==='lipCPU')Object.assign(p,{lipGrid:'96',lipFps:'25'})
 const {title,topics,intro,rights}=structuredClone(p)
 p.title=p.topics=p.intro=''
 delete p.rights.music;delete p.rights.cover
 const result=await call(action)
 assert.ifError(result.error)
 assert.equal(calls,1)
 assert.equal(result.previewOnly,true)
 assert.equal(result.seconds,2)
 assert.equal(result.snapshot,snapshot(p))
 assert.equal(events.at(-1),100)
 assert.ok(events.includes(83))
 assert.deepEqual(events,[...events].sort((a,b)=>a-b))
 const file=rows.get(result.token).file,dir=path.dirname(file)
 assert.equal(path.dirname(dir),path.join(home,'个人预览'))
 assert.deepEqual(fs.readdirSync(dir).sort(),['words.ass','仅个人预览.mp4'].sort())
 const ass=fs.readFileSync(path.join(dir,'words.ass'),'utf8')
 assert.match(ass,/AI 对口型 · 仅个人非商业预览 · 不可发布/)
 assert.match(ass,/修正的字幕。/)
 assert.doesNotMatch(ass,/未对口型/)
 const {streams,format}=JSON.parse(run('ffprobe',['-v','error','-show_streams','-show_format','-of','json',file]))
 assert.deepEqual([streams[0].width,streams[0].height],[w,h])
 assert.equal(streams[0].r_frame_rate,action==='lipCPU'?'25/1':'60/1')
 assert.equal(streams[1].codec_name,'aac')
 assert.match(format.tags.comment,/不可发布/)
 const frame=run('ffmpeg',['-v','error','-ss','1.5','-i',file,'-frames:v','1','-pix_fmt','gray','-f','rawvideo','pipe:1'])
 assert.ok(frame.subarray(0,w*Math.floor(h*.15)).some(px=>px>170),'顶部应有烧录水印')
 assert.ok(frame.subarray(w*Math.floor(h*.65)).some(px=>px>170),'底部应有烧录字幕')
 p.preview=result
 assert.match((await call('export')).error,/不可发布|不能导出/)
 assert.match((await call('open')).error,/不可发布|不能导出/)
 Object.assign(p,{title,topics,intro,rights})
 const ordinary=await call('preview')
 assert.ifError(ordinary.error)
 p.preview={...ordinary,token:result.token}
 assert.ok((await call('export')).error,'篡改普通预览 token 不能将个人预览导出')
 p.preview=ordinary
 assert.ok((await call('export')).folder,'独立制作的普通试片仍可导出')
})
if(process.env.TALK_LONG_MOVIE==='1')test('5 分钟平色视频完整编码和导出，记录事件循环响应',async t=>{
 const {call,p,events}=fixture({seconds:300})
 let last=Date.now(),maxGap=0
 const heartbeat=setInterval(()=>{const now=Date.now();maxGap=Math.max(maxGap,now-last);last=now},100)
 t.after(()=>clearInterval(heartbeat))
 p.preview=await call('preview')
 assert.ifError(p.preview.error)
 assert.equal(p.preview.seconds,300)
 const result=await call('export')
 assert.ifError(result.error)
 assert.ok(events.length>5)
 t.diagnostic(JSON.stringify({maxGapMs:maxGap,updates:events.length,folder:result.folder}))
})
