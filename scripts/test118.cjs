'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),{randomUUID,createHash}=require('node:crypto')
const {execFileSync}=require('node:child_process'),{DatabaseSync}=require('node:sqlite')
const {setup}=require('../app/movie.cjs'),shelf=require('../app/shelf.cjs'),runtime=require('../app/runtime.cjs')
const tools=path.dirname(runtime.ffmpeg)+path.sep
const run=(exe,args,buffer=false)=>execFileSync(tools+exe+'.exe',args,{windowsHide:true,timeout:30000,maxBuffer:32*1024*1024,...(buffer?{encoding:'buffer'}:{})})
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex')

function fixture({withVisual=true,candidateDraft=0,rawSeconds=2.6}={}){
 fs.mkdirSync(path.join(__dirname,'..','testdata'),{recursive:true})
 const home=fs.mkdtempSync(path.join(__dirname,'..','testdata','final118-'))
 const make=(name,args)=>{const file=path.join(home,name);run('ffmpeg',['-v','error','-n',...args,file]);return file}
 const voice=make('voice.wav',['-f','lavfi','-i','sine=frequency=1000:sample_rate=24000:duration=2.0','-c:a','pcm_s16le'])
 const avatar=make('avatar-red.mp4',['-f','lavfi','-i','color=c=red:s=180x320:r=25:d=3','-f','lavfi','-i','sine=frequency=880:sample_rate=24000:duration=3','-shortest','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac'])
 const music=make('music.wav',['-f','lavfi','-i','sine=frequency=1700:sample_rate=24000:duration=1','-af','volume=0.03','-c:a','pcm_s16le'])
 const cover=make('cover.png',['-f','lavfi','-i','color=c=blue:s=180x320:d=1','-frames:v','1'])
 const trial=make('trial-330.wav',['-f','lavfi','-i','sine=frequency=330:sample_rate=24000:duration=2.2','-c:a','pcm_s16le'])
 const db=new DatabaseSync(':memory:')
 db.exec('CREATE TABLE workspace(id INTEGER PRIMARY KEY,body TEXT);CREATE TABLE media(token TEXT PRIMARY KEY,kind TEXT,file TEXT,bytes INTEGER,stamp REAL);'+shelf.schema.replace(/^CREATE TABLE IF NOT EXISTS /,'CREATE TABLE '))
 const rows=new Map(),insert=(q,...args)=>db.prepare(q).run(...args),query=(q,...args)=>db.prepare(q).get(...args),all=(q,...args)=>db.prepare(q).all(...args)
 const unchanged=row=>{try{const st=fs.statSync(row.file);return row.bytes===st.size&&row.stamp===st.mtimeMs}catch{return false}}
 const remember=(token,kind,file)=>{const st=fs.statSync(file),row={token,kind,file,bytes:st.size,stamp:st.mtimeMs};rows.set(token,row);insert('INSERT INTO media VALUES(?,?,?,?,?)',token,kind,file,row.bytes,row.stamp);return row}
 const register=(kind,file)=>{const row=remember(randomUUID(),kind,file);return {token:row.token,name:path.basename(file),seconds:0}}
 const at='2026-12-31T00:00:00.000Z',text='先看清楚，再按步骤操作。核对成片画面和声音。'
 const p={id:randomUUID(),name:'成片装配测试',platform:'抖音',text,base:text,drafts:[text,''],chosen:0,style:'知识讲解',
  unit:'秒',target:3,voiceMode:'natural',volume:12,landscape:false,rights:{text:{key:text,at}},
  title:'成片装配测试',topics:'#测试',intro:'验证云端原视频口型画面对接当前配音。'}
 for(const [kind,file] of [['voice',voice],['avatar',avatar],['music',music],['cover',cover]]){
  const r=register(kind,file);p[kind]={token:r.token,name:path.basename(file),seconds:0};p.rights[kind]={key:r.token,at}
 }
 const voiceToken=p.voice.token
 const data={id:p.id,source:text,script:text,cloned:true,voiceToken,voiceAt:at,voiceMode:'natural',guidedLines:2,
  seconds:2.2,segments:[{text:'先看清楚，再按步骤操作。',startMs:0,endMs:1100},{text:'核对成片画面和声音。',startMs:1100,endMs:2200}]}
 fs.writeFileSync(trial+'.json',JSON.stringify(data),{flag:'wx'})
 const trialToken=register('trial',trial).token
 p.trials=[{...structuredClone(data),token:trialToken}]
 let personal=null
 if(withVisual){
  const dir=path.join(home,'个人预览','LipSync-test')
  fs.mkdirSync(dir,{recursive:true})
  const raw=path.join(dir,'Vidu原视频对口型返回.mp4')
  // Green picture + 880 Hz audio must never leak into the final assembly.
  run('ffmpeg',['-v','error','-n','-f','lavfi','-i','color=c=lime:s=180x320:r=25:d='+rawSeconds,
   '-f','lavfi','-i','sine=frequency=880:sample_rate=24000:duration='+rawSeconds,'-shortest','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',raw])
  const previewFile=path.join(dir,'仅个人预览.mp4')
  fs.copyFileSync(raw,previewFile)
  const preview=remember('preview-original', 'movie',previewFile)
  personal={raw,preview:previewFile}
  insert('INSERT INTO local_previews VALUES(?,?)',preview.token,JSON.stringify({project:p.id,title:p.name,
   voice:p.rights.voice,avatar:p.rights.avatar,seconds:2.2,at:1798730000000,
   engine:'Vidu · 原视频对口型',route:'original',scope:'full',trial:trialToken,draft:candidateDraft,mode:'natural'}))
 }
 insert('INSERT INTO workspace VALUES(1,?)',JSON.stringify({current:p.id,projects:[p]}))
 const library={valid:()=>true}
 const shelves=shelf.setup({home,query,all,insert,fileRow:k=>rows.get(k),unchanged,library})
 const handler=setup({home,register,fileRow:k=>rows.get(k),unchanged,getProject:id=>id===p.id?structuredClone(p):null,
  shell:{},test:false,visuals:shelves})
 const event={sender:{isDestroyed:()=>false,send:()=>{}}}
 const call=action=>handler(event,p.id,action)
 return {home,p,rows,db,shelves,personal,trial,rawMusic:music,call}
}

function rgbAt(file,seconds){
 const buf=run('ffmpeg',['-v','error','-ss',String(seconds),'-i',file,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],true)
 const i=Math.floor(buf.length/2/3)*3
 return [buf[i],buf[i+1],buf[i+2]]
}
function pcm(file){
 const buf=run('ffmpeg',['-v','error','-i',file,'-vn','-ac','1','-ar','16000','-f','f32le','pipe:1'],true)
 const out=new Float32Array(buf.length/4)
 for(let i=0;i<out.length;i++)out[i]=buf.readFloatLE(i*4)
 return out
}
function correlation(a,b){
 const n=Math.min(a.length,b.length);let x=0,y=0,xx=0,yy=0
 for(let i=0;i<n;i++){x+=a[i];y+=b[i]}
 x/=n;y/=n
 for(let i=0;i<n;i++){const u=a[i]-x,v=b[i]-y;xx+=u*u;yy+=v*v;x+=0;y+=0}
 let dot=0
 for(let i=0;i<n;i++)dot+=(a[i]-x)*(b[i]-y)
 return dot/Math.sqrt(xx*yy)
}

test('最终成片取 Vidu 原始画面、当前授权配音、字幕、配乐和封面，并可导出新发布包',async()=>{
 const {p,rows,call,personal,trial,rawMusic}=fixture()
 const old=hash(personal.preview)
 const result=await call('preview')
 assert.ifError(result.error)
 assert.equal(result.visual.source,'original')
 assert.equal(result.visual.route,'original')
 assert.equal(result.visual.scope,'full')
 assert.ok(result.visualToken&&result.visual.previewToken==='preview-original')
 const file=rows.get(result.token).file,dir=path.dirname(file)
 assert.match(fs.readFileSync(path.join(dir,'words.ass'),'utf8'),/云端原视频对口型 · 当前授权配音/)
 assert.doesNotMatch(fs.readFileSync(path.join(dir,'words.ass'),'utf8'),/未对口型/)
 const rgb=rgbAt(file,1)
 assert.ok(rgb[1]>rgb[0]*2&&rgb[1]>rgb[2]*2,`成片应使用绿色 Vidu 画面，实际 RGB=${rgb}`)
 const voice=pcm(trial),final=pcm(file),raw=pcm(personal.raw)
 assert.ok(correlation(final,voice)>.78,'成片音轨应来自当前 330Hz 授权配音')
 assert.ok(correlation(final,raw)<.25,'成片不能使用 Vidu 返回文件的 880Hz 音轨')
 assert.equal(hash(personal.preview),old,'原始个人试片必须保持不变')
 p.preview=result
 const exported=await call('export')
 assert.ifError(exported.error)
 assert.deepEqual(fs.readdirSync(exported.folder).sort(),['封面.jpg','试片.mp4','逐句字幕.srt','标题.txt','话题.txt','简介.txt','发布信息.txt'].sort())
 assert.equal(hash(path.join(exported.folder,'试片.mp4')),hash(file))
 assert.equal(hash(personal.preview),old)
 p.preview.folder=exported.folder
 const second=await call('export')
 assert.ifError(second.error)
 assert.notEqual(second.folder,exported.folder)
 assert.equal(fs.existsSync(rawMusic),true)
 fs.rmSync(personal.raw,{force:true})
 assert.match((await call('export')).error,/重新制作|变化|不完整/)
})

test('没有匹配整稿时不拿原录像假装口型，配音、草稿或文件不匹配都不会静默回退',async()=>{
 const noVisual=fixture({withVisual:false})
 noVisual.p.lipRoute='original'
 assert.match((await noVisual.call('preview')).error,/不会拿原录像假装/)
 const wrongDraft=fixture({candidateDraft:1})
 wrongDraft.p.lipRoute='original'
 assert.match((await wrongDraft.call('preview')).error,/不会拿原录像假装/)
 const missingRaw=fixture()
 fs.rmSync(missingRaw.personal.raw)
 missingRaw.p.lipRoute='original'
 assert.match((await missingRaw.call('preview')).error,/不会拿原录像假装/)
})

test('音乐和封面授权缺失会拦截，撤回授权后旧预览不能继续导出',async()=>{
 const {p,call}=fixture()
 delete p.rights.music
 assert.match((await call('preview')).error,/音乐授权/)
 p.rights.music={key:p.music.token,at:'2026-12-31T00:00:00.000Z'}
 const result=await call('preview')
 assert.ifError(result.error)
 p.preview=result
 p.volume=0
 assert.match((await call('export')).error,/重新制作/)
 p.volume=12
 const exported=await call('export')
 assert.ifError(exported.error)
 p.preview.folder=exported.folder
 delete p.rights.avatar
 assert.match((await call('open')).error,/肖像/)
})
