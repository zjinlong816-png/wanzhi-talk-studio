const {app,BrowserWindow,dialog,ipcMain,clipboard,session,protocol,net}=require('electron')
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url')
const {DatabaseSync}=require('node:sqlite'),{randomUUID}=require('node:crypto')
const {execFile}=require('node:child_process'),run=require('node:util').promisify(execFile)
const runtime=require('./runtime.cjs')
const home=runtime.home()
fs.mkdirSync(path.join(home,'recordings'),{recursive:true})
app.setPath('userData',path.join(home,'profile'))
app.setPath('sessionData',path.join(home,'profile'))
app.setPath('crashDumps',path.join(home,'crashes'))
app.setAppUserModelId('cn.wanzhi.talkstudio')
protocol.registerSchemesAsPrivileged([{scheme:'material',privileges:{standard:true,secure:true,stream:true,supportFetchAPI:true}}])
if(!app.requestSingleInstanceLock()){app.quit()}else{
let win,db,busy=false
app.on('second-instance',()=>{if(win){win.restore();win.show();win.focus()}})
const query=(q,...args)=>db.prepare(q).get(...args)
const all=(q,...args)=>db.prepare(q).all(...args)
const insert=(q,...args)=>db.prepare(q).run(...args)
const fileRow=k=>query('SELECT * FROM media WHERE token=?',k)
function unchanged(row){
 try{const st=fs.statSync(row.file); return st.size===row.bytes && st.mtimeMs===row.stamp}catch{return false}
}
const accept={source:['mp4','mkv','mov','webm','avi','m4v','wav','mp3','m4a'],voice:['mp3','wav','m4a','aac','ogg','webm'],avatar:['mp4','mov','webm','m4v'],music:['mp3','wav','m4a','aac','ogg'],cover:['png','jpg','jpeg','webp']}
async function register(kind,file){
 const st=await fs.promises.stat(file),token=randomUUID()
 if(kind==='visual'){
  const old=query("SELECT * FROM media WHERE kind='visual' AND file=? ORDER BY rowid DESC LIMIT 1",file)
  if(old&&unchanged(old))return {token:old.token,name:path.basename(file),seconds:0}
 }
 let seconds=0,hasAudio=false
 if(kind!=='cover'){
  let data
  try{
   const r=await run(runtime.ffprobe,['-v','error','-protocol_whitelist','file,pipe','-show_entries','stream=codec_type:format=duration:format_tags=comment','-of','json',file],{windowsHide:true,timeout:15000,env:runtime.childEnv()})
   data=JSON.parse(r.stdout)
  }catch{return {error:'文件无法读取，请换一份可以正常播放的素材。'}}
  if(kind==='avatar'&&String(data.format?.tags?.comment||'').includes('仅个人非商业预览'))return {error:'个人对口型预览不能当作原始人物录像使用。请选本人或已授权的原片。'}
  hasAudio=data.streams.some(x=>x.codec_type==='audio')
  if(kind==='avatar'&&!data.streams.some(x=>x.codec_type==='video'))return {error:'没有找到人物画面，请选择视频。'}
  if(kind!=='avatar'&&!hasAudio&&!(kind==='source'&&data.streams.some(x=>x.codec_type==='video')))return {error:'这份素材没有音轨，请换有声音的视频或手动粘贴文案。'}
  seconds=Number(data.format.duration)||0
  if(kind==='source'&&seconds>300)return {error:'当前支持 5 分钟以内的原片，请先截取口播片段。'}
 }
 insert('INSERT INTO media VALUES(?,?,?,?,?)',token,kind,file,st.size,st.mtimeMs)
 return {token,name:path.basename(file),seconds}
}
const relay=require('./relay.cjs')
const hub=path.isAbsolute(process.env.TALK_HUB || '')?path.normalize(process.env.TALK_HUB):''
ipcMain.handle('team',async()=>{
 if(!hub)return []
 try{
  const read=f=>fs.promises.readFile(path.join(hub,f),'utf8')
  return relay.team(await read('PROGRESS.md'),await read('协作/派单.md'))
 }catch{return []}
})
const production=require('./production.cjs')
const library=require('./library.cjs').setup({home,register,fileRow,unchanged,query,insert})
function syncLibrary(data){
 library.sync(data).then(r=>{
  if(!win||win.isDestroyed())return
  if(r.errors.length||r.saved)win.webContents.send('storage-info',r.errors.join(' ')||'授权素材已另存到本机，新项目可直接使用。')
 }).catch(()=>{if(win&&!win.isDestroyed())win.webContents.send('storage-info','保存素材副本失败，请检查本机用户目录的空间。')})
}
const shelf=require('./shelf.cjs').setup({home,query,all,insert,fileRow,unchanged,library})
ipcMain.handle('shelf',()=>shelf.list(db))
ipcMain.handle('open-review',async()=>{
 if(!fs.existsSync(path.join(home,'本人配音',require('./review.cjs').folder,'清单.json')))return false
 const child=require('node:child_process').spawn(process.execPath,['--review-v104'],{stdio:'ignore',windowsHide:true})
 return new Promise(resolve=>{
  child.once('error',()=>resolve(false))
  child.once('spawn',()=>{child.unref();resolve(true)})
 })
})
const resolved=token=>library.stored(token)||fileRow(token)
const live=w=>{
 for(const p of w?.projects||[])for(const k of ['voice','avatar'])if(p.rights?.[k]&&!library.valid(p,k))delete p.rights[k]
 return w
}
ipcMain.handle('defaults',async()=>library.defaults())
ipcMain.handle('captions',(_,s)=>require('./modules/extract.cjs').parseCaptions(s))
function getProject(id){
 const w=JSON.parse(query('SELECT body FROM workspace WHERE id=1')?.body||'{}')
 return live(w).projects?.find(item=>item.id===id&&id===w.current)
}
let providers,publisher,cloudAuth
const services={home,register,fileRow:resolved,unchanged,getProject,shell:require('electron').shell,test:!!process.env.TALK_TEST_ID}
services.viduCredential=()=>String(process.env.VIDU_API_KEY||'').trim()||cloudAuth?.credential('vidu')||''
services.visuals={bestOriginal:shelf.bestOriginal,visualFile:shelf.visualFile}
const heyAdapter=require('./hey114.cjs')
services.hey={
 async pick(){
  const r=await dialog.showOpenDialog(win,{title:'选择带同名 JSON 回执的 HeyGem-编号.mp4',properties:['openFile'],filters:[{name:'HeyGem 成片',extensions:['mp4']}]})
  return r.canceled?null:r.filePaths[0]
 },
 async confirm(pack,seconds){
  const r=await dialog.showMessageBox(win,{type:'question',title:'HeyGem 数字人 · 单次评测',defaultId:0,cancelId:0,
   buttons:['取消',pack?'创建本机评测包':'使用本机服务生成'],
   message:pack?'将授权视频和配音另存为离线评测包？':'允许把本次评测包交给本机 Duix-Avatar 服务？',
   detail:'包含原录像开头最多 '+seconds.toFixed(2)+' 秒的无声画面和 '+seconds.toFixed(2)+' 秒合成配音，保存在本机用户目录。含肖像和声音，请仅在可信设备上使用。'+(pack?'工坊不会自动传输。':'服务位置为 127.0.0.1:'+runtime.digitalHumanPort+'，输入和结果均会留在本机。请确认这是可信的本地部署。')})
  return r.response===1
 }
}
ipcMain.handle('hey-check',async()=>services.test?{ready:false,online:false,mounted:false}:heyAdapter.probe())
ipcMain.handle('hey-folder',async()=>{
 const root=heyAdapter.taskRoot(home)
 if(!fs.existsSync(root)||!fs.lstatSync(root).isDirectory())return false
 return services.test||!(await services.shell.openPath(root))
})
services.authorizeCloud=async(stage,clip,price)=>{
 const upload=stage==='upload'
 if(clip.kind==='original'){
  const r=await dialog.showMessageBox(win,{type:'question',title:'云端原视频对口型 · Vidu',defaultId:0,cancelId:0,
   buttons:['取消',upload?'同意本次传输':'确认计费并提交一次'],
   message:upload?'允许 Vidu 读取前 '+clip.seconds.toFixed(3)+' 秒无声录像和合成配音？':'本次预计 '+price+' 积分，确认提交？',
   detail:upload?'视频包含肖像、动作和背景。经 Cloudflare 临时随机链接传输，持有完整链接者可在处理期间读取，结束即关闭。不会发送原声、原始声音样本或文案。':'按每 5 秒 20 积分整档估算，实际以 Vidu 账单为准。停止等待仍可能计费。不会自动重试。'})
  return r.response===1
 }
 const result=await dialog.showMessageBox(win,{type:'question',title:'Vidu S3 · 仅限本次',defaultId:0,cancelId:0,
  buttons:['取消',upload?'同意本次上传':'确认计费并提交一次'],
  message:upload?'允许把这张正脸和本地配音发送给 Vidu 国内服务？':'本次预计约 '+price.toFixed(2)+' 元，是否提交？',
  detail:upload?'从已授权录像第 '+clip.frame+' 秒选图，发送一张图片和 '+clip.seconds.toFixed(3)+' 秒合成声音。不会上传原始录音、整段录像或稿件。云端重新生成动作。':
  '按公开价 0.03 元/秒估算，实际以 Vidu 账单为准。提交后停止等待仍可能计费。不会自动重试。',
  ...(upload?{icon:require('electron').nativeImage.createFromBuffer(clip.image).resize({width:192})}:{})})
 return result.response===1
}
const trial=production.setup(services),movie=require('./movie.cjs').setup(services)
function secure(handler,actions){
 let checking
 return async(event,id,action)=>{
  if(action==='cancel'&&checking?.id===id){checking.cancelled=true;return {cancelled:true}}
  const kinds=Object.hasOwn(actions,action)?actions[action]:[]
  if(kinds.length&&checking)return {error:'正在核对授权，请稍等。'}
  const pending={id,cancelled:false}
  if(kinds.length)checking=pending
  try{
   for(const kind of kinds){
    const current=getProject(id)
    const verified=await library.verify(current,kind)
    if(pending.cancelled)return {error:'已取消本次处理。'}
    if(!verified)return {error:kind==='voice'?'声音未授权或副本已损坏，请在第 3 步检查。':'肖像未授权或副本已损坏，请在第 4 步检查。'}
    if(current[kind].token!==getProject(id)?.[kind]?.token)return {error:'所选素材有变化，请重试。'}
   }
   if(checking===pending)checking=undefined
   const result=await handler(event,id,action)
   if(result?.previewOnly&&result.token)shelf.remember(getProject(id),result)
   return result
  }catch{return {error:'无法核对本机素材与授权，请重新打开项目。'}}
  finally{if(checking===pending)checking=undefined}
 }
}
const both=['voice','avatar']
ipcMain.handle('trial',secure(trial,{clone:['voice']}))
ipcMain.handle('movie',secure(movie,{preview:both,export:both,open:both,lip:both,lipCPU:both,cloud5:both,cloudFull:both,original10:both,originalFull:both,...Object.fromEntries(heyAdapter.actions.map(a=>[a,both]))}))
ipcMain.handle('runtime-state',()=>runtime.state())
ipcMain.handle('runtime-save',(_,data)=>{
 try{return {ok:true,state:runtime.saveConfig(data),restart:true}}
 catch(error){return {ok:false,message:error.userMessage||'运行组件设置保存失败。'}}
})
ipcMain.handle('cloud-key-action',(_,op,data)=>cloudAuth.action(op,data))
ipcMain.on('model-state',e=>{e.returnValue={active:providers.selection(),profiles:db.prepare('SELECT id,url,model,length(secret)>0 AS hasKey FROM rewrite_profiles ORDER BY rowid DESC').all()}})
ipcMain.handle('model-action',(_,op,data)=>providers.action(op,data))
ipcMain.handle('publish-action',(event,id,action,data)=>publisher.action(event,id,action,data))
ipcMain.handle('relay',async(_,id,action)=>{
 try{
 const w=JSON.parse(query('SELECT body FROM workspace WHERE id=1')?.body||'{}')
 const p=w.projects?.find(item=>item.id===id&&id===w.current)
 if(action==='cancelRewrite'){providers.cancel();require('./model110.cjs').cancel();return {ok:true}}
 const engine=providers.selection()||w.rewriteEngine||'vulkan'
 const result=await relay.run(p,action,engine,providers,()=>{
  const q=getProject(id)
  return q&&q.text===p.text&&q.rights?.text?.key===p.text.trim()&&q.rights.text.at===p.rights.text.at&&providers.selection()===engine
 })
 if(action==='rewrite'&&result.ok){
  const q=getProject(id)
  if(!q||q.text!==p.text||q.rights?.text?.key!==p.text.trim()||q.rights.text.at!==p.rights.text.at)return {ok:false,message:'原文或授权变化，已停止采用。'}
 }
 if(action==='link'&&result.code==='NO_TRANSCRIPT'){
  if(busy)return {ok:false,message:'已在识别，请稍候。'}
  busy=true
  try{
   const valid=()=>{const q=getProject(id);return q?.link===p.link&&q?.rights?.link?.key===p.link.trim()&&q.rights.link.at===p.rights.link.at}
   const r=await production.lookup(result)
   if(!valid())return {ok:false,message:'链接或授权有变化。'}
   if(r.ok||result.data.platform!=='抖音'||!/未提供可直接读取|公开字幕是空/.test(r.message))return r
   const x=await subtitles.online(result.data.url,home,s=>_.sender.send('subtitle-progress',s),valid)
   if(!valid())return {ok:false,message:'链接或授权有变化。'}
   return x.error?{...r,message:x.error}:{ok:true,data:{...result.data,...x}}
  }finally{busy=false}
 }
 return result
 }catch{return {ok:false,message:'本地处理失败，已保留原稿。请换一小段重试。'}}
})
ipcMain.handle('pick',async(_,kind)=>{
 if(!Object.hasOwn(accept,kind))return
 const r=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'支持的素材',extensions:accept[kind]}]})
 if(r.canceled)return
 const file=r.filePaths[0]
 const rel=path.relative(path.join(home,'个人预览'),file)
 if(kind==='avatar'&&!path.isAbsolute(rel)&&!rel.startsWith('..'+path.sep))return {error:'个人对口型预览不能当作原始人物录像使用。'}
 if(!accept[kind].includes(path.extname(file).slice(1).toLowerCase()))return {error:'不支持这个文件类型，请换一个。'}
 return register(kind,file).catch(()=>({error:'打不开文件，请检查访问权限。'}))
})
ipcMain.handle('record',async(_,kind,bytes,seconds)=>{
 if(!['voice','avatar'].includes(kind)||!(bytes instanceof Uint8Array)||bytes.length>180000000)return {error:'录制内容过大，请缩短后重试。'}
 const f=path.join(home,'recordings',randomUUID()+'.webm')
 await fs.promises.writeFile(f,bytes,{flag:'wx'})
 const result=await register(kind,f)
 if(!result.error&&!result.seconds)result.seconds=Number(seconds)||0
 return result
})
ipcMain.on('read',e=>{
 const state=query('SELECT body FROM workspace WHERE id=1')
 e.returnValue=state?require('./draft-history.cjs').annotate(db,live(JSON.parse(state.body))):null
})
ipcMain.on('save',(e,data,event)=>{
 try{
  db.exec('BEGIN IMMEDIATE')
  insert('INSERT OR REPLACE INTO workspace VALUES(1,?)',JSON.stringify(data))
  if(event)insert('INSERT INTO history VALUES(?,?,?,?)',Date.now(),data.current,String(event).slice(0,200),JSON.stringify(data.projects.find(p=>p.id===data.current)))
  db.exec('COMMIT')
  syncLibrary(data)
  e.returnValue=true
 }catch{try{db.exec('ROLLBACK')}catch{}e.returnValue=false}
})
ipcMain.handle('copy',(_,s)=>{clipboard.writeText(String(s));return clipboard.readText()===s})
const subtitles=require('./subtitle108.cjs')
ipcMain.handle('subtitle-export',async(_,id)=>{
 const p=getProject(id),c=p?.captionResult
 if(!c||!['source','link'].includes(c.kind)||p.rights?.[c.kind]?.key!==c.key||c.at!==p.rights[c.kind].at||!c.lines?.length)return {error:'请确认原片授权并重新提取。'}
 try{
  const body=subtitles.srt(c.lines)
  if(!require('./modules/extract.cjs').parseCaptions(body).ok)return {error:'时间轴异常，请重新提取。'}
  const dir=path.join(home,'原片字幕')
  await fs.promises.mkdir(dir,{recursive:true})
  const file=path.join(dir,'原片字幕-'+randomUUID()+'.srt')
  await fs.promises.writeFile(file,'\ufeff'+body,{flag:'wx'})
  if(!services.test)require('electron').shell.showItemInFolder(file)
  return {file}
 }catch{return {error:'字幕保存失败，请检查磁盘空间。'}}
})
ipcMain.handle('asr',async(event,id,key,mode)=>{
 const row=fileRow(key),at=getProject(id)?.rights?.source?.at
 const valid=()=>{const p=getProject(id);return p?.source?.token===key&&p?.rights?.source?.key===key&&p.rights.source.at===at&&row?.kind==='source'}
 if(!valid())return {error:'请先确认这份原片的使用权。'}
 if(!unchanged(row))return {error:'文件已移动或发生变化，请重新选择并确认授权。'}
 if(busy)return {error:'正在处理另一段视频，请稍后再试。'}
 busy=true
 try{
  const result=await subtitles.recognize(row.file,mode,s=>event.sender.send('subtitle-progress',s))
  if(!valid()||!unchanged(row))return {error:'授权或原片发生变化，请重新选择。'}
  return result
 }catch{return {error:'本机提取失败，请检查文件或换短片重试。'}}finally{busy=false}
})
app.whenReady().then(()=>{
 db=new DatabaseSync(path.join(home,'studio.sqlite'))
 db.exec('CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY,body TEXT);CREATE TABLE IF NOT EXISTS history(at INTEGER,project TEXT,event TEXT,body TEXT);CREATE TABLE IF NOT EXISTS media(token TEXT PRIMARY KEY,kind TEXT,file TEXT,bytes INTEGER,stamp REAL)')
 db.exec(require('./shelf.cjs').schema)
 cloudAuth=require('./cloud-auth.cjs').create(db,require('electron').safeStorage)
 providers=require('./providers111.cjs').create(db,require('electron').safeStorage,async(c,test,len,purpose)=>{
  const meta=purpose==='meta'
  const response=await dialog.showMessageBox(win,{type:'question',defaultId:0,cancelId:0,buttons:['取消','确认本次发送'],title:test?'测试连接':meta?'授权生成发布信息':'授权本次文案改写',
   message:test?'向所选接口发送一句测试文字？':meta?'允许把当前口播定稿发送给所选模型，生成标题、话题、简介和封面文案？':'允许把这次的文案发送给所选模型？',
   detail:[c.url,c.model,test?'仅发送“请仅回答 OK”，不含项目内容。':meta?'当前定稿约 '+len+' 个字符，另含平台和风格，结果含配乐检索词。不会发送音视频。':'原文约 '+len+' 个字符，另含平台、风格和目标长度。不会发送音视频。','按服务商定价可能收费，金额未知。只请求一次，不自动重试。'].join('\n')})
  return response.response===1
 })
 publisher=require('./publish117.cjs').setup({
  home,providers,getProject,register,fileRow:resolved,unchanged,
  engine:()=>providers.selection()||JSON.parse(query('SELECT body FROM workspace WHERE id=1')?.body||'{}').rewriteEngine||'vulkan'
 })
 syncLibrary(JSON.parse(query('SELECT body FROM workspace WHERE id=1')?.body||'{"projects":[]}'))
 protocol.handle('material',r=>{
  const row=resolved(new URL(r.url).hostname)
  if(!row||!unchanged(row)||!shelf.allowed(row))return new Response('文件已变化',{status:404})
  return require('./playback116.cjs').videoResponse(r,row)||net.fetch(pathToFileURL(row.file).href,{headers:r.headers})
 })
 session.defaultSession.setPermissionRequestHandler((wc,perm,cb)=>cb(wc===win?.webContents&&perm==='media'))
 session.defaultSession.setPermissionCheckHandler((wc,perm)=>wc===win?.webContents&&perm==='media')
 win=new BrowserWindow({width:1280,height:840,minWidth:970,minHeight:660,backgroundColor:'#f6f8f8',show:false,autoHideMenuBar:true,icon:path.join(__dirname,'assets/mark.ico'),webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'preload.cjs')}})
 win.removeMenu()
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 win.webContents.on('will-navigate',e=>e.preventDefault())
 win.once('ready-to-show',()=>win.show())
 win.loadFile(path.join(__dirname,'index.html'))
}).catch(()=>{dialog.showErrorBox('启动失败','无法打开本机项目库，请检查用户数据目录的空间与文件权限。');app.quit()})
app.on('before-quit',()=>{providers?.cancel();publisher?.cancel();require('./model110.cjs').cancel()})
app.on('window-all-closed',()=>app.quit())
}
