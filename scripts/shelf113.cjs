'use strict'
const {app,BrowserWindow,dialog}=require('electron')
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite')
const root=path.resolve(__dirname,'..'),id=process.env.TALK_TEST_ID
assert(/^shelf113-[a-f0-9]{32}$/.test(id))
const home=path.join(root,'testdata',id),report=path.join(root,'evidence/V1.13',id)
const appRoot=path.join(root,'release',process.env.FINAL113?'V1.13-final':'V1.13','resources/app')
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
 return {token,name:path.basename(file),seconds:6}
}
const at=new Date().toISOString(),p={id:'test',name:'试片来源验证',rights:{text:{key:'稿件',at}},logs:[],page:5,platform:'抖音',lipPreset112:true,lipRoute:'cloud',chosen:1,drafts:['旧稿','新稿'],text:'稿件',base:'稿件'}
const wav=path.join(home,'tone.wav'),mp4=path.join(home,'sample.mp4')
saveFile(wav,['sine=frequency=260:duration=6'])
saveFile(mp4,['testsrc2=s=240x426:r=24:d=6','-i',wav,'-c:v','libx264','-pix_fmt','yuvj420p','-c:a','aac'])
for(const k of ['voice','avatar']){
 p[k]=add(k,k==='voice'?wav:mp4,k)
 p.rights[k]={key:k,at}
}
p.trials=p.drafts.map((script,i)=>({...add('trial',wav,'audio'+i),cloned:true,voiceToken:'voice',voiceAt:at,voiceMode:i?'natural':'steady',script,source:'稿件',segments:[{startMs:0,endMs:6000,text:script}]}))
const shelf=require(path.join(appRoot,'shelf.cjs')).setup({home,fileRow:t=>db.prepare('SELECT * FROM media WHERE token=?').get(t),unchanged:()=>true,insert:(sql,...args)=>db.prepare(sql).run(...args)})
function addClip(token,source,route,chosen,seconds,age){
 const dir=path.join(home,'个人预览',(source==='local'?'预览-':'Vidu-')+token)
 fs.mkdirSync(dir,{recursive:true})
 const file=path.join(dir,'仅个人预览.mp4')
 fs.copyFileSync(mp4,file)
 add('movie',file,token)
 const old={...p,chosen,lipRoute:route}
 const v={token,engine:source==='cloud'?'Vidu S3':'本机 · 256×256 · 60 帧/秒 · DirectML · 画面 1080×1920',seconds,previewOnly:true,snapshot:snapshot(old),scope:seconds===5?'short':'full'}
 if(source==='local'){
  p.lipPreview=v
  db.prepare('INSERT INTO history VALUES(?,?,?,?)').run(Date.now(),p.id,'完成个人对口型预览',JSON.stringify({...old,lipPreview:v}))
  db.prepare('INSERT INTO local_previews VALUES(?,?)').run(token,JSON.stringify({project:p.id,avatar:p.rights.avatar,voice:p.rights.voice,title:p.name,seconds,at:Date.now()-age}))
 }else shelf.remember(old,v,Date.now()-age)
}
addClip('oldvid','cloud','hybrid',0,5,90000)
addClip('local1','local','local',1,6,60000)
addClip('newvid','cloud','cloud',1,6,1000)
db.prepare('INSERT INTO workspace VALUES(1,?)').run(JSON.stringify({projects:[p],current:p.id,sound:false}))
db.close()
BrowserWindow.prototype.show=function(){}
dialog.showMessageBox=async()=>{throw Error('unexpected cloud call')}
dialog.showErrorBox=()=>{log('startup error');app.exit(1)}
setTimeout(()=>{log('TIMEOUT');app.exit(1)},35000)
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
  await hit('shelf')
  await check('all previews',"dlg.querySelectorAll('.entry').length===3&&$('#shelfFilm')?.duration>0")
  await hit('filter-cloud')
  await check('cloud filter',"dlg.querySelectorAll('.entry').length===2&&$('#shelfFilm')?.duration>0")
  await snap('shelf')
  await hit('filter-hybrid')
  await check('hybrid filter',"dlg.querySelectorAll('.entry').length===1&&$('#shelfFilm').src.includes('oldvid')")
  await hit('watch-oldvid')
  await check('playback',"$('#shelfFilm').currentTime>0")
  await hit('close')
  wc.reload()
  return
 }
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
