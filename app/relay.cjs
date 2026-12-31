'use strict'
const wb=require('./modules/extract.cjs'),db=require('./modules/voice.cjs')
const fail=message=>({ok:false,message})
function granted(p,key){
 return typeof p?.[key]==='string'&&!!p[key].trim()&&p.rights?.[key]?.key===p[key].trim()
}
const numberList=t=>(t.match(/\d+(?:[.,:：]\d+)*/g)||[]).join('|')
async function run(p,action,engine="rules",providers,valid){
 if(!p)return fail('请先打开一个项目。')
 if(action==='link'){
  if(!granted(p,'link'))return fail('请先确认这条公开链接的内容使用权。')
  if(p.link.length>5000)return fail('分享文字过长，请只粘贴一条链接。')
  return wb.run({action:'extract',authorized:true,share:p.link.replace(/(https?)\\:/gi,'$1:')})
 }
 if(!granted(p,'text'))return fail('请先确认原文使用权。')
 if(p.text.length>6000)return fail('请先将长稿分段，每段不超过 6000 字。')
 if(action==='clean'){
  const cleaned={text:wb.cleanPlainText(p.text)}
  if(!cleaned.text)return fail('没有找到可用正文，请核对原稿。')
  return {ok:true,data:{text:cleaned.text,warning:numberList(cleaned.text)!==numberList(p.text)?'数字或时间标记有变化，采用前请核对。':''}}
 }
 if(action!=='rewrite')return fail('未识别操作。')
 const value=Number(p.target)
 if(!Number.isInteger(value)||value<1||value>(p.unit==='秒'?300:2000))return fail('目标请输入 1 至 300 秒或 1 至 2000 字的整数。')

 if(engine.startsWith('api:'))return providers.generate(p,engine.slice(4),valid)
 if(engine==='cpu'||engine==='vulkan')return require('./model110.cjs').generate(p,engine)
 const result=await db.run({action:'rewrite',authorized:true,text:p.text,platform:p.platform,style:p.style,target:{unit:p.unit,value}})
 if(!result.ok)return result
 // 对外部模块输出二次检查。拆坏数字或颠倒步骤的版本不能直接用于朗读。
 const variants=result.data.variants
 for(const [idx,v] of variants.entries()){

  const steps=s=>(s.match(/第[一二三四五六七八九十\d]+步|\d+(?:[.,:：]\d+)*|首先|其次|然后|最后/g)||[]).join('|')
  if(numberList(v.text)!==numberList(p.text)||steps(v.text)!==steps(p.text)){
   v.text=(idx?'这件事该怎么做？':'先把要点讲清楚。')+p.text.trim()
   v.note='为保留原稿中的数字和顺序，本版仅调整开场。'
  }
  v.chars=db.countChars(v.text);v.estimatedSeconds=+(v.chars/4).toFixed(1)
  v.warnings=[...db.scanRisks(v.text),...v.warnings.filter(w=>w.code==="STYLE_NOTICE")]
  if(Math.abs(v.chars-value*(p.unit==='秒'?4:1))>value*(p.unit==='秒'?4:1)*.1)v.warnings.push({message:'与目标长度相差超过 10%，请再调整。'})
 }
 if(variants.length!==2||variants[0].text===variants[1].text)return fail('两份改稿过于相似，请补充原文或换一种风格。')
 return result
}
function team(progress,order){
 const lines=progress.split(/\r?\n/).reverse()
 return [['WorkBuddy','WB','链接与文案提取'],['豆包工作','DB','改写与声音']].map(([who,key,role])=>{
  const id=Array.from(order.matchAll(new RegExp('^## '+who+' · ('+key+'-[A-Z0-9-]+)','gm'))).at(-1)?.[1]
  const line=lines.find(s=>id&&s.includes('['+who+'] '+id+' '))||''
  const audit=lines.find(s=>id&&s.includes('[Codex] '+id+' 验收通过'))
  const status=audit?'验收通过':line.includes('待验收')?'待复验':line.includes('受阻')?'受阻':line.includes('已签收')?'已签收':line?'有新回报':'未见签收'
  const previous=lines.find(s=>s.includes('[Codex] '+key+'-') && !s.includes('[Codex] '+id+' ')&&s.includes('验收通过'))||lines.find(s=>s.includes('['+who+'] ')&&!s.includes('['+who+'] '+id+' ')&&s.includes('待验收'))
  const task=order.split(/\r?\n/).find(s=>s.startsWith('## '+who+' · '+id+' · '))?.split(' · ')[2]
  return {who,id,role,status,previous:previous?.split('|')[0],task,detail:(audit||line).slice(0,320),session:who==='WorkBuddy'?'口播工坊 WB-01 提取 · ec095181-2fa5-45a3-ae38-136f17d9ed32':'文案声音 · 38461952315997442'}
 }).concat([{who:'Codex',id:'CD-12',role:'研发统筹与客户端',status:'最新记录',session:'圣诞节开发的项目',detail:(lines.find(s=>s.includes('[Codex]')&&s.includes('CD-12'))||'尚无记录').slice(0,240)}])
}
module.exports={run,team}
