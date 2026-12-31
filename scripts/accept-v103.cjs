const test=require('node:test'),assert=require('node:assert/strict')
const {parseCaptions}=require('../app/modules/extract.cjs'),voice=require('../app/modules/voice.cjs')
const first='1\n00:00:00,100 --> 00:00:01,100\n早上10:30。\n\n'
for(const [part,code] of [['2\n00:00:01,200 --> broken\n不要丢。','INVALID_TIME'],['2\n00:00:01,200 --> 00:00:02,100\n<i></i>','EMPTY_CAPTIONS']])test('不能丢一部分字幕 '+code,()=>{
 const r=parseCaptions(first+part);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.text,undefined)
})
for(const platform of ['抖音','小红书','快手'])for(const style of ['知识讲解','短句','带货种草','个人观点'])test(platform+style+' 只讲三个方法，不加结尾凑数',async()=>{
 const text='今天分享3个方法。先确认目标。再对照样本。最后复核。谢谢大家。'
 const r=await voice.run({action:'rewrite',text,platform,style,authorized:true,target:{value:30,unit:'秒'}})
 assert.equal(r.ok,true); const vs=r.data.variants;assert.equal(vs.length,2);assert.notEqual(vs[0].text,vs[1].text)
 for(const v of vs){assert.match(v.text,/3个方法。先确认目标。再对照样本。最后复核。谢谢大家。$/);assert.doesNotMatch(v.text,/第[四五45]/);assert.ok(v.warnings.some(w=>w.code==='LENGTH_DEVIATION'))}
})
