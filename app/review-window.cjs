'use strict'
// Isolated viewer. It can run alongside the editor, even when the editor is V1.03.
const {app,BrowserWindow,ipcMain,protocol}=require('electron')
const {DatabaseSync}=require('node:sqlite')
const path=require('node:path'),fs=require('node:fs'),{Readable}=require('node:stream')
function serve(file,request){
 const size=fs.statSync(file).size
 const range=request.headers.get('range')
 const match=range?.match(/^bytes=(\d*)-(\d*)$/)
 let start=0,end=size-1
 if(match){
  if(match[1]){
   start=Number(match[1])
   if(match[2])end=Math.min(end,Number(match[2]))
  }else start=Math.max(0,size-Number(match[2]))
 }
 if(start>end||range&&!match)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}})
 const headers={'Content-Type':file.endsWith('.mp4')?'video/mp4':'audio/wav',
  'Accept-Ranges':'bytes','Content-Length':String(end-start+1),'Cache-Control':'no-store'}
 if(match)headers['Content-Range']='bytes '+start+'-'+end+'/'+size
 const body=request.method==='HEAD'?null:Readable.toWeb(fs.createReadStream(file,{start,end}))
 return new Response(body,{status:match?206:200,headers})
}
const runtime=require('./runtime.cjs'),home=runtime.home()
app.setPath('userData',path.join(home,'profile-review-v104'))
app.setPath('crashDumps',path.join(home,'profile-review-v104','crashes'))
protocol.registerSchemesAsPrivileged([{scheme:'review',privileges:{standard:true,secure:true,stream:true,supportFetchAPI:true}}])
let win,db
if(!app.requestSingleInstanceLock())app.quit()
else {
 app.on('second-instance',()=>{win?.restore();win?.show();win?.focus()})
 app.whenReady().then(async()=>{
  let review
  try{
   db=new DatabaseSync(path.join(home,'studio.sqlite'),{readOnly:true})
   review=require('./review.cjs').setup(home,db)
  }catch{}
  protocol.handle('review',async request=>{
   const file=review?.resource(new URL(request.url).hostname)
   return file?serve(file,request):new Response('不可用',{status:403})
  })
  ipcMain.handle('load-review',async()=>{try{return await review.open()}catch{return null}})
  ipcMain.handle('review-active',()=>!!review?.active())
  win=new BrowserWindow({title:'万智口播工坊 · 盲听与看片',width:1060,height:845,minWidth:800,minHeight:660,
   autoHideMenuBar:true,backgroundColor:'#f6f8f8',icon:path.join(__dirname,'assets/mark.ico'),
   webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'review-preload.cjs')}})
  win.removeMenu()
  win.webContents.on('will-navigate',e=>e.preventDefault())
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  await win.loadFile(path.join(__dirname,'review.html'))
 })
 app.on('window-all-closed',()=>{db?.close();app.quit()})
}
