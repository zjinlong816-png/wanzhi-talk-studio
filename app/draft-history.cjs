'use strict'
// Legacy snapshots used the active form style even after the user changed it.
// Only use events recorded when the matching pair was adopted.
function annotate(db,w){
 for(const p of w.projects||[]){
  const missing=[p,...(p.history||[])].filter(h=>!h.draftInfo&&h.drafts?.some(Boolean))
  if(!missing.length)continue
  const index=new Map()
  const key=h=>JSON.stringify([h.base,h.drafts,h.recommend])
  for(const row of db.prepare("SELECT at,body FROM history WHERE project=? AND event='采用两版离线草稿' ORDER BY at").iterate(p.id)){
   let h
   try{h=JSON.parse(row.body)}catch{continue}
   if(!h?.style||!h.drafts)continue
   const k=key(h),prev=index.get(k)
   index.set(k,!prev?{style:h.style,at:row.at}:{style:prev.style===h.style?h.style:null})
  }
  for(const h of missing){
   const match=index.get(key(h))
   h.draftInfo=match?.style?match:{label:!h.recommend&&h.drafts.every(t=>!t||t===h.base)?'原文':'旧稿 · 风格未记录'}
  }
 }
 return w
}
module.exports={annotate}
