'use strict'
// Repair only finalized Vidu previews rejected by the old pixel format check.
// The default is a read-only audit. No workspace, media files or grants are edited.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite'),{randomUUID}=require('node:crypto')
const {execFileSync}=require('node:child_process')
const {inspect,snapshot,captions}=require('../app/movie.cjs'),runtime=require('../app/runtime.cjs')
const home=runtime.home(),root=path.join(home,'个人预览')
const run=(tool,args)=>execFileSync(runtime[tool],['-v','error',...args],{windowsHide:true,timeout:120000,maxBuffer:20*1024*1024})
const regular=f=>{const st=fs.lstatSync(f);assert(st.isFile()&&f===fs.realpathSync.native(f));return st}
const json=f=>{assert(regular(f).size<1024*1024);return JSON.parse(fs.readFileSync(f,'utf8'))}
const pcm=(f,s)=>run('ffmpeg',['-nostdin','-protocol_whitelist','file,pipe','-i',f,'-vn','-map_metadata','-1','-t',String(s),'-ar','24000','-ac','1','-c:a','pcm_s16le','-f','s16le','-'])
async function recover(apply){
 const db=new DatabaseSync(path.join(home,'studio.sqlite'),{readOnly:!apply})
 try{
 const query=(sql,...args)=>db.prepare(sql).get(...args)
 const fileRow=k=>query('SELECT * FROM media WHERE token=?',k)
 const unchanged=r=>{try{const s=regular(r.file);return s.size===r.bytes&&s.mtimeMs===r.stamp}catch{return false}}
 function insert(sql,...args){
  if(sql.startsWith('CREATE TABLE IF NOT EXISTS personal_library'))return
  assert(apply&&sql.startsWith('INSERT INTO local_previews '))
  db.prepare(sql).run(...args)
 }
 const env={home,query,fileRow,unchanged,insert}
 const library=require('../app/library.cjs').setup(env)
 const shelf=require('../app/shelf.cjs').setup({...env,library})
 const ws=()=>query('SELECT body FROM workspace WHERE id=1').body
 const ledger=()=>query('SELECT body FROM personal_library WHERE id=1').body
 const before=ws(),grants=ledger(),pending=[]
 for(const name of fs.readdirSync(root)){
  if(!/^Vidu-[a-zA-Z0-9_-]{6}$/.test(name))continue
  const local=n=>path.join(root,name,n),file=local('仅个人预览.mp4')
  if(!fs.existsSync(file)||query('SELECT token FROM media WHERE file=?',file))continue
  const st=regular(file)
  const events=db.prepare("SELECT at,body FROM history WHERE event LIKE '失败 · 试片尺寸或音画时长异常%' AND at BETWEEN ? AND ?").all(st.mtimeMs-1000,st.mtimeMs+10000)
  if(events.length!==1){console.log('unmatched failure event');continue}
  const p=JSON.parse(events[0].body),live=JSON.parse(before).projects.find(x=>x.id===p.id)
  for(const k of ['voice','avatar']){
   assert(await library.verify(live,k)&&await library.verify(p,k),'authorization')
   assert(live[k].token===p[k].token&&live.rights[k].at===p.rights[k].at,'grant changed')
  }
  const t=p.trials[p.chosen],row=fileRow(t.token)
  assert(t.cloned&&row.kind==='trial'&&unchanged(row),'trial')
  const m=json(row.file+'.json'),receipt=json(local('提交记录.json')),s=receipt.seconds
  assert(m.id===p.id&&m.voiceToken===p.voice.token&&m.voiceAt===p.rights.voice.at&&m.script===t.script&&m.voiceMode===t.voiceMode,'voice')
  assert(receipt.model==='vidu-s3'&&[5,t.seconds].includes(s)&&s<=t.seconds&&/^[\w-]{1,100}$/.test(json(local('任务.json')).id||''),'receipt')
  regular(local('本地配音.wav'));regular(local('Vidu带标识原片.mp4'))
  assert(pcm(row.file,s).equals(pcm(local('本地配音.wav'),s)),'audio mismatch')
  const probe=JSON.parse(run('ffprobe',['-protocol_whitelist','file,pipe','-show_entries','stream=codec_type,width,height,pix_fmt:format_tags=comment','-of','json',file]))
  const {width:w,height:h,pix_fmt}=probe.streams.find(x=>x.codec_type==='video')
  assert(pix_fmt==='yuvj420p'&&probe.format.tags.comment.includes('仅个人非商业预览'),'format')
  await inspect(file,w,h,s,true)
  const lines=t.segments.filter(x=>x.startMs<s*1000).map(x=>({...x,endMs:Math.min(s*1000,x.endMs)}))
  assert(captions(lines,w>h,'',true,[w,h]).ass===fs.readFileSync(local('words.ass'),'utf8'),'subtitles')
  run('ffmpeg',['-nostdin','-xerror','-protocol_whitelist','file,pipe','-i',file,'-f','null','-'])
  const v={token:randomUUID(),previewOnly:true,seconds:s,snapshot:snapshot(p),engine:'Vidu S3',scope:s<t.seconds?'short':'full'}
  pending.push({file,p,st,v})
  console.log('verified',s,p.lipRoute||'hybrid',v.scope,p.chosen,t.voiceMode,pix_fmt)
 }
 if(apply&&pending.length){
  db.exec('BEGIN IMMEDIATE')
  try{
   assert(ws()===before&&grants===ledger(),'state changed')
   for(const {file,p,st,v} of pending){
    assert(!query('SELECT token FROM media WHERE file=?',file))
    db.prepare("INSERT INTO media VALUES(?,'movie',?,?,?)").run(v.token,file,st.size,st.mtimeMs)
    shelf.remember(p,v,Math.round(st.mtimeMs))
    assert(shelf.allowed(fileRow(v.token)))
   }
   assert(ws()===before&&ledger()===grants)
   db.exec('COMMIT')
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 console.log(apply?'added':'eligible',pending.length)
 console.table(shelf.list(db).map(v=>[v.source,v.route,v.seconds,v.current,v.sameAudio,v.mode]))
 }finally{db.close()}
}
if(process.argv.includes('--help'))console.log('node scripts/recover113.cjs [--apply]  Audit or append verified missing previews, offline.')
else recover(process.argv[2]==='--apply').catch(e=>{console.error(e.code||'failed',e.display||e.message.slice(0,60),e.stack.split('\n').find(s=>s.includes('at recover')));process.exitCode=1})
