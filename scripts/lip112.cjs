const {app,BrowserWindow}=require('electron')
const fs=require('fs'),assert=require('node:assert/strict')
const id=process.env.TALK_TEST_ID
assert(/^lip112-[a-f0-9]{32}$/.test(id))
const log=s=>fs.appendFileSync('evidence/V1.12/'+id+'.txt',s+'\n')
BrowserWindow.prototype.show=function(){}
app.on('browser-window-created',(_,win)=>{
 let phase=0
 win.webContents.on('did-finish-load',async()=>{
 try{
  const run=s=>win.webContents.executeJavaScript(s)
  assert(!win.isVisible())
  if(!phase++){
   assert(await run("api.save({projects:[{id:'test',name:'test',logs:[],rights:{},page:0,lipEdge:'3840',lipDevice:'cpu',lipFps:'30',lipGrid:'96',drafts:['',''],chosen:0,lipPreview:{engine:'old'}}],current:'test',sound:false})"))
   return win.reload()
  }
  const settings="['lipGrid','lipFps','lipEdge','lipDevice'].map(k=>api.read().projects[0][k]).join('/')"
  assert.equal(await run(settings),'256/60/7680/auto')
  assert(await run("p.lipPreview.engine==='old'"))
  log('PASS startup, saved settings and retained preview')
  await run("Object.assign(p,{text:'a',base:'a',trials:[{script:'',source:'a',cloned:true,voiceToken:'x',voiceAt:1,seconds:1}],voice:{token:'x'},rights:{voice:{key:'x',at:1},text:{key:'a'}}}); main.innerHTML=lipPanel()")
  assert.equal(await run("['lipGrid','lipFps','lipEdge','lipDevice'].map(k=>$('#'+k).value).join('/')"),'256/60/7680/auto')
  await run("Object.assign(p,{lipEdge:'1920',lipGrid:'96',lipDevice:'cpu',lipFps:'25'});act('maxLip')")
  assert.equal(await run(settings),'256/60/7680/auto')
  log('PASS controls and maximum preset')
  app.exit(0)
 }catch(e){log(e.stack);app.exit(1)}
 })
})
require('../release/V1.12-final/resources/app/main.cjs')
