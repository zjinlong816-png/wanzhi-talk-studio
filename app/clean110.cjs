'use strict'
function clean(text){
 const rows=text.trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean)
 const ocr=rows.length>=5&&rows.filter(s=>s.length<=20&&!/[。！？]$/.test(s)).length>=rows.length*.55
 if(!ocr)return text.trim()
 const chinese=rows.filter(s=>/[一-龥]/.test(s)).length>rows.length*.75
 const out=[]
 for(let i=0;i<rows.length;i++){
  const s=rows[i],prev=out.at(-1)
  if(i===rows.length-1&&/^(来抖音\s*发现更多创作者|抖音搜索.*)$/.test(s))continue
  if(chinese&&/^[A-Za-z ,.'’?!]+$/.test(s)&&s.split(/\s+/).length>=3&&/[一-龥]/.test(rows[i+1]||''))continue
  if(prev===s)continue
  if(prev&&!/\d/.test(prev)&&s.includes(prev)&&(s.startsWith(prev)||prev.length>=3)){out[out.length-1]=s;continue}
  if(prev&&prev.length>=3&&prev.endsWith(s)&&s.length>=2)continue
  out.push(s)
 }
 return out.join('｜')
}
module.exports={clean}
