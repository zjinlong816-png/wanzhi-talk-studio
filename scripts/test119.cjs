'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {DatabaseSync}=require('node:sqlite')

const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'wzts119-'))
process.env.TALK_CONFIG_ROOT=path.join(scratch,'config')
process.env.TALK_DATA_ROOT=path.join(scratch,'data')
delete process.env.TALK_TEST_ID
const runtime=require('../app/runtime.cjs')

test('默认数据目录不再依赖固定盘符或个人目录',()=>{
 assert.equal(runtime.home(),path.join(scratch,'data'))
 assert.equal(runtime.dataRoot(),path.join(scratch,'data'))
})

test('运行组件配置只接受本机绝对路径并拒绝密钥或网址',()=>{
 const fake=path.join(scratch,'fake-tool.exe')
 fs.writeFileSync(fake,'fake')
 const state=runtime.saveConfig({ffmpeg:fake,digitalHumanPort:8383})
 assert.equal(state.values.ffmpeg,fake)
 assert.throws(()=>runtime.saveConfig({ffmpeg:'https://example.com/key'}),/完整绝对路径/)
 assert.throws(()=>runtime.saveConfig({digitalHumanPort:70000}),/1 至 65535/)
 const text=fs.readFileSync(runtime.RUNTIME_CONFIG,'utf8')
 assert.equal(text.includes('API Key'),false)
})

test('云端密钥只保存加密后的二进制，不把明文写入配置或返回值',()=>{
 const {create}=require('../app/cloud-auth.cjs')
 const db=new DatabaseSync(':memory:')
 const safe={
  isEncryptionAvailable:()=>true,
  encryptString:s=>Buffer.from(s).map(byte=>byte^0xa5),
  decryptString:b=>Buffer.from(b).map(byte=>byte^0xa5).toString()
 }
 const auth=create(db,safe),secret='unit-test-secret-123456'
 assert.deepEqual(auth.action('read',{name:'vidu'}),{ok:true,saved:false})
 const saved=auth.action('save',{name:'vidu',key:secret})
 assert.equal(saved.ok,true);assert.equal(saved.saved,true)
 assert.equal(JSON.stringify(saved).includes(secret),false)
 assert.equal(auth.credential('vidu'),secret)
 const row=db.prepare('SELECT secret FROM service_secrets WHERE name=?').get('vidu')
 assert.notEqual(Buffer.from(row.secret).toString(),secret)
 assert.equal(auth.action('clear',{name:'vidu'}).saved,false)
})

test('正式应用源码不含当前电脑路径、个人姓名、DPAPI 文件或大模型绝对路径',()=>{
 const root=path.resolve(__dirname,'..','app')
 const escape=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
 const leaf=path.basename(os.homedir())
 const forbidden=[/(?<!\\)D:[\\/]/i,new RegExp('[\\\\/]Users[\\\\/]'+escape(leaf)+'(?:[\\\\/]|$)','i'),/\.dpapi/i]
 const files=[]
 function walk(dir){
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
   const full=path.join(dir,entry.name)
   if(entry.name==='models'||entry.name==='__pycache__'||/\.(?:pyd|dll|exe|onnx|ttf|woff2?|png|ico|jpg)$/i.test(entry.name))continue
   if(entry.isDirectory())walk(full)
   else if(/\.(?:cjs|mjs|js|html|css|py|ps1|json)$/i.test(entry.name))files.push(full)
  }
 }
 walk(root)
 for(const file of files){
  const text=fs.readFileSync(file,'utf8')
  for(const pattern of forbidden)assert.equal(pattern.test(text),false,path.relative(root,file)+' 命中 '+pattern)
 }
 assert.ok(files.length>15)
})
