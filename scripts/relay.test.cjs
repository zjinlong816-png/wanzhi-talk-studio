const test=require('node:test'),assert=require('node:assert/strict')
const mod=require('../app/relay.cjs')
const real='早上10:30开会。第一步读第3页。第二步看比例16:09，预算是1,200.50元，不要重复缴费。'
const project=(text=real)=>({text,platform:'抖音',target:30,unit:'秒',style:'知识讲解',rights:{text:{key:text}}})
for(const platform of ['抖音','快手','小红书'])for(const style of ['短句','知识讲解','带货种草','个人观点'])test(platform+' '+style+' 双稿数字、步骤、否定与编辑词',async()=>{
 const r=await mod.run({...project(),platform,style},'rewrite')
 assert.equal(r.ok,true)
 assert.notEqual(r.data.variants[0].text,r.data.variants[1].text)
 for(const v of r.data.variants){
  for(const s of ['10:30','16:09','1,200.50','不要重复缴费'])assert(v.text.includes(s),s)
  assert(v.text.indexOf('第一步')<v.text.indexOf('第二步'))
  assert(!/用不上可以直接删|不顺口直接改字|自己的习惯改|[\ue005-\ue007]/.test(v.text+v.title+v.intro))
  assert(v.title&&v.topics.length&&v.intro)
  assert(v.warnings.length)
 }
})
for(const [host,platform] of [['v.douyin.com','抖音'],['v.kuaishou.com','快手'],['xhslink.com','小红书']])test(platform+' 无字幕保留链接',async()=>{
 const link='https://'+host+'/abc/'
 const r=await mod.run({link,rights:{link:{key:link}}},'link')
 assert.equal(r.code,'NO_TRANSCRIPT');assert.equal(r.data.url,link);assert.equal(r.data.platform,platform);assert.equal(r.actions.length,2)
})
for(const text of ['10:30 开始上课，下午结束。','明天上午10:30见面。画面比例是16:09。','先打开抖音再点击发布。一定要注意检查内容。'])test(text,async()=>assert.equal((await mod.run(project(text),'clean')).data.text.replace(/\s+/g,''),text.replace(/\s+/g,'')))
test('拒绝未授权的链接、改稿与清洗',async()=>{for(const k of ['link','rewrite','clean'])assert.equal((await mod.run({...project(),rights:{}},k)).ok,false)})
test('短稿不凑数',async()=>assert.equal((await mod.run(project('大家好。'),'rewrite')).ok,false))
test('拒绝超长目标',async()=>assert.equal((await mod.run({...project(),target:301},'rewrite')).ok,false))
test('错单和旧签收不算交付',()=>{
 const plan='## WorkBuddy · WB-01R1 · 返修\n## 豆包工作 · DB-01R1 · 返修\n## WorkBuddy · WB-02A · 新单'
 const lines='[WorkBuddy] WB-01R1 已签收\n[Codex] WB-01R1 验收通过\n[豆包工作] DB-01R1 待验收'
 const status=mod.team(lines,plan)
 assert.equal(status[0].status,'未见签收');assert.equal(status[1].status,'待复验')
})
test('签收和验收分开',()=>{
 const plan='## WorkBuddy · WB-02A · 新单'
 assert.equal(mod.team('[WorkBuddy] WB-02A 已签收',plan)[0].status,'已签收')
 assert.equal(mod.team('[Codex] WB-02A 验收通过',plan)[0].status,'验收通过')
})
