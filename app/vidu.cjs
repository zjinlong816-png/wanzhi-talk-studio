'use strict'
const fs=require('node:fs'),path=require('node:path')
const {promisify}=require('node:util'),run=promisify(require('node:child_process').execFile)
const {setTimeout:wait}=require('node:timers/promises')
const runtime=require('./runtime.cjs')
const base='https://api.vidu.cn/ent/'
function requireOk(ok,display){if(!ok)throw Object.assign(Error('Vidu'),{display})}
function key(){
 return String(process.env.VIDU_API_KEY||'').trim()
}
function quote(seconds){
 requireOk(Number.isFinite(seconds)&&seconds>=1&&seconds<=300,'云端试片需要 1 至 300 秒配音。')
 return Math.ceil(seconds)*.03
}
async function prepare(video,wav,seconds,dir){
 quote(seconds)
 const jpg=path.join(dir,'正脸.jpg'),audio=path.join(dir,'本地配音.wav')
 const options={windowsHide:true,timeout:120000}
 const {stdout}=await run(runtime.python,['-B','-X','utf8',path.join(__dirname,'avatar_frame.py'),video,jpg],{...options,env:runtime.childEnv()})
 await run(runtime.ffmpeg,['-v','error','-nostdin','-n','-protocol_whitelist','file,pipe','-i',wav,'-vn','-map_metadata','-1','-t',String(seconds),'-ar','24000','-ac','1','-c:a','pcm_s16le',audio],{...options,env:runtime.childEnv()})
 const image=fs.readFileSync(jpg),sound=fs.readFileSync(audio)
 requireOk(image.length+sound.length<16*1024*1024,'素材过大，请缩短配音。')
 return {image,sound,frame:Number(stdout),seconds}
}
function originalQuote(seconds){
 requireOk(Number.isFinite(seconds)&&seconds>1&&seconds<=300,'原视频对口型需要超过 1 秒、最多 300 秒配音。')
 return 20*Math.ceil(seconds/5)
}
async function generate({clip,dir,authorize,check,progress=()=>{},signal,transport=fetch,delay=wait,credential=key,share=require('./transfer116.cjs').open}){
 const original=clip.kind==='original'
 const price=original?originalQuote(clip.seconds):quote(clip.seconds)
 const verify=async()=>{signal?.throwIfAborted();await check();signal?.throwIfAborted()}
 await verify()
 requireOk(await authorize('upload',clip,price)===true,'未同意本次上传，未提交。')
 await verify()
 requireOk(await authorize('cost',clip,price)===true,'未确认本次费用，未提交。')
 await verify()
 const token=credential()
 requireOk(token,'尚未配置云端对口型 API Key，未提交。请在“接口与组件”中设置。')
 let handle
 try{
 if(original){progress(2);handle=await share(clip,check,signal);await verify()}
 const content=original?handle.urls:{model:'vidu-s3',resolution:'1080p',watermark:true,
  image:'data:image/jpeg;base64,'+clip.image.toString('base64'),
  audio:'data:audio/wav;base64,'+clip.sound.toString('base64')}
 const request=async(route,body)=>{
  await verify()
  const response=await transport(base+route,{method:body?'POST':'GET',headers:{Authorization:'Token '+token,'Content-Type':'application/json'},
   body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.any([signal||new AbortController().signal,AbortSignal.timeout(60000)])})
  requireOk(response.ok,'Vidu 请求失败（HTTP '+response.status+'），请核实账号权限及订单后再试。')
  return response.json()
 }
 const receipt=path.join(dir,'提交记录.json')
 fs.writeFileSync(receipt,JSON.stringify({seconds:clip.seconds,estimate:price,model:original?'vidu-lip-sync':content.model}),{flag:'wx'})
 let result
 try{
  result=await request(original?'v2/lip-sync':'s_avatar/offline',content)
  requireOk(typeof result.task_id==='string'&&/^[\w-]{1,100}$/.test(result.task_id),'未收到有效任务编号，请先核对 Vidu 订单。')
  const id=result.task_id
  fs.writeFileSync(path.join(dir,'任务.json'),JSON.stringify({id}),{flag:'wx'})
  progress(5)
  const stop=Date.now()+20*60*1000
  while(['created','queueing','processing'].includes(result.state)){
   requireOk(Date.now()<stop,'等待超时，请核对 Vidu 任务。请勿重复提交。')
   await delay(5000,undefined,{signal})
   result=await request('v2/tasks/'+id+'/creations')
   progress(Math.max(5,Math.min(90,Number(result.progress)||5)))
  }
  if(original){
   handle.close()
   const state=String(result.state||'').slice(0,30)
   fs.writeFileSync(path.join(dir,'订单.json'),JSON.stringify({state,credits:result.credits,err_code:String(result.err_code||'').slice(0,50)}),{flag:'wx'})
   requireOk(state==='success','Vidu 原视频处理未成功，请核实订单及视频可读性，勿重复付费提交。')
  }
  return await download({result,original,dir,verify,signal,progress,transport})
 }catch(e){if(e.display)throw e;requireOk(false,'云端状态未确认，请先核对 Vidu 订单，不要重复提交。')}
 }finally{handle?.close()}
}
async function download({result,original,dir,verify,signal,progress,transport}){
  const item=result.creations?.[0]
  const media=item?.watermarked_url||(original&&result.type==='lip_sync'&&item?.url)
  requireOk(result.state==='success'&&media,'云端未返回带标识的成片，请查看 Vidu 任务记录。')
  progress(91)
  const url=new URL(media)
  requireOk(url.protocol==='https:'&&!url.username&&!url.password,'返回地址不可用。')
  await verify()
  const res=await transport(url,{redirect:'error',signal:AbortSignal.any([signal||new AbortController().signal,AbortSignal.timeout(120000)])})
  requireOk(res.ok,'成片下载失败，请从 Vidu 任务记录取回。')
  const target=path.join(dir,original?'Vidu原视频对口型返回.mp4':'Vidu带标识原片.mp4')
  const out=await fs.promises.open(target,'wx')
  try{
   let size=0
   for await(const buf of res.body){
    size+=buf.length;requireOk(size<=512*1024*1024,'视频超过本机接收上限。')
    await out.writeFile(buf)
   }
  }finally{await out.close()}
  await verify()
  return target
}
async function recoverOriginal(dir,check,signal,credential=key){
 const read=k=>JSON.parse(fs.readFileSync(path.join(dir,k+'.json'),'utf8'))
 const {id}=read('任务')
 requireOk(read('提交记录').model==='vidu-lip-sync'&&/^[\w-]{1,100}$/.test(id),'无效回执')
 await check()
 const token=credential()
 requireOk(token,'尚未配置云端对口型 API Key，请在“接口与组件”中设置。')
 const r=await fetch(base+'v2/tasks/'+id+'/creations',{headers:{Authorization:'Token '+token},redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(60000)])})
 requireOk(r.ok,'订单查验暂不可用')
 const result=await r.json()
 requireOk(String(result.id)===id&&result.type==='lip_sync'&&result.state==='success','原视频订单未完成')
 return download({result,original:true,dir,verify:check,progress:()=>{},transport:fetch,signal})
}
module.exports={generate,prepare,quote,originalQuote,recoverOriginal}
