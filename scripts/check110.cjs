const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path')
const dir=path.resolve(process.argv[2]||'release/V1.10-final/resources/app')
const relay=require(path.join(dir,'relay.cjs')),model=require(path.join(dir,'model110.cjs')),clean=require(path.join(dir,'clean110.cjs')).clean
let saved={current:'test',projects:[{id:'test',page:2,logs:[],name:'测试',platform:'抖音',style:'知识讲解',unit:'秒',target:30,text:'这是一段有授权的原稿。通过测试后继续下一步。',base:'原稿',drafts:['原稿',''],chosen:0,rights:{}}]}
function boot(){
 const elements={},noop=()=>{}
 const studio={read:()=>structuredClone(saved),save:w=>{saved=structuredClone(w);return true},onVoice:noop,onStorage:noop,onMovie:noop,onSubtitle:noop}
 const ctx=vm.createContext({window:{studio,addEventListener:noop},document:{addEventListener:noop,querySelector:k=>elements[k]??={addEventListener:noop,pause:noop,close:noop,showModal:noop}},setTimeout:noop,clearTimeout:noop})
 vm.runInContext(fs.readFileSync(path.join(dir,'ui.js'),'utf8'),ctx)
 return {elements,call:s=>vm.runInContext(s,ctx)}
}
async function test(){
 let {elements:e,call}=boot()
 assert.match(e.main.innerHTML,/模型设置/);assert.match(e.main.innerHTML,/Qwen3 4B/)
 for(const k of ['cpu','rules','vulkan']){
  await call("act('settings110')");assert.match(e.dialog.innerHTML,/文案模型设置/)
  call("$('#engineChoice').value='"+k+"'");await call("act('saveEngine')")
  assert.equal(saved.rewriteEngine,k)
  assert.match(boot().elements.main.innerHTML,new RegExp(k==='rules'?'规则整理':k==='cpu'?'CPU':'本机显卡'))
 }
 assert.equal((await relay.run(saved.projects[0],'rewrite','vulkan')).ok,false)
 assert.equal(clean('他有\n他有朋友\nShe has a friend\n那个人\n那个人也有\n来抖音 发现更多创作者'),'他有朋友｜那个人也有')
 const q={titleA:'甲',titleB:'乙',A:'今天早上，天气真好。',B:'明天会下雨吗？'}
 const inspect=x=>model.inspect({...q,...x},saved.projects[0]).ok
 assert(inspect({}));assert(!inspect({A:'今天早上。今天早上。'}));assert(!inspect({B:q.A}));assert(!inspect({A:'今天有3次。'}))
 console.log('PASS simulated UI settings / reload / authorization / OCR / repetition / numbers')
}
test().catch(e=>{console.error(e);process.exitCode=1})

