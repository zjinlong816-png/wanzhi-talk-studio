const test=require('node:test'),assert=require('node:assert/strict')
const submitted=process.env.AUDIT_ORIGINAL==='1'
const get=k=>require(submitted?'../回档/V1.02/接单原件/'+k+'/index.cjs':'../app/modules/'+k+'.cjs')
const wb=get('extract'),db=get('voice')
test('手稿只剔除括号时间码，保留数字、指令与换行',()=>{
 const s='10:30 开始上课，下午结束。\n先打开抖音再点击发布。画面比例是16:09，预算是1,200.50元。'
 assert.equal(wb.cleanPlainText('[00:01.20] '+s),s)
})
test('不接受分享标题作为原文',async()=>assert.equal((await wb.run({action:'extract',authorized:true,share:'今天讲相机 https://v.douyin.com/abc/'})).code,'NO_TRANSCRIPT'))
for(const platform of ['抖音','快手','小红书'])for(const style of ['知识讲解','短句','带货种草','个人观点'])
 test(platform+style+' 分句步骤与数字保留',async()=>{
 const text='第一步开机。第二步登录。第三步设置比例为16:09，别改成别的。'
 const r=await db.run({action:'rewrite',authorized:true,text,platform,style,target:{unit:'秒',value:30}})
 assert(r.ok)
 assert.equal(r.data.variants.length,2)
 const [a,b]=r.data.variants
 assert.notEqual(a.text,b.text)
 for(const v of [a,b]){
  assert.match(v.text,/第一步开机.*第二步登录.*第三步设置比例为16:09.*别改成别的/)
  assert.doesNotMatch(v.intro+v.text,/直接删|不顺口|直接改字|改成自己的版本/)
 }
})
test('无授权两种情况都禁止，有授权不冒充克隆',async()=>{
 for(const a of [false,true])for(const b of [false,true]){
 const r=await db.run({action:'voice',authorized:a,voiceAuthorized:b,samplePath:'fake.wav',durationMs:60000})
 assert.equal(r.code,a&&b?'NOT_CONNECTED':'NO_RIGHTS')
 }
})
test('两模块在同一份授权稿上接力，保留时间、金额、否定词',async()=>{
 const text=wb.cleanPlainText('[00:00.15] 10:30 开始开会，比例是16:9。费用为1,200.50元，不要重复缴费。')
 const result=await db.run({action:'rewrite',authorized:true,text,style:'短句',platform:'抖音',target:{unit:'秒',value:30}})
 for(const v of result.data.variants)for(const token of ['10:30','16:9','1,200.50','不要重复缴费'])assert(v.text.includes(token))
})
