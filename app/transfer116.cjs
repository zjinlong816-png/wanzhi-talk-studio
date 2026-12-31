'use strict'
// Only two immutable, random, per-job paths. No static file server or directory traversal.
const http=require('node:http'),crypto=require('node:crypto'),cp=require('node:child_process')
const {setTimeout:wait}=require('node:timers/promises')
const runtime=require('./runtime.cjs'),executable=runtime.cloudflared
const random=()=>crypto.randomBytes(32).toString('hex')
function invalid(display){throw Object.assign(Error('transfer'),{display})}
function serve(video,audio,check){
 const paths={video_url:'/'+random()+'.mp4',audio_url:'/'+random()+'.wav'}
 const test='/'+random(),proof=random()
 const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('X-Robots-Tag','noindex, nofollow')
  const deny=(status=404)=>{res.writeHead(status);res.end()}
  if(req.method!=='GET'&&req.method!=='HEAD')return deny(405)
  if(req.url===test)return res.end(proof)
  const v=req.url===paths.video_url
  if(!v&&req.url!==paths.audio_url)return deny()
  try{check()}catch{return deny(410)}
  const data=v?video:audio,range=req.headers.range
  let start=0,end=data.length-1
  res.setHeader('Accept-Ranges','bytes')
  if(range){
   const m=/^bytes=(\d*)-(\d*)$/.exec(range)
   if(!m||(!m[1]&&!m[2]))return deny(416)
   if(m[1]){start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]))}
   else start=Math.max(0,data.length-Number(m[2]))
   if(start>end)return deny(416)
   res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+data.length)
  }
  res.writeHead(range?206:200,{'Content-Type':v?'video/mp4':'audio/wav','Content-Length':end-start+1})
  res.end(req.method==='HEAD'?undefined:data.subarray(start,end+1))
 })
 return {server,paths,test,proof}
}
// Use the app's own network settings for Cloudflare provisioning. Only the
// local connector receives this single-use response, never the renderer.
function provision(signal){
 const id=random()
 let used=false
 const server=http.createServer(async(req,res)=>{
  if(used||req.method!=='POST'||req.url!=='/'+id+'/tunnel'){
   res.writeHead(404);res.end();return
  }
  used=true
  try{
   const r=await fetch('https://api.trycloudflare.com/tunnel',{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])})
   res.writeHead(r.status,{'Content-Type':'application/json','Cache-Control':'no-store','Connection':'close'})
   res.end(r.ok?Buffer.from(await r.arrayBuffer()):'{}')
  }catch{if(!res.headersSent)res.writeHead(502);res.end()}
 })
 return {server,id}
}
async function open({video,audio},check,signal){
 const {server,paths,test,proof}=serve(video,audio,check)
 const bootstrap=provision(signal)
 let child,closed=false,limit
 const close=()=>{
  if(closed)return
  closed=true;clearTimeout(limit);signal?.removeEventListener('abort',close)
  server.close();server.closeAllConnections()
  bootstrap.server.close();bootstrap.server.closeAllConnections()
  if(child&&child.exitCode===null)child.kill()
 }
 try{
  signal?.throwIfAborted();check()
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  signal?.throwIfAborted()
  await new Promise((resolve,reject)=>{bootstrap.server.once('error',reject);bootstrap.server.listen(0,'127.0.0.1',resolve)})
  const endpoint='http://127.0.0.1:'+bootstrap.server.address().port+'/'+bootstrap.id
  signal?.throwIfAborted()
  signal?.addEventListener('abort',close,{once:true})
  limit=setTimeout(close,22*60*1000)
  child=cp.spawn(executable,['tunnel','--no-autoupdate','--quick-service',endpoint,'--protocol','http2','--url','http://127.0.0.1:'+server.address().port],{windowsHide:true,stdio:['ignore','pipe','pipe'],env:runtime.childEnv()})
  let host='',buffer='',failed=false,limited=false
  child.on('error',()=>{failed=true})
  child.on('exit',()=>{failed=true})
  const read=chunk=>{
   if(/status 429|Too Many Requests/i.test(String(chunk)))limited=true
   if(host)return
   buffer=(buffer+chunk).slice(-4096)
   host=buffer.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=\s|\/)/)?.[0]||''
  }
  child.stderr.on('data',read);child.stdout.on('data',read)
  const until=Date.now()+100000
  while(!closed&&!failed&&Date.now()<until){
   await wait(host?1200:300,undefined,{signal})
   if(!host)continue
   check()
   try{
    const r=await fetch(host+test,{redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])})
    if(r.ok&&await r.text()===proof&&!closed)return {urls:{video_url:host+paths.video_url,audio_url:host+paths.audio_url},close}
   }catch{}
  }
  if(limited)invalid('Cloudflare 临时链接受限（429），未向 Vidu 提交，没有扣费。请稍后再试。')
  invalid('临时链接未能连通，未向 Vidu 提交。请检查网络及“接口与组件”中的 Cloudflare 隧道设置。')
 }catch(e){
  close()
  if(e.display||signal?.aborted)throw e
  invalid('未能打开临时传输服务，未向 Vidu 提交。')
 }
}
module.exports={serve,open}
