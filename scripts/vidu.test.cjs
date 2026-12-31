'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {quote,generate}=require('../app/vidu.cjs')
function fixture(){
 const calls=[]
 const config={clip:{image:Buffer.from('fixture'),sound:Buffer.from('synth'),seconds:5},dir:fs.mkdtempSync(path.resolve(__dirname,'../testdata/vidu-')),
 authorize:async()=>true,check:async()=>{},delay:async()=>{},credential:()=>'dummy',
 transport:async(url,params)=>{
  calls.push({url,params})
  if(params.method==='POST')return Response.json({state:'created',task_id:'123'})
  if(params.method==='GET')return Response.json({state:'success',creations:[{watermarked_url:'https://example.invalid/result.mp4'}]})
  return new Response('synthetic')
 }}
 return {calls,config}
}
for(const stage of ['cost','upload'])test(stage+' 拒绝时不联网',async()=>{
 const {config,calls}=fixture()
 config.authorize=async s=>s!==stage
 await assert.rejects(generate(config))
 assert.equal(calls.length,0)
})
test('最后一次授权失效，阻止发送',async()=>{
 const {config,calls}=fixture()
 let grant=true
 config.authorize=async s=>{if(s==='cost')grant=false;return true}
 config.check=async()=>assert.ok(grant)
 await assert.rejects(generate(config));assert.equal(calls.length,0)
})
test('取消不提交',async()=>{
 const {config,calls}=fixture()
 config.signal=AbortSignal.abort()
 await assert.rejects(generate(config));assert.equal(calls.length,0)
})
test('5 秒与整稿估价',()=>{
 assert.equal(quote(5),.15);assert.equal(quote(25.015),.78)
 assert.throws(()=>quote(NaN))
})
test('仅发两种素材，下载不携带凭据，重复提交拒绝',async()=>{
 const {config,calls}=fixture()
 const result=await generate(config)
 assert.equal(fs.readFileSync(result,'utf8'),'synthetic')
 assert.equal(calls.length,3)
 assert.deepEqual(Object.keys(JSON.parse(calls[0].params.body)).sort(),['audio','image','model','resolution','watermark'])
 assert.equal(calls[2].params.headers,undefined)
 await assert.rejects(generate(config));assert.equal(calls.length,3)
})
test('未取到水印不可回退无标识结果',async()=>{
 const {config,calls}=fixture(),fn=config.transport
 config.transport=(url,options)=>options.method==='GET'?Response.json({state:'success',creations:[{url:'https://example.invalid/'}]}):fn(url,options)
 await assert.rejects(generate(config));assert.equal(calls.length,1)
})
test('请求故障不自动重发',async()=>{
 const {config}=fixture();let n=0
 config.transport=async()=>{n++;throw Error('offline')}
 await assert.rejects(generate(config));assert.equal(n,1)
})
test('原视频仅发送临时链接，按档计费，完成关闭',async()=>{
 const {config,calls}=fixture()
 config.clip={kind:'original',seconds:22.57}
 const urls={video_url:'https://example.invalid/v',audio_url:'https://example.invalid/a'}
 let closed=false
 config.share=async()=>({urls,close(){closed=true}})
 await generate(config)
 assert(closed);assert(calls[0].url.endsWith('/v2/lip-sync'))
 assert.deepEqual(JSON.parse(calls[0].params.body),urls)
 assert.equal(JSON.parse(fs.readFileSync(path.join(config.dir,'提交记录.json'))).estimate,100)
})
test('原视频拒绝任一确认均不开放链接，传输失败不提交',async()=>{
 for(const stage of ['upload','cost','failure']){
  const {config,calls}=fixture()
  config.clip={kind:'original',seconds:10}
  config.authorize=async s=>s!==stage
  let opened=0
  config.share=async()=>{opened++;throw Error('offline')}
  await assert.rejects(generate(config));assert.equal(calls.length,0)
  assert.equal(opened,stage==='failure'?1:0)
 }
})
test('临时服务仅允许两条随机链接及连通性探测，支持范围读取与撤权',async()=>{
 let active=true
 const {server,paths}=require('../app/transfer116.cjs').serve(Buffer.from('012345'),Buffer.from('abc'),()=>assert(active))
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 try{
  const url='http://127.0.0.1:'+server.address().port
  assert.equal((await fetch(url+'/')).status,404)
  assert.equal((await fetch(url+paths.video_url,{method:'POST'})).status,405)
  assert.equal((await fetch(url+paths.audio_url,{method:'HEAD'})).headers.get('content-length'),'3')
  const r=await fetch(url+paths.video_url,{headers:{Range:'bytes=2-4'}})
  assert.equal(r.status,206);assert.equal(await r.text(),'234')
  active=false;assert.equal((await fetch(url+paths.video_url)).status,410)
 }finally{server.close();server.closeAllConnections()}
})
test('原视频 lip_sync 标准地址可取回，S3 限制单独保留',async()=>{
 const {config,calls}=fixture()
 config.clip={kind:'original',seconds:10}
 const urls={video_url:'https://example.invalid/clip',audio_url:'https://example.invalid/wav'}
 config.share=async()=>({urls,close(){}})
 const send=config.transport
 config.transport=(url,params)=>params.method==='GET'?Response.json({type:'lip_sync',state:'success',credits:40,creations:[{url:'https://example.invalid/standard.mp4'}]}):send(url,params)
 const file=await generate(config)
 assert.equal(path.basename(file),'Vidu原视频对口型返回.mp4')
 assert.equal(JSON.parse(fs.readFileSync(path.join(config.dir,'订单.json'))).credits,40)
 assert.equal(calls.filter(x=>x.params.method==='POST').length,1)
 assert.equal(calls.at(-1).params.headers,undefined)
})
test('拖动播放支持范围读取，越界不读',async()=>{
 const {videoResponse}=require('../app/playback116.cjs'),{config}=fixture()
 const file=path.join(config.dir,'test.mp4')
 fs.writeFileSync(file,'ABCDEFGHIJ')
 const call=(range,method='GET')=>videoResponse(new Request('https://example.invalid/',{method,headers:{Range:range}}),{kind:'movie',file,bytes:10})
 const r=call('bytes=2-6')
 assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),'bytes 2-6/10');assert.equal(await r.text(),'CDEFG')
 assert.equal(await call('bytes=-4').text(),'GHIJ')
 assert.equal(call('bytes=20-').status,416)
 assert.equal(await call('bytes=0-','HEAD').text(),'')
})
