'use strict'
const {app,BrowserWindow,dialog}=require('electron')
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite')
const root=path.resolve(__dirname,'..'),id=process.env.TALK_TEST_ID
assert(/^hey114-[a-f0-9]{32}$/.test(id))
const version=process.env.FINAL116?'V1.16':process.env.FINAL115?'V1.15':'V1.14'
const home=path.join(root,'testdata',id),report=path.join(root,'evidence',version,id)
const appRoot=process.env.FINAL116||process.env.FINAL115||process.env.FINAL114?path.join(root,'release',version+'-final/resources/app'):path.join(root,'app')
const {snapshot}=require(path.join(appRoot,'movie.cjs'))
const log=s=>fs.appendFileSync(report+'.txt',s+'\n')
const pause=ms=>new Promise(r=>setTimeout(r,ms))
const saveFile=(fn,args)=>require('child_process').execFileSync('ffmpeg.exe',['-v','error','-n','-f','lavfi','-i',...args,fn],{windowsHide:true})
fs.mkdirSync(home)
const db=new DatabaseSync(path.join(home,'studio.sqlite'))
db.exec('CREATE TABLE workspace(id INTEGER PRIMARY KEY,body TEXT);CREATE TABLE history(at INTEGER,project TEXT,event TEXT,body TEXT);CREATE TABLE media(token TEXT PRIMARY KEY,kind TEXT,file TEXT,bytes INTEGER,stamp REAL);'+require(path.join(appRoot,'shelf.cjs')).schema)
function add(k,file,token){
 const st=fs.statSync(file)
 db.prepare('INSERT INTO media VALUES(?,?,?,?,?)').run(token,k,file,st.size,st.mtimeMs)
 return {token,name:path.basename(file),seconds:12}
}
const at=new Date().toISOString(),p={id:'test',name:'试片来源验证',rights:{text:{key:'稿件',at}},logs:[],page:5,platform:'抖音',lipPreset112:true,lipRoute:'cloud',chosen:1,drafts:['旧稿','新稿'],text:'稿件',base:'稿件'}
const wav=path.join(home,'tone.wav'),mp4=path.join(home,'sample.mp4')
saveFile(wav,['sine=frequency=260:duration=12'])
saveFile(mp4,['testsrc2=s=240x426:r=24:d=12','-i',wav,'-c:v','libx264','-pix_fmt','yuvj420p','-c:a','aac'])
for(const k of ['voice','avatar']){
 p[k]=add(k,k==='voice'?wav:mp4,k)
 p.rights[k]={key:k,at}
}
p.trials=p.drafts.map((script,i)=>({...add('trial',wav,'audio'+i),cloned:true,voiceToken:'voice',voiceAt:at,voiceMode:i?'natural':'steady',script,source:'稿件',segments:[{startMs:0,endMs:12000,text:script}]}))
fs.writeFileSync(wav+'.json',JSON.stringify({...p.trials[1],id:p.id}))
const shelf=require(path.join(appRoot,'shelf.cjs')).setup({home,fileRow:t=>db.prepare('SELECT * FROM media WHERE token=?').get(t),unchanged:()=>true,insert:(sql,...args)=>db.prepare(sql).run(...args)})
function addClip(token,source,route,chosen,seconds,age){
 const dir=path.join(home,'个人预览',(source==='original'?'LipSync-':source==='local'?'预览-':'Vidu-')+token)
 fs.mkdirSync(dir,{recursive:true})
 const file=path.join(dir,'仅个人预览.mp4')
 fs.copyFileSync(mp4,file)
 add('movie',file,token)
 const old={...p,chosen,lipRoute:route}
 const v={token,engine:source==='original'?'Vidu · 原视频对口型':source==='cloud'?'Vidu S3':'本机 · 256×256 · 60 帧/秒 · DirectML · 画面 1080×1920',seconds,previewOnly:true,snapshot:snapshot(old),scope:seconds===5?'short':'full'}
 if(source==='local'){
  p.lipPreview=v
  db.prepare('INSERT INTO history VALUES(?,?,?,?)').run(Date.now(),p.id,'完成个人对口型预览',JSON.stringify({...old,lipPreview:v}))
  db.prepare('INSERT INTO local_previews VALUES(?,?)').run(token,JSON.stringify({project:p.id,avatar:p.rights.avatar,voice:p.rights.voice,title:p.name,seconds,at:Date.now()-age}))
 }else shelf.remember(old,v,Date.now()-age)
}
addClip('oldvid','cloud','hybrid',0,5,90000)
addClip('local1','local','local',1,6,60000)
addClip('newvid','cloud','cloud',1,6,1000)
const fifth=version==='V1.16'||appRoot===path.join(root,'app')
if(fifth)addClip('rawsync','original','original',1,12,500)
db.prepare('INSERT INTO workspace VALUES(1,?)').run(JSON.stringify({projects:[p],current:p.id,sound:false}))
db.close()
BrowserWindow.prototype.show=function(){}
let allow=false,returned
dialog.showMessageBox=async(_,o)=>{assert.match(o.title,/HeyGem/);return {response:allow?1:0}}
dialog.showOpenDialog=async()=>({filePaths:[returned],canceled:!returned})
const adapter=require(path.join(appRoot,'hey114.cjs'))
const hash=f=>require('crypto').createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const diff=()=>['local1','oldvid','newvid'].map((name,i)=>hash(path.join(home,'个人预览',(i?'Vidu-':'预览-')+name,'仅个人预览.mp4')))
const originals=diff()
async function mock(dir){
 const job=JSON.parse(fs.readFileSync(path.join(dir,'job.json')))
 const folder=path.join(home,'mock')
 fs.mkdirSync(folder)
 let calls=0
 const server=require('http').createServer(async(req,res)=>{
  const send=o=>res.end(JSON.stringify(o))
  if(req.url==='/easy/submit'){
   let body='';for await(const b of req)body+=b
   const x=JSON.parse(body);calls++
   assert.deepEqual(x,{audio_url:job.code+'.wav',video_url:job.code+'.mp4',code:job.code,chaofen:0,watermark_switch:0,pn:1})
   assert.equal(hash(path.join(folder,x.video_url)),job.video)
   assert.equal(hash(path.join(folder,x.audio_url)),job.audio)
   const out=job.code+'-r.mp4'
   require('child_process').execFileSync('ffmpeg.exe',['-v','error','-n','-i',path.join(folder,x.video_url),'-i',path.join(folder,x.audio_url),'-c:v','copy','-c:a','aac',path.join(folder,out)],{windowsHide:true})
   return send({code:10000})
  }
  if(req.url==='/easy/query?code='+job.code)return send({code:10000,data:{status:2,result:job.code+'-r.mp4'}})
  send({code:10003})
 })
 await new Promise(done=>server.listen(0,'127.0.0.1',done))
 try{
  const port=server.address().port
  assert((await adapter.probe(port,folder)).ready)
  const cp=require('child_process'),spawn=cp.spawn
  cp.spawn=(bin,argv,opts)=>{
   const child=spawn(bin,argv,{...opts,stdio:['ignore','pipe','pipe']})
   child.stderr.on('data',d=>log(d.toString().slice(0,550)))
   return child
  }
  await adapter.invoke(dir,{},()=>{},{port,folder})
  cp.spawn=spawn
  await assert.rejects(adapter.invoke(dir,{},()=>{},{port,folder}))
  assert.equal(calls,1)
  log('OK mock Duix contract, script, output, duplicate prevention')
  return path.join(dir,'HeyGem-'+job.code+'.mp4')
 }finally{server.close()}
}
dialog.showErrorBox=()=>{log('startup error');app.exit(1)}
setTimeout(()=>{log('TIMEOUT');app.exit(1)},65000)
let phase=0
app.on('browser-window-created',(_,win)=>{
 const wc=win.webContents
 wc.setBackgroundThrottling(false)
 wc.on('console-message',(_,d)=>{if(d.level==='error')log('renderer error '+d.lineNumber+' '+d.message.slice(0,80))})
 wc.on('did-finish-load',async()=>{
 const run=js=>wc.executeJavaScript(js,true)
 const hit=a=>run('act("'+a+'")')
 const check=async(name,js)=>{
  for(let i=0;i<55;i++){if(await run(js)){log('OK '+name);return}await pause(80)}
  throw Error(name)
 }
 const snap=async n=>{await pause(400);await wc.capturePage();await pause(600);fs.writeFileSync(report+n+'.png',(await wc.capturePage()).toPNG())}
 try{
 assert(!win.isVisible())
 if(!phase++){
  await check('cloud ignores stale local result',"$('#lipFilm')?.src.includes('newvid')&&$('#lipFilm').duration>0&&!$('#lipGrid')")
  await check('saved cloud duplicate warning',"main.innerText.includes('重新付费生成 · 整稿')")
  await run("$('.lip').scrollIntoView()")
  await snap('cloud')
  await hit('route-local')
  await check('local only',"$('#lipFilm')?.src.includes('local1')&&!$('#cloudFilm')&&!main.innerText.includes('Vidu')")
  await hit('route-hybrid')
  await check('comparison',"$('#lipFilm')?.src.includes('local1')&&$('#cloudFilm')?.src.includes('newvid')&&$('#cloudFilm').duration>0")
  await snap('hybrid')
  await run("let s=document.querySelectorAll('#lipResults select')[1];s.value='1';s.dispatchEvent(new Event('change'))")
  await check('history correct voice and draft',"$('#cloudFilm')?.src.includes('oldvid')&&$('#lipResults').innerText.includes('语气参考二')&&$('#lipResults').innerText.includes('A 稿')")
  if(fifth){
   await hit('route-original')
   await check('fifth tab and independent source',"$('#originalFilm')?.src.includes('rawsync')&&$('#originalFilm').duration>0&&!$('#cloudFilm')&&!$('#lipFilm')&&$('.routeChoices').children.length===5")
   await check('original pricing and paid warning',"main.innerText.includes('40 积分')&&main.innerText.includes('60 积分')&&main.innerText.includes('重新付费生成')")
   await check('no accidental S3 call',"api.movie(p.id,'cloudFull').then(r=>!!r.error)")
   await run("$('.lip').scrollIntoView()")
   await snap('original')
   await run("$('#heyCompare').value='reference';$('#heyCompare').dispatchEvent(new Event('change'));$('#originalFilm').currentTime=1.2")
   await pause(900)
   log('Seek diagnostic '+JSON.stringify(await run("['#originalFilm','#referenceFilm'].map(k=>{let v=$(k);return [v.currentTime,v.duration,v.readyState,v.seekable.length,v.seekable.length&&v.seekable.end(0),v.error?.message]})")))
   await check('reference seek sync',"$('#referenceFilm')?.muted&&Math.abs($('#referenceFilm').currentTime-1.2)<.08")
   await run("$('#originalFilm').muted=true;$('#originalFilm').play()")
   await check('reference playing sync',"!$('#referenceFilm').paused&&$('#referenceFilm').currentTime>1.45&&Math.abs($('#referenceFilm').currentTime-$('#originalFilm').currentTime)<.2")
   await run("$('#originalFilm').pause()")
   await check('reference pause sync',"$('#referenceFilm').paused")
   await snap('reference')
   await hit('shelf')
   await hit('filter-original')
   await check('separate original shelf',"dlg.querySelectorAll('.entry').length===1&&$('#shelfFilm')?.src.includes('rawsync')")
   await hit('close')
   await hit('route-hybrid')
  }
  await hit('route-hey')
  await check('fourth tab isolated',"$('button[data-a=movie-heyFull]').disabled&&$('.routeChoices').children.length==="+(fifth?5:4)+"&&!$('#lipFilm')&&!$('#cloudFilm')&&!$('#heyFilm')&&$('#heyStatus').innerText.includes('NVIDIA')")
  await snap('fourth')
  const movie=a=>run("act('movie-"+a+"',document.querySelector('[data-a=movie-"+a+"]'))")
  await check('wrong route blocked',"api.movie(p.id,'cloud5').then(r=>!!r.error)")
  await check('service absent, no fallback',"api.movie(p.id,'heyFull').then(r=>!!r.error)")
  await movie('heyPack10')
  assert(!fs.existsSync(adapter.taskRoot(home)))
  log('OK refusal keeps disk empty')
  allow=true
  await movie('heyPack10')
  await check('10s package',"$('#heyReceipt').innerText.includes('已创建')")
  const dir=path.join(adapter.taskRoot(home),fs.readdirSync(adapter.taskRoot(home))[0])
  const streams=JSON.parse(require('child_process').execFileSync('ffprobe.exe',['-v','error','-show_streams','-of','json',path.join(dir,'video.mp4')])).streams
  assert.equal(streams.length,1);assert.equal(streams[0].codec_type,'video');assert.equal(+streams[0].duration,10)
  log('OK silent video, 10 seconds')
  await movie('heyPackFull')
  assert.equal(fs.readdirSync(adapter.taskRoot(home)).length,2)
  log('OK separate full package')
  returned=await mock(dir)
  const copy=path.join(home,path.basename(returned))
  fs.copyFileSync(returned,copy)
  const good=returned
  returned=copy
  await movie('heyImport')
  await check('no receipt rejected',"$('#lipError').innerText.includes('回执')")
  fs.copyFileSync(good.slice(0,-4)+'.json',copy.slice(0,-4)+'.json')
  fs.appendFileSync(copy,'changed')
  await movie('heyImport')
  await check('tampering rejected',"$('#lipError').innerText.includes('校验')")
  returned=good
  await movie('heyImport')
  await check('import and playback',"$('#heyFilm')?.duration>0&&p.lipPreview.token==='local1'&&p.lipRoute==='hybrid'&&main.innerText.includes('评测包导入')")
  await check('same audio only, excludes old voice',"$('#heyCompare')?.options.length===3")
  await run("$('#heyCompare').value='0';$('#heyCompare').dispatchEvent(new Event('change'));$('#lipResults').scrollIntoView()")
  await check('comparison plays independently',"$('#againstFilm')?.duration>0&&$('#heyFilm')?.duration>0")
  await snap('compare')
  await movie('heyImport')
  await check('no overwrite',"api.shelf().then(a=>a.length==="+(fifth?6:5)+"&&a.filter(x=>x.source==='hey').length===2)")
  assert.deepEqual(diff(),originals)
  await hit('shelf')
  await hit('filter-hey')
  await check('HeyGem shelf only',"dlg.querySelectorAll('.entry').length===2&&$('#shelfFilm')?.duration>0")
  await snap('shelf')
  await hit('close')
  wc.reload()
  return
 }
 await check('HeyGem reload',"$('#heyFilm')?.duration>0")
 await hit('route-hybrid')
 await check('reload',"$('#cloudFilm')?.src.includes('newvid')&&$('#lipFilm')?.src.includes('local1')")
 await run("p.chosen=0;save();render()")
 await check('empty local slot, no substitution',"$('#cloudFilm')?.src.includes('oldvid')&&!$('#lipFilm')")
 await run("p.drafts[0]='修改';save();render()")
 await check('invalid draft hidden',"!$('#cloudFilm')&&!$('#lipFilm')")
 await run("delete p.rights.avatar;save();render()")
 await check('revoked authorization hidden',"api.shelf().then(a=>a.length===0)")
 log('PASS');app.exit(0)
 }catch(e){log(e.stack);await snap('error');app.exit(1)}
 })
})
require(path.join(appRoot,'main.cjs'))
