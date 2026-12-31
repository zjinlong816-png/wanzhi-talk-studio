const {app,BrowserWindow,dialog}=require('electron')
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),http=require('node:http')
const root=path.resolve(__dirname,'..'),id=process.env.TALK_TEST_ID
assert(/^profile111-[a-f0-9]{32}$/.test(id))
const log=s=>fs.appendFileSync(path.join(root,'evidence/V1.11',id+'.txt'),s+'\n')
const token=require('crypto').randomUUID(),calls=[]
const server=http.createServer(async(req,res)=>{
 let body='';for await(const part of req)body+=part
 calls.push(req.url)
 if(req.headers.authorization!=='Bearer '+token){res.writeHead(401);return res.end()}
 res.setHeader('Content-Type','application/json')
 if(req.url==='/v1/models')return res.end(JSON.stringify({data:['embedding-test','text-base','chat-test'].map(id=>({id}))}))
 const data=JSON.parse(body)
 assert.equal(data.model,'chat-test')
 res.end(JSON.stringify({choices:[{message:{content:data.messages.length===1?'OK':JSON.stringify({titleA:'窗边拍摄',titleB:'如何布光',A:'把手机放在窗边，先看清楚脸上的光影，再按录制。',B:'为什么拍出来的脸很暗？试试转身面对窗户，画面就会亮起来。'})}}]}))
})
let allow=false
dialog.showMessageBox=async()=>({response:allow?1:0})
dialog.showErrorBox=()=>{log('startup error');app.exit(1)}
BrowserWindow.prototype.show=function(){}
app.on('browser-window-created',(_,win)=>{
 win.webContents.on('console-message',(_,d)=>{if(d.level==='error')log('renderer error '+d.lineNumber)})
 win.webContents.once('did-finish-load',async()=>{
 try{
  assert(!win.isVisible())
  const run=js=>win.webContents.executeJavaScript(js)
  const hit=a=>run("act('"+a+"')")
  const check=async(name,js)=>{assert(await run(js),name);log('OK '+name)}
  const url='http://127.0.0.1:'+server.address().port
  await run('state.sound=false')
  await hit('settings110')
  await check('default local',"$('#engineChoice').value==='vulkan'")
  await hit('newProvider')
  await run("$('#providerURL').value='"+url+"';$('#providerKey').value='"+token+"';true")
  await hit('listModels')
  await check('auto list',"$('#modelList').options.length===2&&$('#providerName').value==='chat-test'")
  await hit('probeModel');assert.equal(calls.length,1);log('OK refused test')
  allow=true;await hit('probeModel')
  await check('probe',"$('#providerStatus').innerText.includes('成功')")
  await run("document.querySelector('dialog').scrollTop=0")
  await new Promise(r=>setTimeout(r,400))
  fs.writeFileSync(path.join(root,'evidence/V1.11',id+'.png'),(await win.webContents.capturePage()).toPNG())
  await hit('saveEngine')
  await check('save',"!dlg.open&&engineName().includes('chat-test')")
  await hit('create')
  await run("p.text='今天用手机在窗边拍摄一段口播，先注意光线和背景，再检查一下人脸是否清晰。';p.rights.text={key:p.text,at:'t'};save();go(2)")
  allow=false;await hit('rewrite');assert.equal(calls.length,2);log('OK refused rewrite')
  allow=true;await hit('rewrite')
  await check('preview',"dlg.open&&dlg.innerText.includes('窗边拍摄')&&dlg.innerText.includes('API · chat-test')")
  await hit('usePair')
  await check('apply both',"p.drafts[1].includes('转身')")
  await new Promise(resolve=>{win.webContents.once('did-finish-load',resolve);win.webContents.reload()})
  await hit('settings110')
  await check('reload',"$('#providerName').value==='chat-test'&&!$('#providerKey').value")
  await hit('listModels');assert.equal(calls.length,4);log('OK encrypted key reused')
  await run("$('#providerName').value='manual-alternate'")
  await hit('copyProvider')
  await hit('settings110')
  await check('manual + duplicate',"prefs.profiles.length===2&&$('#providerName').value==='manual-alternate'")
  await run("$('#providerURL').value+='/other'");await hit('listModels');assert.equal(calls.length,4);log('OK address change blocked')
  await run("$('#engineChoice').value='vulkan';loadProvider()");await hit('saveEngine')
  await check('local switch',"engineName().includes('Qwen3')")
  assert(!fs.readFileSync(path.join(root,'testdata',id,'studio.sqlite')).includes(Buffer.from(token)))
  log('OK no plaintext key');log('PASS');app.exit(0)
 }catch(e){log(String(e).replaceAll(token,'***').slice(0,180));app.exit(1)}
 })
})
server.listen(0,'127.0.0.1')
setTimeout(()=>{log('timeout');app.exit(1)},30000)
require(path.join(root,'release/V1.11-final/resources/app/main.cjs'))
