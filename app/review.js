'use strict'
const $=id=>document.getElementById(id)
let model,player,items,watching=false,session
function stop(){
 if(!player)return
 player.pause()
 player.removeAttribute('src')
 player.load()
 player=null
}
function lock(){
 clearInterval(session);stop();model=null
 $('panel').hidden=true;$('warning').hidden=false
 $('warning').textContent='这批对照暂不可用。请检查本人授权和本机试片是否仍有效。'
}
function select(box,index){
 Array.from($(box).children).forEach((b,i)=>b.classList.toggle('on',i===index))
}
function buttons(box,labels,choose){
 $(box).replaceChildren(...labels.map((label,i)=>{
  const b=document.createElement('button')
  b.textContent=label;b.onclick=()=>choose(i)
  return b
 }))
}
function play(i,auto=true,keep=false){
 const time=keep?player.currentTime:0,rate=player.playbackRate
 const el=player
 el.pause();select('choices',i)
 el.src='review://'+items[i].token+'/media'
 el.onloadedmetadata=()=>{
  if(el!==player)return
  if(time>0)el.currentTime=Math.min(time,el.duration-.04)
  el.playbackRate=rate
  if(auto)el.play().catch(()=>{})
 }
}
function group(i){
 stop();select('groups',i)
 const set=watching?null:model.sets[i]
 items=watching?model.videos[i]:set.items
 const combined=watching&&items.length===1
 $('title').textContent=combined?'新版配音和口型合成试片':watching?'同一段录像，同一条配音':set.title
 $('hint').textContent=combined?'这条使用新版整稿配音，和前三条语速不同。请核对声音、闭口和字幕。':watching?'留意停顿时能否闭嘴、转头时有没有跳动。暂停后切换版本，画面会停在同一时刻。':
   set.blind?'依次点开试听，先选最像平时说话的一条，再看答案。':'点击录音试听，比较整段的语速、重音和换气。'
 $('notes').hidden=!set?.blind;$('answer').textContent=''
 const names=items.map((x,j)=>set?.blind?'试听 '+String.fromCharCode(65+j):x.label)
 buttons('choices',names,j=>play(j,!watching||!player.paused,watching))
 $('reveal').onclick=()=>{$('answer').textContent=items.map((x,j)=>String.fromCharCode(65+j)+'　'+x.label).join('　/　')}
 player=document.createElement(watching?'video':'audio')
 player.controls=true;player.preload='metadata';player.controlsList='nodownload'
 player.onerror=()=>{if(player?.error)lock()}
 $('player').replaceChildren(player)
 play(0,false)
}
function show(video){
 if(!model)return
 watching=video
 $('films').classList.toggle('on',video);$('sounds').classList.toggle('on',!video)
 buttons('groups',video?['短片一 · 5.76 秒','短片二 · 7.24 秒','整稿 · 28.96 秒','新声合成'].slice(0,model.videos.length):model.sets.map(s=>s.title),group)
 group(0)
}
$('sounds').onclick=()=>show(false)
$('films').onclick=()=>show(true)
window.review.load().then(data=>{
 if(!data)return lock()
 model=data;$('warning').hidden=true;$('panel').hidden=false
 show(false)
 session=setInterval(async()=>{if(!await window.review.active())lock()},900)
}).catch(lock)
