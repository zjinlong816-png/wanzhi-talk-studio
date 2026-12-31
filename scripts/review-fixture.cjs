'use strict'
const {DatabaseSync}=require('node:sqlite'),{randomUUID}=require('node:crypto')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const review=require('../app/review.cjs')
const id=process.argv[2]
assert.match(id,/^test-[0-9a-f]{8}$/)
const root=path.resolve(__dirname,'../testdata')
const home=path.join(root,id)
fs.mkdirSync(home)
const db=new DatabaseSync(path.join(home,'studio.sqlite'))
db.exec('CREATE TABLE workspace(id INTEGER PRIMARY KEY,body TEXT);CREATE TABLE media(token TEXT PRIMARY KEY,kind TEXT,file TEXT,bytes INTEGER,stamp REAL)')
const query=(sql,...args)=>db.prepare(sql).get(...args)
const insert=(sql,...args)=>db.prepare(sql).run(...args)
const fileRow=k=>query('SELECT * FROM media WHERE token=?',k)
const unchanged=row=>{const s=fs.statSync(row.file);return s.size===row.bytes&&s.mtimeMs===row.stamp}
const register=(kind,file)=>{
 const s=fs.statSync(file),token=randomUUID()
 insert('INSERT INTO media VALUES(?,?,?,?,?)',token,kind,file,s.size,s.mtimeMs)
 return {token,seconds:kind==='voice'?35:62}
}
async function run(){
 const lib=require('../app/library.cjs').setup({home,query,insert,fileRow,unchanged,register})
 const p={id:'fixture',rights:{}}
 for(const [k,n] of [['voice','sample.wav'],['avatar','avatar.mp4']]){
  p[k]=register(k,path.join(root,n))
  p.rights[k]={key:p[k].token,at:new Date().toISOString()}
 }
 insert('INSERT INTO workspace VALUES(1,?)',JSON.stringify({projects:[p]}))
 await lib.sync({projects:[p]})
 const d=await lib.defaults()
 const stamp=review.hash(JSON.stringify({voice:d.voice.right,avatar:d.avatar.right}))
 const dir=path.join(home,'本人配音',review.folder)
 fs.mkdirSync(dir,{recursive:true})
 const track=path.join(dir,'trial.wav')
 fs.copyFileSync(path.join(root,'sample.wav'),track,fs.constants.COPYFILE_EXCL)
 const audio={name:'trial.wav',label:'语气参考一',digest:review.hash(fs.readFileSync(track))}
 const pair=['sample','sample'].map((_,i)=>{
  const name='预览-test0'+i
  const sub=path.join(home,'个人预览',name)
  fs.mkdirSync(sub,{recursive:true})
  const file=path.join(sub,'仅个人预览.mp4')
  fs.copyFileSync(path.join(root,'avatar.mp4'),file,fs.constants.COPYFILE_EXCL)
  return {name,label:i?'V1.03':'V1.04',digest:review.hash(fs.readFileSync(file))}
 })
 const manifest={stamp,sets:[{title:'同稿首句',blind:true,items:[audio,{...audio,label:'原版'}]}],videos:[pair,pair,pair]}
 fs.writeFileSync(path.join(dir,'清单.json'),JSON.stringify(manifest),{flag:'wx'})
 const app=review.setup(home,db)
 const list=await app.open()
 assert.equal(app.resource(list.sets[0].items[0].token),track)
 assert.equal(app.resource('unknown'),undefined)
 db.close()
}
run().catch(e=>{console.error(e);process.exitCode=1})