'use strict'
// "route" is the tab used at generation time. "source" identifies the actual renderer.
function previewBrowser(){
 const routes={local:'本地',hybrid:'组合',cloud:'云端',original:'原视频',hey:'HeyGem'}
 const origins={local:'本机口型',cloud:'云端口型',original:'云端原视频对口型',hey:'HeyGem 数字人',unknown:'来源未记录'}
 const scope=x=>x.scope==='short'?'短片':x.scope==='full'?'整稿':'试片'
 const time=x=>x.at?new Date(x.at).toLocaleString('zh-CN',{hour12:false}):'时间未记录'
 const draft=x=>x.draft===0?'A 稿':x.draft===1?'B 稿':'旧稿'
 const status=x=>x.current?'当前版本':x.sameAudio?'同一配音 · 内容已变':'历史配音'
 const origin=x=>routes[x.route]?routes[x.route]+'方案':'早期记录'
 const length=x=>x.seconds.toFixed(2)+' 秒'
 const engine=x=>x.source==='original'?'Vidu · 原视频对口型':x.source==='hey'?x.engine:x.source==='cloud'?'Vidu S3':x.source==='local'?'Wav2Lip'+(x.engine?' · '+x.engine.replace(/^本机 · /,''):''):'未记录'
 const chip=x=>'<span class="origin '+x.source+'">'+origins[x.source]+'</span>'
 const info=x=>'<div class="clipInfo"><div>'+chip(x)+'<strong>'+scope(x)+' · '+length(x)+'</strong></div>'+
  '<div>画面　'+esc(engine(x))+'</div><div>声音　本机 CosyVoice2 · '+esc(voiceModes[x.mode]||'读法未记录')+'</div>'+
  '<div class="sub">'+origin(x)+' · '+draft(x)+' · '+status(x)+' · '+esc(time(x))+'</div></div>'
 const video=(x,id)=>'<video id="'+id+'" controls preload="metadata" aria-label="'+origins[x.source]+' '+scope(x)+'" src="material://'+esc(x.token)+'/asset"></video>'
 function compareAudio(body,x,items){
  const choices=items.filter(y=>x.audioGroup&&y.audioGroup===x.audioGroup&&['local','cloud'].includes(y.source))
  const reference=x.source==='original'&&x.current&&p.avatar?.token
  if(!choices.length&&!reference){
   body.insertAdjacentHTML('afterbegin','<p class="sub">没有使用同一条配音的本机或云端试片。</p>')
   return
  }
  const label=document.createElement('label')
  label.className='heyCompare'
  label.innerHTML=(reference?'画面对比':'同配音对比')+' <select id="heyCompare"><option value="">只看'+(x.source==='hey'?'HeyGem':'原视频对口型')+'</option>'+
   (reference?'<option value="reference">原录像 · 静音同步对照</option>':'')+
   choices.map((y,i)=>'<option value="'+i+'">'+origins[y.source]+' · '+length(y)+' · '+esc(time(y))+'</option>').join('')+'</select>'
  body.prepend(label)
  const group=body.querySelector('.heyPair')
  const leader=group.querySelector('video')
  let cleanup=()=>{}
  label.querySelector('select').onchange=e=>{
   cleanup()
   group.querySelectorAll('video').forEach(el=>el.pause())
   group.querySelector('.against')?.remove()
   if(reference&&e.target.value==='reference'){
    group.classList.add('split')
    group.insertAdjacentHTML('beforeend','<div class="against"><video id="referenceFilm" preload="auto" muted playsinline aria-label="原录像同步对照" src="material://'+esc(reference)+'/asset"></video><strong>原录像 · 静音</strong><p>用左侧播放器控制两边的播放与进度。</p></div>')
    const other=group.querySelector('#referenceFilm')
    other.muted=true
    const sync=()=>{
     if(!other.readyState)return
     other.playbackRate=leader.playbackRate
     if(Math.abs(other.currentTime-leader.currentTime)>.08||leader.paused)other.currentTime=leader.currentTime
     if(leader.paused||leader.seeking||leader.readyState<3)other.pause()
     else if(other.paused)other.play().catch(()=>{})
    }
    const events=['playing','timeupdate','pause','seeking','seeked','ratechange','waiting','ended']
    for(const k of events)leader.addEventListener(k,sync)
    other.addEventListener('loadedmetadata',sync)
    cleanup=()=>{for(const k of events)leader.removeEventListener(k,sync);other.removeEventListener('loadedmetadata',sync);other.pause()}
    sync()
    return
   }
   const y=choices[e.target.value]
   group.classList.toggle('split',!!y)
   if(y)group.insertAdjacentHTML('beforeend','<div class="against">'+video(y,'againstFilm')+info(y)+'</div>')
  }
 }
 function panel(items,source,route){
  const rows=items.filter(x=>x.source===source)
  const latest=rows.find(x=>x.current)||
   rows.find(x=>x.sameAudio&&x.draft===p.chosen&&(source!=='original'||x.scope==='full'))||
   (source==='hey'?rows[0]:null)
  const el=document.createElement('div')
  el.className='resultPane'
  const id=source==='original'?'originalFilm':source==='hey'?'heyFilm':source==='local'||route==='cloud'?'lipFilm':'cloudFilm'
  const options=rows.map((x,i)=>'<option value="'+i+'">'+status(x)+' · '+draft(x)+' · '+scope(x)+' '+length(x)+' · '+origin(x)+' · '+esc(time(x))+'</option>').join('')
  el.innerHTML='<div class="row"><b>'+origins[source]+' · '+rows.length+' 条</b><div class="spacer"></div><span class="sub">'+(source==='original'?'Vidu Lip Sync':source==='hey'?'Duix-Avatar':source==='cloud'?'Vidu S3':'Wav2Lip')+'</span></div>'+
   (rows.length?'<select aria-label="选择'+origins[source]+'试片">'+(latest?'':'<option value="">请选择历史试片</option>')+options+'</select>':'')+'<div class="filmBody"></div>'
  const select=el.querySelector('select'),body=el.querySelector('.filmBody')
  const draw=x=>{
   body.querySelectorAll('video').forEach(el=>el.pause())
   if(!x){
    body.innerHTML='<p class="noFilm">当前版本暂无'+origins[source]+'试片。'+(rows.length?'上方可选历史版本。':source==='hey'?'可从评测包取回成片。':['original','cloud'].includes(source)?'确认上传和费用后才能生成。':'可用下方按钮在本机生成。')+'</p>'
    return
   }
   if(source==='hey'||source==='original'){
    body.innerHTML='<div class="heyPair"><div>'+video(x,id)+info(x)+'</div></div>'
    compareAudio(body,x,items)
   }else body.innerHTML=video(x,id)+info(x)
  }
  if(select){
   select.value=latest?String(rows.indexOf(latest)):''
   select.onchange=()=>draw(rows[select.value])
  }
  draw(latest)
  return el
 }
 async function load(){
  const box=$('#lipResults')
  if(!box)return
  const route=box.dataset.route
  try{
   const all=await api.shelf()
   if(!box.isConnected)return
   const items=all.filter(x=>x.project===p.id)
   const sources=route==='hybrid'?['local','cloud']:[route]
   box.replaceChildren(...sources.map(s=>panel(items,s,route)))
   if(route==='original'){
    for(const [action,kind] of [['original10','short'],['originalFull','full']]){
     const b=main.querySelector('[data-a="movie-'+action+'"]')
     if(b&&items.some(x=>x.source==='original'&&x.sameAudio&&x.scope===kind)&&!b.dataset.warned){
      b.textContent='重新付费生成 · '+b.textContent;b.dataset.warned='1'
     }
    }
    return
   }
   if(route==='hey')return
   for(const [action,kind] of [['cloud5',p.trials[p.chosen].seconds<=5?'full':'short'],['cloudFull','full']]){
    const b=main.querySelector('[data-a="movie-'+action+'"]')
    if(b&&items.some(x=>x.source==='cloud'&&x.sameAudio&&x.scope===kind)){
     b.textContent='重新付费生成 · '+b.textContent
    }
   }
  }catch{box.textContent='试片库读取失败，请先检查本机文件，避免重复提交。'}
 }
 const filters={all:'全部',local:'本机口型',cloud:'云端口型',hybrid:'组合记录',hey:'HeyGem',original:'原视频对口型'}
 const filter=(items,k)=>items.filter(x=>k==='all'||(k==='hybrid'?x.route===k:x.source===k))
 let rows=[]
 function pick(token,play){
  const x=rows.find(item=>item.token===token)
  const body=$('#shelfCurrent')
  if(!body||!x)return
  $('#shelfFilm')?.pause()
  body.innerHTML=video(x,'shelfFilm')+info(x)
  dlg.querySelectorAll('.entry').forEach(b=>b.classList.toggle('sel',b.dataset.a==='watch-'+token))
  if(play)$('#shelfFilm').play().catch(()=>toast('请点击视频播放，或检查文件是否还在。'))
 }
 async function shelf(k='all'){
  document.querySelectorAll('video,audio').forEach(el=>el.pause())
  const all=await api.shelf()
  rows=filter(all,k)
  const tabs=Object.entries(filters).map(([key,label])=>btn('filter-'+key,label+' '+filter(all,key).length,key===k?'sel':'')).join('')
  const entries=rows.map(x=>btn('watch-'+esc(x.token),chip(x)+esc(x.name||x.title)+' · '+draft(x)+
   '<span>'+origin(x)+' · '+scope(x)+' '+length(x)+' · '+status(x)+'</span><small>'+esc(time(x))+'</small>','entry')).join('')
  const content='<div class="choice gap">'+tabs+'</div><p class="sub gap">'+(k==='hybrid'?'仅显示从组合页生成的本机和云端试片。':'')+
   '已保存在本机。仅限个人非商业预览，不可发布。只显示授权有效的试片。</p>'+
   (rows.length?'<div class="shelfGrid gap"><div id="shelfCurrent"></div><div class="clipList">'+entries+'</div></div>':'<p class="gap">此分类暂无可播放的试片。可到第 5 步检查生成记录和素材授权。</p>')+
   '<div class="gap">'+btn('review','V1.04 盲听与看片','flat')+'</div>'
  if(!dlg.open)modal('我的试片','<div id="shelfBody"></div>')
  const body=$('#shelfBody')
  if(!body)return
  body.innerHTML=content
  if(rows.length)pick(rows[0].token,false)
 }
 document.addEventListener('play',e=>{
  if(e.target.id==='referenceFilm')return
  if(e.target.matches('audio,video'))document.querySelectorAll('audio,video').forEach(el=>{
   if(el!==e.target&&!(el.id==='referenceFilm'&&e.target.id==='originalFilm'))el.pause()
  })
 },true)
 return {load,shelf,pick}
}
