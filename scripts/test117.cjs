'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),http=require('node:http')
const {DatabaseSync}=require('node:sqlite')
const {execFileSync}=require('node:child_process')
const root=path.resolve(__dirname,'..')
process.chdir(root)
const runtime=require('../app/runtime.cjs')

;(async()=>{
 const music=require('../app/music117.cjs')
 for(const url of [
  'https://creativecommons.org/publicdomain/zero/1.0/',
  'https://creativecommons.org/publicdomain/mark/1.0/',
  'https://creativecommons.org/licenses/by/4.0/',
  'http://creativecommons.org/licenses/by-sa/3.0/'
 ])assert.ok(music.licenseInfo(url),url)
 for(const url of [
  'https://creativecommons.org/licenses/by-nc/4.0/',
  'https://creativecommons.org/licenses/by-nd/4.0/',
  'https://creativecommons.org/licenses/by-nc-nd/4.0/',
  'https://example.com/licenses/by/4.0/'
 ])assert.equal(music.licenseInfo(url),null,url)
 assert.equal(music.durationSeconds('1:02:03'),3723)
 assert.equal(music.durationSeconds('181'),181)

 const publish=require('../app/publish117.cjs')
 const project={
  name:'自动素材测试',platform:'抖音',style:'短句',chosen:0,text:'这是一份用于验证自动发布素材的授权测试稿。',
  base:'这是一份用于验证自动发布素材的授权测试稿。',drafts:['这是一份用于验证自动发布素材的授权测试稿。',''],rights:{text:{key:'这是一份用于验证自动发布素材的授权测试稿。',at:'2026-12-31T00:00:00.000Z'}},
  avatar:{token:'avatar-test'},musicQuery:''
 }
 const meta=publish.normalizeMeta({
  title:'认知差异：别让评价定义价值',
  topics:'#认知差异 #职场成长 #自我定位 #价值观 #职场压力 #额外标签',
  intro:'同事说你慢，领导却觉得你踏实，这背后是认知差异。认清价值，不被评价左右。',
  coverHeadline:'别被评价定义',
  coverSubtext:'找到真正认可你能力的人',
  coverTag:'职场成长',
  musicQuery:'soft piano melody'
 },project)
 assert.equal(meta.title,'认知差异：别让评价定义价值')
 assert.equal(meta.musicQuery,'soft piano melody')
 assert.equal(meta.topics.split(' ').length,5)
 assert.throws(()=>publish.normalizeMeta({title:'',intro:''},project))

 const video=path.join(root,'testdata','avatar.mp4')
 let registered=[]
 const publisher=publish.setup({
  home:path.join(root,'testdata'),
  providers:{generateMeta:async()=>({ok:false,message:'unused'})},
  getProject:()=>project,
  register:async(kind,file)=>{assert.ok(fs.statSync(file).size>1000);registered.push(kind);return {token:'test-'+kind,name:path.basename(file),seconds:0}},
  fileRow:()=>({kind:'avatar',file:video}),
  unchanged:()=>true,
  engine:()=> 'rules'
 })
 const stages=[]
 const event={sender:{isDestroyed:()=>false,send:(name,data)=>stages.push([name,data])}}
 const rule=await publisher.action(event,'p1','meta')
 assert.equal(rule.ok,true)
 assert.ok(rule.data.title&&rule.data.topics&&rule.data.intro&&rule.data.musicQuery)
 project.autoInfo=rule.data
 project.avatar.rights={key:'avatar-test'}
 project.rights.avatar={key:'avatar-test',at:'2026-12-31T00:00:00.000Z'}
 const cover=await publisher.action(event,'p1','cover')
 assert.equal(cover.ok,true,cover.message)
 assert.ok(registered.includes('cover'))
 assert.ok(stages.some(([name])=>name==='publish-progress'))
 const info=JSON.parse(execFileSync(runtime.ffprobe,['-v','error','-show_entries','stream=width,height','-of','json',cover.media.name&&path.join(cover.meta.folder,'自动封面.jpg')],{encoding:'utf8',windowsHide:true}))
 assert.equal(info.streams[0].width,1080)
 assert.equal(info.streams[0].height,1920)

 const db=new DatabaseSync(':memory:')
 let purpose='',sent=''
 const server=http.createServer((req,res)=>{
  let body=''
  req.on('data',chunk=>body+=chunk)
  req.on('end',()=>{
   sent=body
   res.writeHead(200,{'Content-Type':'application/json'})
   res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(meta)}}]}))
  })
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const port=server.address().port
 const providers=require('../app/providers111.cjs').create(db,{
  isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()
 },async(c,test,len,kind)=>{purpose=kind||'';return !test})
 const saved=await providers.action('save',{engine:'api',url:'http://127.0.0.1:'+port+'/v1',key:'test-key-123',model:'mock-model'})
 assert.equal(saved.ok,true,saved.message)
 const selected=providers.selection()
 const remote=await providers.generateMeta(project,selected.slice(4),()=>true)
 server.close()
 assert.equal(remote.ok,true,remote.message)
 assert.equal(purpose,'meta')
 assert.equal(remote.data.engine,'API · mock-model')
 assert.ok(!sent.includes('test-key-123'))

 console.log(JSON.stringify({ok:true,checks:{licenses:8,publishMeta:true,cover:{width:1080,height:1920,source:cover.meta.source},apiConfirm:purpose,apiMeta:remote.data.title,qwenScript:fs.existsSync(path.join(root,'app','qwen117.mjs'))}},null,2))
})().catch(error=>{console.error(error.stack||error);process.exit(1)})
