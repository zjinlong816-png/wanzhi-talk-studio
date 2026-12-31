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
 const handler=setup({home,register,fileRow:key=>rows.get(key),unchanged,getProject:id=>id===p.id?structuredClone(p):null,test:false,authorizeCloud:async()=>true})
 const event={sender:{send:(name,value)=>{assert.equal(name,'movie-progress');events.push(value)}}}
 const call=action=>handler(event,p.id,action)
 return {call,p,rows,events,event,handler,trial}
}

const api=require('../app/vidu.cjs')
for(const action of ['cloud5','cloudFull'])test(action+' 模拟云端，实际混流与字幕和导出阻断',async t=>{
 const seconds=action==='cloud5'?5:7
 const {call,p,rows,events}=fixture({clone:true,seconds:7})
 const mock=source(action+'.mp4','color=c=teal:s=1280x720:r=24:d='+seconds,['-an','-c:v','libx264','-pix_fmt',action==='cloudFull'?'yuvj420p':'yuv420p'])
 t.mock.method(api,'prepare',async(video,wav,length)=>({seconds:length,frame:2}))
 t.mock.method(api,'generate',async({clip,authorize})=>{
  assert.equal(clip.seconds,seconds)
  assert.equal(await authorize('upload'),true)
  assert.equal(await authorize('cost'),true)
  return mock
 })
 const result=await call(action)
 assert.ifError(result.error)
 assert.deepEqual(events.slice(-3),[94,98,100])
 assert.equal(result.previewOnly,true)
 assert.equal(result.seconds,seconds)
 assert.equal(result.engine,'Vidu S3')
 assert.equal(result.source,'cloud')
 assert.equal(result.route,'hybrid')
 assert.equal(result.scope,action==='cloud5'?'short':'full')
 const file=rows.get(result.token).file
 assert.ok(fs.existsSync(file))
 const {inspect}=require('../app/movie.cjs')
 await assert.rejects(inspect(file,1280,720,seconds+1,true))
 await assert.rejects(inspect(file,1280,722,seconds,true))
 if(action==='cloudFull'){
  assert.match(run('ffprobe',['-v','error','-show_entries','stream=pix_fmt',file]).toString(),/yuvj420p/)
  await assert.rejects(inspect(file,1280,720,seconds,false))
 }
 p.preview=result
 assert.match((await call('export')).error,/个人非商业/)
})
for(const action of ['original10','originalFull'])test(action+' 真实剪辑、隔离、混流、历史及导出限制',async t=>{
 const avatar=source(action+'-input.mp4','testsrc2=size=360x640:rate=25:duration=13',['-f','lavfi','-i','sine=frequency=550:duration=13','-c:v','libx264','-c:a','aac'])
 const {call,p,rows}=fixture({clone:true,seconds:12,avatar})
 const seconds=action==='original10'?10:12
 p.lipRoute='cloud'
 assert.ok((await call(action)).error)
 p.lipRoute='original'
 for(const k of ['lip','cloud5','cloudFull','heyFull'])assert.ok((await call(k)).error)
 const before=p.lipPreview
 t.mock.method(api,'generate',async({dir,clip,authorize})=>{
  assert.equal(clip.kind,'original');assert.equal(clip.seconds,seconds)
  assert.equal(await authorize('upload'),true);assert.equal(await authorize('cost'),true)
  const input=path.join(dir,'无声原片.mp4')
  const streams=JSON.parse(run('ffprobe',['-v','error','-show_streams','-of','json',input])).streams
  assert.equal(streams.length,1); assert.equal(streams[0].codec_name,'h264');assert.equal(+streams[0].duration,seconds)
  assert(clip.video.equals(fs.readFileSync(input)))
  return input
 })
 const r=await call(action)
 assert.ifError(r.error);assert.equal(r.source,'original');assert.equal(r.route,'original')
 assert.equal(r.seconds,seconds);assert.equal(r.scope,seconds===10?'short':'full')
 assert.equal(p.lipPreview,before);assert.match(rows.get(r.token).file,/LipSync-/)
 p.preview=r
 assert.match((await call('export')).error,/个人非商业/)
})
test('原视频不够长时停止，不循环，不提交',async t=>{
 const {call,p}=fixture({clone:true,seconds:13,avatar:source('tiny.mp4','color=s=360x640:r=25:d=2')})
 p.lipRoute='original'
 const mock=t.mock.method(api,'generate',()=>{throw Error()})
 assert.match((await call('originalFull')).error,/录像比配音短/)
 assert.equal(mock.mock.calls.length,0)
})
