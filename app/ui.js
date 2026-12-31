'use strict'
const $=s=>document.querySelector(s),api=window.studio,main=$('main'),dlg=$('dialog')
const esc=s=>String(s??'').replace(/[<>&"']/g,x=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[x]))
const titles=['新建项目','提取文案','改写文案','声音与配音','人物形象','合成与字幕','音乐与封面','导出与发布']
const glyphs={1:'M10 13a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2',2:'M13 5l6 6M4 20l5-1L22 6l-5-5L4 14zM14 20h8',3:'M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3M5 10a7 7 0 0 0 14 0M12 17v5M9 22h6',4:'M8 7a4 4 0 1 1 8 0a4 4 0 1 1-8 0M4 21a8 7 0 0 1 16 0z',5:'M3 4h18v16H3zM10 8l6 4-6 4z',6:'M3 4h18v16H3zM4 17l5-6 4 5 3-3 5 5M15 8h1',7:'M12 3v12m-5-7 5-5 5 5M4 13v8h16v-8',log:'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l4 2',sound:'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8m3-11q7 7 0 14',mute:'M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6',folder:'M2 5h8l2 3h10v12H2z',next:'M4 12h16m-6-6 6 6-6 6',up:'M12 3v12m-5-7 5-5 5 5M4 13v8h16v-8'}
const icon=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${glyphs[k]}"/></svg>`
const btn=(a,t,c='')=>`<button data-a="${a}" class="${c}">${t}</button>`
const note=(s,good=false)=>`<div class="notice ${good?'good':''}">${esc(s)}</div>`
const platforms=['抖音','快手','小红书'],types={source:'原片',link:'公开链接',text:'文案',voice:'声音',avatar:'肖像',music:'音乐',cover:'封面'}
let state=api.read()||{projects:[],sound:true},p=state.projects.find(x=>x.id===state.current)
let page=p?.page||0,platform=platforms[0],message='',toastTimer,ctx,task,recording,requesting=false,dirty=false
let visualChoice=null,visualKey='',visualChecked=false
function toast(s){$('#toast').textContent=s;$('#toast').className='pop';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').className='',4000)}
function save(event){
 if(event&&p){p.logs.unshift({at:new Date().toLocaleString('zh-CN'),event});p.logs.length=Math.min(250,p.logs.length)}
 if(p)p.changed=new Date().toLocaleString('zh-CN')
 dirty=!api.save(state,event)
 $('#saved').textContent=dirty?'保存失败，请检查用户目录':p?'✓  已保存到本机':'仅在本机保存'
 $('#saved').className=dirty?'danger':''
 return !dirty
}
function dismiss(){clearTimeout(toastTimer);$('#toast').className='';$('#toast').textContent=''}
function fail(s){message=s;save('失败 · '+s);toast(s);if($('#error'))$('#error').innerHTML=note(s)}
function modal(title,body){dlg.innerHTML=`<div class="row"><h2>${title}</h2><div class="spacer"></div>${btn('close','关闭','flat')}</div>${body}`;dlg.showModal()}
function locked(){if(recording||requesting||task){toast('请先结束录制，或等当前处理完成。');return true}return false}
function go(n){
 if(locked())return
 if(!canOpen(n))return
 if(n&&!p){toast('先给项目取个名字，再选择平台。');$('#name')?.focus();return}
 message='';page=n
 if(p&&n){p.page=n;save()}
 render()
}
function canOpen(n){
 if(!p)return true
 if((n===5||n===7)&&(!ok('voice')||!ok('avatar'))){fail(!ok('voice')?'请在第 3 步确认声音授权。':'请在第 4 步载入人物视频并确认肖像授权。');return false}
 if(n===2&&!ok('text')){fail('请先填写并授权文案，再进入改写。');return false}
 if(n===7&&((p.music&&!ok('music'))||(p.cover&&!ok('cover')))){fail('请先在音乐与封面页确认授权，或取消选择。');return false}
 return true
}
function badge(){
 $('#sound').innerHTML=icon(state.sound?'sound':'mute')+(state.sound?'音效已开启':'音效已关闭')
 $('#library').innerHTML=icon('folder')+'我的项目'
 $('#log').innerHTML=icon('log')+'操作记录'
}
function start(){return `<article class="start"><div class="welcome"><div class="setup"><div class="kicker">新建项目</div><h1>开始一条新口播</h1><p>从一条分享链接、一段视频或一份文案开始。</p>
<label class="field" for="name">项目名称</label><input id="name" maxlength="60" placeholder="例如，第一期拍摄技巧">
<div class="field">准备发布到哪里？</div><div class="choice">${platforms.map((v,i)=>btn('platform'+i,`<i class="dot d${i}"></i>${v}`,v===platform?'sel':'')).join('')}</div>
${btn('create','创建项目，去提取文案 '+icon('next'),'primary wide')}
<div class="footnote">项目自动保存在这台电脑，可随时回来继续。</div></div><div class="poster"><b>口 播 录 音 室</b><b>知识讲解　　30 秒</b></div></div>
${state.projects.length?`<div class="card row"><strong>最近项目</strong><span>${esc(state.projects[0].name)}</span><div class="spacer"></div>${btn('open0','继续制作 →','flat')}</div>`:''}</article>`}
const field=(key,title,placeholder='',area=false)=>`<label class="field" for="${key}">${title}</label>`+(area?`<textarea rows="5" data-key="${key}" id="${key}" placeholder="${placeholder}">${esc(p[key])}</textarea>`:`<input id="${key}" data-key="${key}" value="${esc(p[key])}" placeholder="${placeholder}">`)
const token=k=>k==='link'?p.link.trim():k==='text'?p.text.trim():p[k]?.token
const ok=k=>!!token(k)&&p.rights[k]?.key===token(k)
function check(k,t){return `<label class="check"><input type="checkbox" data-right="${k}" ${ok(k)?'checked':''}>${t}</label>`}
function preview(k){
 const f=p[k];if(!f)return ''
 const name=/^[0-9a-f-]{36}\.webm$/i.test(f.name)?(k==='voice'?'现场录音':'本人录像'):f.name
 const url=`material://${f.token}/asset`
 return `<div class="file">${esc(name)}　${f.seconds?f.seconds.toFixed(1)+' 秒':''}</div>`+(k==='source'?'':k==='cover'?`<img class="preview" alt="封面预览" src="${url}">`:`<${k==='avatar'?'video':'audio'} controls src="${url}"></${k==='avatar'?'video':'audio'}>`)+(k==='avatar'||k==='voice'?'':check(k,`我有权使用这份${types[k]}${k==='voice'?'进行声音克隆':k==='avatar'?'制作数字人':''}`))
}
api.onSubtitle(s=>{if(task&&$('#error'))$('#error').innerHTML=note(s,true)})
function keepCaptions(kind,r){
 p.segments=r.segments||[]
 p.captionResult=p.segments.length?{kind,key:token(kind),at:p.rights[kind].at,lines:p.segments,source:r.source}:null
}
function captionPanel(){
 const c=p.captionResult
 if(!c||!ok(c.kind)||c.at!==p.rights[c.kind].at||c.key!==token(c.kind))return ''
 return '<div id="captionExport" class="row gap wrap">'+btn('saveSrt','导出原片 SRT')+'<span>'+esc(c.source)+' · '+c.lines.length+' 段 · 自动识别的时间和文字请校对，导出保留原始识别结果。</span></div>'
}
function source(){return `<div class="card"><div class="tabs">${['粘贴链接','本地视频提取','手动粘贴文案'].map((t,i)=>btn('tab'+i,icon([1,'up',2][i])+t,p.tab===i?'active':'')).join('')}</div>
${p.tab===0?`<div class="row"><input id="link" data-key="link" placeholder="粘贴抖音、快手或小红书的分享链接" value="${esc(p.link)}">${btn('extract','提取文案','primary')}</div>${check('link','我确认内容公开，并有权提取和使用其中的口播。')}<p class="gap">优先读取公开字幕。抖音分享页未附字幕时，尝试读取公开视频，在本机识别画面或转写人声。</p>`:p.tab===1?`<div class="row wrap">${btn('pick-source',icon('up')+'选择本地视频')}${p.source?btn('asr',task?'正在本机识别…':'自动提取','primary')+btn('screen','全画面识别')+btn('speech','按人声生成字幕'):''}<p>支持 5 分钟以内的音视频。自动按字幕轨、下半屏文字、人声顺序识别。字幕在上方时请用全画面识别。</p></div>${preview('source')}`:`<p>直接把有权使用的文字粘贴到下方，核对后确认文案授权。</p>`}
${captionPanel()}<div id="error">${message?note(message,message.startsWith('提取完成')):''}</div></div>
<div class="card"><div class="row"><h3>原始文案</h3><div class="spacer"></div><span class="sub" id="count"></span><input type="file" id="txtFile" accept=".txt,.srt,.vtt" hidden>${btn('importText','导入文案或字幕','flat')}${btn('clean','整理标点和分段','flat')}${p.previous?.length?btn('history','找回旧稿','flat'):''}</div>
<textarea class="gap" id="text" data-key="text" rows="5" placeholder="提取结果会出现在这里，也可以直接输入或粘贴。">${esc(p.text)}</textarea>${check('text','我确认有权使用和改写这份文案。')}</div>`}
function validTrial(){
 const t=p.trials?.[p.chosen]
 return !!t&&t.script===p.drafts[p.chosen]&&t.source===p.text&&ok('text')&&p.base===p.text&&
  (!t.cloned||ok('voice')&&t.voiceToken===token('voice')&&t.voiceAt===p.rights.voice.at)
}
function progressBox(){return '<div class="busy gap" hidden><div class="row"><strong role="status" id="processing"></strong><div class="spacer"></div>'+btn('stopJob','取消本次制作')+'</div><progress max="100"></progress></div>'}
function showJob(s,n){
 const box=$('.busy');if(!box)return
 box.hidden=!s;if(!s)return
 $('#processing').textContent=s
 if(n==null)$('progress').removeAttribute('value');else $('progress').value=n
}
api.onMovie(n=>{
 if(task?.startsWith?.('hey'))return showJob('HeyGem · '+(n<20?'整理评测素材':n<86?'等待本机服务':'校验并保存试片')+' · '+n+'%',n)
 if(task==='original10'||task==='originalFull'){
  const label=n===0?'正在截取连续画面并移除原声':n===2?'正在验证临时链接，尚未提交':n<=90?'Vidu 正在匹配原片口型':n<94?'正在下载原视频对口型结果':n<98?'正在合成配音和字幕':'正在校验并保存试片'
  return showJob(label+' · '+n+'%',n)
 }
 if(task==='cloud5'||task==='cloudFull'){
  const label=n===0?'正在本机选图，尚未提交':n<=90?'Vidu S3 已受理，正在生成':n<94?'正在下载云端视频':n<98?'已下载，正在本机合成配音和字幕':'正在检查并保存到我的试片'
  return showJob(label+' · '+n+'%',n)
 }
 showJob((task==='export'?'正在打包':'正在生成试片')+' · '+n+'%',n)
})
api.onVoice(s=>showJob('正在本机配音 · '+s))
api.onStorage(toast)
api.onPublish(s=>{
 if(task!=='publish')return
 showJob(s.message)
 const box=$('#packStatus')
 if(box){box.textContent=s.message;box.className='notice'}
})
const voiceModes={natural:'B · 语气参考一（本地）',steady:'语气参考二',legacy:'原版读法'}
function cloneBar(){
 const options=Object.entries(voiceModes).map(([v,label])=>'<option value="'+v+'" '+((p.voiceMode||'natural')===v?'selected':'')+'>'+label+'</option>').join('')
 return '<label class="field" for="voiceMode">下次配音的读法</label><select id="voiceMode" data-key="voiceMode">'+options+'</select><p>前两种从原声中选取完整语句，按标点调整停顿。可用片段不足时会共用同一段。切换后需重新配音。</p><div class="row wrap gap">'+btn('cloneVoice',validTrial()&&p.trials[p.chosen].cloned?'重新生成克隆配音':'用我的声音生成配音','primary')+'<p>只在本机处理，可能需要几分钟。</p></div>'+progressBox()}
function trialPanel(){
 const t=p.trials?.[p.chosen]
 const valid=validTrial()
 let body=''
 if(valid)body=(t.cloned?'<p class="gap">本次使用'+esc(voiceModes[t.voiceMode]||voiceModes.legacy)+(t.voiceMode&&t.voiceMode!=='legacy'?'，其中 '+Number(t.guidedLines||0)+' 句使用本机中文转写辅助，其余仅参考声音。':'。')+'</p>':'')+'<audio controls preload="metadata" id="reading" src="material://'+esc(t.token)+'/asset"></audio><div class="row wrap gap"><strong>'+(t.cloned?'克隆配音':'系统试读')+' · '+t.seconds.toFixed(1)+' 秒 · '+t.segments.length+' 句'+(p.unit==='秒'&&Math.abs(t.seconds-p.target)>p.target*.1?' · 与目标相差超过 10%，请调整草稿':'')+'</strong><div class="spacer"></div>'+btn('exportTrial','导出试读和字幕')+'</div><p>可以直接改字幕。要改变读音，请修改上方草稿后重新试读。</p>'+t.segments.map((seg,i)=>'<div class="cue">'+btn('listen'+i,'▶ '+(i+1),'flat')+'<span class="sub">'+(seg.startMs/1000).toFixed(2)+' – '+(seg.endMs/1000).toFixed(2)+' 秒</span><input aria-label="第 '+(i+1)+' 句字幕" data-cue="'+i+'" maxlength="200" value="'+esc(seg.text)+'"></div>').join('')
 else if(t)body=note('文案或声音授权有变化，请重新配音。')
 if(page!==2)return body
 return '<div class="row wrap">'+btn('makeTrial',valid?'重新试读':'本机试读','primary')+'<p>Windows 中文语音 · 免费离线 · 不克隆声音</p></div>'+body
}
async function trialAction(kind,b){
 if(kind==='clone'&&!ok('voice'))return fail('请先确认声音授权。')
 if(!ok('text')||p.text!==p.base||!p.drafts[p.chosen]?.trim())return fail('请先确认文案使用权，并选好当前原文的草稿。')
 if(!save())return
 const before=b.textContent,script=p.drafts[p.chosen]
 task=kind;b.disabled=true;b.textContent=kind==='clone'?'正在配音…':kind==='make'?'正在生成试读…':'正在导出…'
 if(kind==='clone')showJob('正在载入本机声音模型…')
 let r
 try{r=await api.trial(p.id,kind)}
 finally{task=false;b.disabled=false;b.textContent=before;showJob('')}
 if(r.error)return fail(r.error)
 if(kind==='export'){save('导出配音、字幕和文案');return toast('已导出到 '+r.folder)}
 if(r.script!==p.drafts[p.chosen]||r.source!==p.text||!ok('text'))return fail('草稿已变化，请重新试读。')
 p.trials??={}
 const last=p.trials[p.chosen]
 if(last){p.olderAudio??=[];p.olderAudio.unshift(last)}
 if(last?.script===script&&last.source===p.text&&last.segments.length===r.segments.length)r.segments.forEach((s,i)=>s.text=last.segments[i].text)
 p.trials[p.chosen]=r
 save((r.cloned?'本机克隆配音完成 · ':'本机试读完成 · ')+r.segments.length+' 句')
 if(page===3){message='';render()}
 $('#trial').innerHTML=trialPanel();update();$('#trial').scrollIntoView({block:'start'})
}
async function playLine(i){
 const a=$('#reading'),s=p.trials[p.chosen].segments[i]
 if(!a||!s)return
 a.pause();a.currentTime=s.startMs/1000
 const stop=s.endMs/1000,run=Symbol()
 a.line=run
 await a.play()
 const watch=()=>{
  if(a.line!==run||a.paused||!a.isConnected)return
  if(a.currentTime>=stop){a.pause();a.line=null;return}
  setTimeout(watch,Math.min(40,Math.max(8,1000*(stop-a.currentTime))))
 }
 watch()
}
const engines={vulkan:'Qwen3 4B · 本机显卡',cpu:'Qwen3 4B · 本机 CPU',rules:'规则整理 · 无模型'}
let prefs=api.modelState()
const selectedEngine=()=>prefs.active||state.rewriteEngine||'vulkan'
const profileFor=key=>prefs.profiles.find(x=>'api:'+x.id===key)
const engineName=()=>engines[selectedEngine()]||'API · '+(profileFor(selectedEngine())?.model||'请重新选择')
async function runtimeSettings(){
 const run=await api.runtimeState(),key=await api.cloudKeyAction('read',{name:'vidu'})
 const mark=x=>'<span class="sub">'+(x?.available?'可用':'未配置')+'</span>'
 const field=(id,label,value,placeholder='')=>'<label class="field" for="'+id+'">'+label+'</label><input id="'+id+'" autocomplete="off" spellcheck="false" value="'+esc(value||'')+'" placeholder="'+esc(placeholder)+'">'
 modal('接口与运行组件',`<div id="runtimePanel">
 <div class="card gap"><h3>云端原视频对口型认证</h3>
 <p>密钥只在本机系统加密保存，不写入安装包、日志或项目文件。</p>
 <label class="field" for="viduKey">API Key</label>
 <input id="viduKey" type="password" autocomplete="new-password" spellcheck="false" placeholder="${key.saved?'已加密保存，留空不会修改':'输入自己的 API Key'}">
 <div class="row wrap gap"><button data-a="saveViduKey" class="primary">保存密钥</button><button data-a="clearViduKey" class="flat">${key.saved?'清除已存密钥':'尚无已存密钥'}</button></div>
 <div id="cloudKeyStatus" role="status" class="sub"></div></div>
 <div class="card gap"><h3>本机运行组件</h3>
 <p>安装包已内置 FFmpeg、FFprobe、Cloudflare 隧道和便携 Python。下列外部模型目录按需填写，留空不会影响云端流程。</p>
 <div class="sub">FFmpeg ${mark(run.tools.ffmpeg)}　FFprobe ${mark(run.tools.ffprobe)}　Cloudflare ${mark(run.tools.cloudflared)}　Python ${mark(run.tools.python)}</div>
 ${field('rtFfmpeg','FFmpeg 可执行文件',run.values.ffmpeg,'已内置时可留空')}
 ${field('rtFfprobe','FFprobe 可执行文件',run.values.ffprobe,'已内置时可留空')}
 ${field('rtCloudflared','Cloudflare 隧道可执行文件',run.values.cloudflared,'已内置时可留空')}
 ${field('rtPython','Python 可执行文件',run.values.python,'已内置时可留空')}
 ${field('rtVoiceRoot','本机语音模型目录',run.values.localVoiceRoot,'自行安装的模型目录')}
 ${field('rtVoicePython','本机语音专用 Python',run.values.localVoicePython,'留空则使用通用 Python')}
 ${field('rtLipsyncRoot','本机口型依赖目录',run.values.localLipsyncRoot,'可选外部模型目录')}
 ${field('rtTextModule','本机文案推理模块入口',run.values.localTextModule,'node-llama-cpp 的 index.js')}
 ${field('rtTextModel','本机文案模型文件',run.values.localTextModel,'GGUF 模型文件')}
 ${field('rtAsrModule','本机语音识别模块入口',run.values.localAsrModule,'可选外部模块')}
 ${field('rtDigitalHumanDir','数字人服务临时目录',run.values.digitalHumanDataDir,'可选外部服务目录')}
 <label class="field" for="rtDigitalPort">数字人服务端口</label><input id="rtDigitalPort" type="number" min="1" max="65535" value="${esc(run.values.digitalHumanPort||8383)}">
 <p class="sub">数据目录：${esc(run.dataRoot)}</p>
 <div class="row wrap gap"><button data-a="saveRuntime" class="primary">保存组件设置</button></div>
 <div id="runtimeStatus" role="status" class="sub">路径只接受本机绝对路径。修改后重启软件生效。</div></div></div>`)
}
async function saveRuntime(action){
 if(action==='saveViduKey'||action==='clearViduKey'){
  const op=action==='saveViduKey'?'save':'clear',key=$('#viduKey')
  const r=await api.cloudKeyAction(op,{name:'vidu',...(op==='save'?{key:key.value}: {})})
  if(key)key.value=''
  $('#cloudKeyStatus').textContent=r.ok?(op==='save'?'密钥已加密保存。':'已清除本机保存的密钥。'):r.message
  return
 }
 const data={ffmpeg:$('#rtFfmpeg').value,ffprobe:$('#rtFfprobe').value,cloudflared:$('#rtCloudflared').value,python:$('#rtPython').value,
  localVoiceRoot:$('#rtVoiceRoot').value,localVoicePython:$('#rtVoicePython').value,localLipsyncRoot:$('#rtLipsyncRoot').value,
  localTextModule:$('#rtTextModule').value,localTextModel:$('#rtTextModel').value,localAsrModule:$('#rtAsrModule').value,
  digitalHumanDataDir:$('#rtDigitalHumanDir').value,digitalHumanPort:$('#rtDigitalPort').value}
 const r=await api.runtimeSave(data)
 $('#runtimeStatus').textContent=r.ok?'组件设置已保存，重启软件后生效。':r.message
}
function modelSettings(){
 prefs=api.modelState()
 const options=[...Object.entries(engines),...prefs.profiles.map(x=>['api:'+x.id,x.model+' · '+x.url]),['new','＋ 新增 OpenAI 兼容接口']]
 modal('文案模型设置',`<div id="providerPanel">
 <label class="field" for="engineChoice">当前方案 · 所有项目</label>
 <select id="engineChoice">${options.map(([id,s])=>'<option value="'+esc(id)+'" '+(id===selectedEngine()?'selected':'')+'>'+esc(s)+'</option>').join('')}</select>
 <div id="localHint" class="gap"><p>本机千问使用 Qwen3 4B，无需密钥。规则整理不调用模型。</p><button data-a="newProvider" class="gap">＋ 添加 API 模型</button></div>
 <div id="apiFields" hidden>
 <label for="providerURL" class="field">Base URL</label>
 <input id="providerURL" type="url" autocomplete="off" spellcheck="false" placeholder="https://api.example.com/v1">
 <label class="field" for="providerKey">API Key</label>
 <input id="providerKey" type="password" autocomplete="new-password" spellcheck="false">
 <label class="check" id="clearLabel"><input type="checkbox" id="clearKey">清除已存密钥，使用免密接口</label>
 <div class="row wrap gap">${btn('listModels','自动匹配模型')}<span class="sub">读取 /models，不发送文案</span></div>
 <select aria-label="可选模型" class="gap" id="modelList" hidden></select>
 <label class="field" for="providerName">模型名称</label>
 <input id="providerName" autocomplete="off" spellcheck="false" placeholder="从列表选择，或输入服务商提供的模型 ID">
 <div class="row wrap gap">${btn('probeModel','测试连接')}${btn('copyProvider','另存为新方案','flat')}</div>
 <p class="gap">使用 /chat/completions。密钥由本机加密保存。测试和改写可能计费，发送前会再次确认。</p>
 </div><div role="status" id="providerStatus"></div>
 ${btn('saveEngine','保存并使用','primary wide')}</div>`)
 const pick=$('#engineChoice')
 pick.onchange=loadProvider
 $('#modelList').onchange=()=>{$('#providerName').value=$('#modelList').value;$('#providerStatus').textContent=''}
 $('#providerName').oninput=()=>{$('#providerStatus').textContent='';$('#modelList').value=$('#providerName').value}
 $('#providerKey').oninput=()=>{$('#providerStatus').textContent='';$('#modelList').hidden=true}
 $('#clearKey').onchange=()=>{const key=$('#providerKey');key.disabled=$('#clearKey').checked;if(key.disabled)key.value=''}
 $('#providerURL').oninput=()=>{$('#modelList').hidden=true;$('#providerStatus').textContent='';if(profileFor(pick.value))$('#providerKey').value=''}
 loadProvider()
}
function loadProvider(){
 const key=$('#engineChoice').value,profile=profileFor(key),remote=!!profile||key==='new'
 $('#localHint').hidden=remote;$('#apiFields').hidden=!remote
 $('#providerURL').value=profile?.url||''
 $('#providerName').value=profile?.model||''
 $('#providerKey').value='';$('#providerKey').disabled=false
 $('#providerKey').placeholder=profile?.hasKey?'已加密保存，留空沿用':'输入密钥，免密接口可留空'
 $('#clearLabel').hidden=!profile?.hasKey
 $('#clearKey').checked=false
 $('#modelList').hidden=true
 $('[data-a=copyProvider]').hidden=!profile
 $('#providerStatus').textContent=''
}
async function configureModel(a){
 if(a==='newProvider'){$('#engineChoice').value='new';loadProvider();$('#providerURL').focus();return}
 const panel=$('#providerPanel'),message=$('#providerStatus'),key=$('#engineChoice').value
 const old=profileFor(key)
 const data={engine:engines[key]?key:'api',id:old?.id,url:$('#providerURL').value.trim(),key:$('#providerKey').value.trim(),clear:$('#clearKey').checked,model:$('#providerName').value.trim()}
 const op=a==='listModels'?'list':a==='probeModel'?'probe':'save'
 const controls=[...panel.querySelectorAll('button,input,select')].filter(x=>!x.disabled)
 controls.forEach(x=>x.disabled=true)
 message.textContent=op==='list'?'正在获取模型列表…':op==='probe'?'正在测试连接…':'正在保存…'
 try{
  const result=await api.modelAction(op,{...data,duplicate:a==='copyProvider'})
  if(!dlg.open||panel!==$('#providerPanel'))return
  if(!result.ok){message.textContent=result.message;message.scrollIntoView({block:'nearest'});return}
  if(op==='list'){
   const list=$('#modelList')
   list.innerHTML=result.models.map(x=>'<option value="'+esc(x)+'">'+esc(x)+'</option>').join('')
   list.hidden=false
   list.value=result.models.includes(data.model)?data.model:result.models[0]
   $('#providerName').value=list.value
   message.textContent='找到 '+result.models.length+' 个候选模型，已按名称优先选择对话模型。请核对后保存。'
  }else if(op==='probe'){message.textContent='连接成功，模型已返回测试回复。';message.scrollIntoView({block:'nearest'})}
  else{prefs=result;dlg.close();render();toast('已使用 '+engineName())}
 }catch{message.textContent='操作失败，请检查配置。'}
 finally{controls.forEach(x=>x.disabled=false)}
}
dlg.addEventListener('close',()=>{if($('#providerKey'))$('#providerKey').value=''})
function rewrite(){return `<div class="card"><div class="grid"><div><label class="field" for="style">表达风格</label><select data-key="style" id="style">${['知识讲解','短句','带货种草','个人观点'].map(s=>`<option ${s===p.style?'selected':''}>${s}</option>`).join('')}</select></div><div><div class="field">目标长度</div><div class="row"><input aria-label="目标长度" type="number" min="1" max="2000" data-key="target" value="${esc(p.target)}"><select aria-label="计量单位" data-key="unit"><option>秒</option><option ${p.unit==='字'?'selected':''}>字</option></select></div></div></div>
<div class="row gap wrap">${btn('rewrite','生成两版草稿','primary')}${p.history?.length?btn('past','历史草稿'):''}${btn('settings110','模型设置')}<p>${esc(engineName())}</p></div><div id="error"></div>
<details class="gap"><summary>查看原文</summary><p>${esc(p.text)}</p></details>
<div class="row gap">${btn('draft0','草稿 A',p.chosen===0?'sel':'')}${btn('draft1','草稿 B',p.chosen===1?'sel':'')}${btn('useSource','填入原文','flat')}<div class="spacer"></div><span class="sub" id="count"></span></div>
<textarea id="draft" rows="6" class="gap" data-key="draft" placeholder="在此编辑所选版本">${esc(p.drafts[p.chosen])}</textarea><div id="warnings"></div>${p.recommend?.[p.chosen]&&p.base===p.text?'<div class="gap">'+btn('applyMeta','把本版标题、话题、简介填入空白项','flat')+'</div>':''}</div><div class="card" id="trial">${trialPanel()}</div>`}
function talent(k){
 const v=k==='voice'
 return `<div class="card"><h3>${ok(k)?(v?'已选好声音样本':'已选好人物录像'):(v?'录一段清楚自然的声音':'让镜头看清整张脸')}</h3><p class="gap">${v?'找个安静的房间，用平时说话的语速读 30 秒至 2 分钟，避开音乐和回声。':'正对镜头，光线均匀，脸部无遮挡，周围保持安静。录 1 至 3 分钟，尽量不要转头。'}</p>
 <div class="row gap wrap">${btn('pick-'+k,icon('up')+(v?'选择声音文件':'选择人物视频'))}${btn('rec-'+k,icon(v?3:4)+(v?'现场录音':'打开摄像头录制'),'primary')}</div>
 <div class="rightsBox"><strong>${v?'声音':'肖像'}授权　${ok(k)?(p.rights[k].inherited?'✓ 已沿用本人素材库的授权':'✓ 已确认'):'待确认'}</strong>
 ${p[k]?check(k,v?'我有权使用这份声音进行声音克隆':'我有权使用这份肖像制作数字人'):'<label class="check"><input type="checkbox" disabled>'+ (v?'请先载入 30 秒至 2 分钟的声音样本，再勾选声音授权。':'请先载入 1 至 3 分钟的人物视频，再勾选肖像授权。')+'</label>'}</div>
 <div id="capture"></div><div id="error">${message?note(message):''}</div>${preview(k)}
 <p class="gap">${p.rights[k]?.inherited?'取消勾选只停用本项目。要停止所有沿用，请在原项目撤回授权。':'确认后另存本机副本，新项目自动沿用。撤回原授权会同时停用沿用的项目。'}</p></div>
 ${v?'<div class="card"><h3>按当前草稿配音</h3>'+cloneBar()+'<div id="trial">'+trialPanel()+'</div></div>':''}`
}
function sourceMeta(kind){
 const m=kind==='music'?p.musicMeta:p.coverMeta
 if(!m)return ''
 if(kind==='music')return '<div class="sourceMeta"><strong>自动检索配乐 · '+esc(m.title)+'</strong><p>'+esc(m.artist)+' · '+esc(m.licenseName)+' · '+Number(m.duration||0).toFixed(1)+' 秒</p><p>'+esc(m.attribution)+'</p><p>来源：'+esc(m.source||'Internet Archive')+' · 请核对作者、许可与署名要求后手动确认。</p></div>'
 return '<div class="sourceMeta"><strong>自动制作封面 · '+esc(m.width||1080)+' × '+esc(m.height||1920)+'</strong><p>画面：'+esc(m.source||'授权人物录像')+' · 主标题：'+esc(m.headline||'')+'</p></div>'
}
function pack(){
 const disabled=task?'disabled':''
 const info=p.autoInfo
 const previous=info?`<p class="sub">上次生成：${esc(info.engine||'当前模型')} · 封面“${esc(info.coverHeadline||'')}”</p>`:''
 return `<div class="card autoPack"><div class="row wrap"><h3>AI 自动准备发布素材</h3><span class="sub">${esc(engineName())}</span></div>
 <p>根据当前选中的定稿自动生成标题、话题、简介、封面文案和配乐检索词；联网检索许可配乐，并用授权人物画面制作封面。不会代替你勾选授权。</p>
 <div class="row wrap gap">${btn('autoPack','一键自动准备','primary '+disabled)}${btn('autoMeta','生成标题、话题、简介','gap '+disabled)}${btn('autoMusic','联网找配乐','gap '+disabled)}${btn('autoCover','制作封面','gap '+disabled)}</div>
 ${previous}<div id="packStatus" class="notice" ${task==='publish'?'':'hidden'}>${task==='publish'?esc(message||'正在处理自动素材…'):''}</div>${progressBox()}</div>
 <div class="grid"><div class="card"><div class="row wrap"><h3>背景音乐</h3><div class="spacer"></div>${btn('pick-music','手动选择','flat')}</div>${preview('music')}${p.music?btn('remove-music','不用音乐','flat'):''}${sourceMeta('music')}<label for="musicQuery" class="field">自动配乐检索词</label><input id="musicQuery" data-key="musicQuery" value="${esc(p.musicQuery||'')}" placeholder="例如 gentle warm piano instrumental"><label for="volume" class="field">音乐音量 <span id="vol">${p.volume}%</span></label><input type="range" min="0" max="100" value="${p.volume}" id="volume" data-key="volume"></div><div class="card"><div class="row wrap"><h3>视频封面</h3><div class="spacer"></div>${btn('pick-cover','手动选择','flat')}</div>${preview('cover')}${p.cover?btn('remove-cover','取消选择','flat'):''}${sourceMeta('cover')}</div></div>
 <div id="error">${message?note(message,/^(已|自动|完成)/.test(message)):''}</div><div class="card">${field('title','视频标题')}${field('topics','话题','#口播 #知识分享')}${field('intro','简介','简要说说这期讲什么',true)}</div>`
}
const maxLip={lipGrid:'256',lipFps:'60',lipEdge:'7680',lipDevice:'auto',lipPreset112:true}
const clips=previewBrowser()
async function checkHey(){
 const status=$('#heyStatus')
 if(!status)return
 status.textContent='正在检查本机 Duix-Avatar 服务…'
 const r=await api.heyCheck().catch(()=>({}))
 if(!status.isConnected)return
 status.textContent=r.ready?'本机接口和目录可用，实际生成效果待验证。':r.online?'接口已响应，缺少 D 盘官方共享目录。':'未检测到本机服务。官方部署需要 NVIDIA 显卡，可使用离线评测包。'
 status.classList.toggle('good',!!r.ready)
 document.querySelectorAll('[data-direct-hey]').forEach(el=>el.disabled=!r.ready)
}
function heyControls(ready){
 const duration=ready?Number(p.trials[p.chosen].seconds):0
 const direct=(key,title)=>'<button data-a="movie-'+key+'" data-direct-hey disabled>'+title+'</button>'
 return '<div class="heyBox"><div class="row wrap"><h3>HeyGem 数字人</h3><span class="sub">Duix-Avatar · 独立评测</span><div class="spacer"></div>'+btn('checkHey','重新检测','flat')+'</div>'+
 '<p>使用原视频和第 3 步的本机配音生成整段画面。每次生成单独保存，不替换原方案或旧片。</p>'+
 '<div role="status" class="notice" id="heyStatus">正在检查本机服务…</div>'+
 (ready?'<div class="row wrap gap"><strong>本机服务</strong>'+(duration>10?direct('hey10','试前 10 秒'):'')+direct('heyFull','生成整稿 · '+duration.toFixed(2)+' 秒')+'</div>':
 note('制作新评测包前，请在第 3 步生成克隆配音。'))+
 '<div class="row wrap gap"><strong>离线评测</strong>'+(ready&&duration>10?btn('movie-heyPack10','打包前 10 秒','primary'):'')+(ready?btn('movie-heyPackFull','打包整稿'):'')+btn('movie-heyImport','取回成片')+btn('heyFolder','打开评测包目录','flat')+'</div>'+
 '<p class="sub">将整个任务包带到已部署官方服务的 Windows 电脑，运行 Run-HeyGem.cmd。把同名 MP4 和 JSON 带回，点击「取回成片」选择 MP4。工坊不会自动上传。</p>'+
 '<div id="heyReceipt" role="status"></div>'+progressBox()+'<div id="lipError" role="alert"></div></div>'
}
function lipPanel(){
 const ready=validTrial()&&p.trials[p.chosen].cloned
 const route=p.heyMode?'hey':['local','cloud','original'].includes(p.lipRoute)?p.lipRoute:'hybrid'
 const mode=(id,title)=>btn('route-'+id,title,route===id?'sel':'')
 const top='<section class="lip"><div class="row"><h3>生成方案与试片</h3><div class="spacer"></div>'+btn('shelf','查看全部试片','flat')+'</div>'+
  '<div class="choice gap routeChoices">'+mode('local','本地口型')+mode('hybrid','组合 · 本地与云端')+mode('cloud','云端口型')+mode('hey','HeyGem 数字人')+mode('original','云端原视频对口型')+'</div>'
 if(route==='original'){
  const sec=ready?Number(p.trials[p.chosen].seconds):0
  const button=(action,label,duration)=>btn('movie-'+action,label+' · 约 '+Math.ceil(duration/5)*20+' 积分',action==='original10'?'':'primary')
  const controls=sec>1?(sec>10?button('original10','试前 10 秒',10):'')+(sec<=300?button('originalFull','整稿 '+sec.toFixed(2)+' 秒',sec):'整稿超过 300 秒，请分段。'):'请先在第 3 步生成超过 1 秒的克隆配音。'
  return top+'<div class="heyBox"><h3>原视频对口型 · Vidu</h3><p>沿用原录像的手势、眼神和身体动作，按当前本机配音调整嘴型。截取录像开头与配音等长的一段，去掉原声。录像太短时停止，不循环播放。</p>'+
    '<p class="sub">通过 Cloudflare 临时链接供 Vidu 读取。每 5 秒 20 积分，按整档预估，提交前确认。重播已保存的试片免费。</p>'+
    '<div class="row gap wrap">'+controls+'</div>'+progressBox()+'<div id="lipError" role="alert"></div></div>'+
    '<div id="lipResults" data-route="original" aria-live="polite">正在读取原视频对口型试片…</div><p class="sub">原始试片仍作为个人评测记录保留。整稿生成后，第 7 步会把 Vidu 原始返回画面与当前授权配音、字幕、配乐和封面重新合成为成片预览，不覆盖这条试片。</p></section>'
 }
 if(route==='hey')return top+heyControls(ready)+'<div id="lipResults" data-route="hey" aria-live="polite">正在读取评测片…</div><p class="sub">仅供个人非商业评测，不写入第 7 步发布包。</p></section>'
 if(!ready)return top+'<p class="gap">对口型需先用第 3 步的本人声音生成配音。</p></section>'
 const field=(key,label,options)=>'<label>'+label+'<select id="'+key+'" data-key="'+key+'">'+options.map(([id,title])=>'<option value="'+id+'" '+(p[key]===id?'selected':'')+'>'+title+'</option>').join('')+'</select></label>'
 const duration=Number(p.trials[p.chosen].seconds)
 const short=Math.min(5,duration)
 const price=s=>'约 ¥'+(Math.ceil(s)*.03).toFixed(2)
 const local=route==='cloud'?'':'<h3 class="gap">本机口型</h3>'+btn('maxLip','一键最高画质','gap')+'<div class="row gap wrap">'+
 field('lipGrid','驱动分辨率',[['256','256 × 256 · 模型上限'],['96','96 × 96 兼容']])+
 field('lipFps','每秒帧数',[['60','60 帧 · 最高'],['30','30 帧'],['25','25 帧 · 省算力']])+
 field('lipEdge','预览长边上限',[['7680','7680 · 8K 上限'],['3840','3840 · 4K'],['1920','1920 · 全高清']])+
 field('lipDevice','计算设备',[['auto','自动 · 优先显卡'],['cpu','仅 CPU']])+'</div><p>修改后需重新生成。256 档使用无损中间片，需更多临时空间。预览不放大原片。4K、8K 仅保留画面细节，口型驱动最高 256 × 256，制作更慢，建议先试短稿。低帧率素材升到 60 帧会重复部分原画。卡顿时可选兼容档和 25 帧。</p>'+btn('movie-lip','生成本机预览','primary gap')
 const cloud=route==='local'?'':'<h3 class="gap">云端口型 · Vidu S3</h3><p>上传一张正脸图和合成配音，动作由云端生成。每次提交前确认上传与费用，按 0.03 元/秒向上取整秒估算，以实际账单为准。</p><div class="row gap wrap">'+(short>=1?btn('movie-cloud5',(duration>5?'试前 5 秒':'试整段')+' · '+price(short)):'请先生成至少 1 秒配音。')+(duration>5&&duration<=300?btn('movie-cloudFull','整稿 · '+price(duration)):duration>300?'整稿超过 300 秒，请分段。':'')+'</div>'
 const help={local:'配音和口型均由本机生成。',hybrid:'两种画面可分别生成、并排查看。共用本机配音，切换方案不会提交任务。',cloud:'Vidu S3 生成画面，结果下载到本机。配音仍用本机声音，未接入云端配音。'}
 return top+
  '<p>'+help[route]+'</p><div id="lipResults" data-route="'+route+'" aria-live="polite">正在读取本机试片…</div>'+
  '<p class="sub">播放已保存的试片不会收费。仅供个人非商业试看，第 7 步导出保留原口型。</p>'+
  '<div class="generateLip">'+local+cloud+progressBox()+'<div id="lipError" role="alert"></div></div></section>'
}
function compose(){
 return '<div class="card"><h3>检查画面和配音</h3><p class="gap">人物原声将静音。下方每句字幕可以改字，改读音请回第 2 步改稿，再到第 3 步配音。</p>'+note('声音和肖像均已授权。第 7 步会优先接入当前配音匹配的云端原视频整稿，再用当前配音、字幕、配乐和封面重新合成；原始试片保留。',true)+
 lipPanel()+(validTrial()?'<div class="gap" id="trial"><h3>当前草稿的本机配音与字幕</h3>'+trialPanel()+'</div>':note('还没有可用配音。')+btn('go3','去生成配音','primary gap'))+'<div id="error"></div></div>'
}
function previewKey(){return JSON.stringify([p.id,p.platform,p.text,p.base,p.chosen,p.drafts[p.chosen],p.trials?.[p.chosen],p.rights,p.voice,p.avatar,p.music,p.volume,p.cover,!!p.landscape,p.title,p.topics,p.intro])}
function planItem(label,value,detail,state=''){return '<div class="planItem '+state+'"><strong>'+label+'</strong><b>'+value+'</b><span>'+detail+'</span></div>'}
function composition(){
 const t=p.trials?.[p.chosen],actual=p.preview?.visual?.source==='original'&&p.preview?.snapshot===previewKey()
 const found=actual||!!visualChoice
 const visual=actual?planItem('画面','云端原视频对口型整稿 · 已用于当前预览','Vidu 原始返回画面 · 当前 '+(p.chosen?'B':'A')+' 稿整段 · 保留原录像眼神、表情、手势和身体动作','good'):
  visualChoice?planItem('画面','云端原视频对口型整稿 · 已匹配','Vidu · 当前 '+(p.chosen?'B':'A')+' 稿 · '+Number(visualChoice.seconds).toFixed(2)+' 秒 · 生成预览时自动接入','good'):
  p.lipRoute==='original'?planItem('画面','尚未找到匹配的云端原视频整稿','请先到第 5 步生成当前配音的整稿；不会拿原录像假装已对口型','warn'):
  planItem('画面','原录像画面 · 未接入口型','会明确标注未对口型；需要眼神、手势和身体动作配合请先生成云端原视频整稿','warn')
 const voice=t?.cloned?planItem('配音','本人授权声音 · 本机合成',(p.chosen?'B':'A')+' 稿 · '+t.seconds.toFixed(2)+' 秒 · '+t.segments.length+' 句 · '+esc(voiceModes[t.voiceMode]||voiceModes.legacy),'good'):
  planItem('配音','未找到当前稿的克隆配音','请先回到第 3 步生成','warn')
 const music=p.music?planItem('配乐',ok('music')?'已授权 · 准备混音':'已选择 · 等待授权',esc(p.musicMeta?.title||p.music.name)+' · '+esc(p.musicMeta?.licenseName||'许可待核对')+' · 音量 '+esc(p.volume)+'%',ok('music')?'good':'warn'):
  planItem('配乐','不启用背景音乐','成片只保留当前授权配音')
 const cover=p.cover?planItem('封面',ok('cover')?'已授权 · 随成片导出':'已选择 · 等待授权',esc(p.cover.name),ok('cover')?'good':'warn'):
  planItem('封面','自动从授权画面取帧','生成预览时同步制作标题封面')
 const labels=[['文案',ok('text')],['声音',ok('voice')],['肖像',ok('avatar')],...(p.music?[['音乐',ok('music')]]:[]),...(p.cover?[['封面',ok('cover')]]:[])];
 const right=planItem('授权',labels.every(x=>x[1])?'已逐项确认':'仍有项目待确认',labels.map(([name,yes])=>'<span class="'+(yes?'ok':'missing')+'">'+name+(yes?' ✓':' 待确认')+'</span>').join(' '),labels.every(x=>x[1])?'good':'warn')
 return '<div class="card composePlan" id="visualPlan"><div class="row wrap"><h3>本次成片组成</h3><div class="spacer"></div><span class="sub">'+((found?'已找到最佳口型画面':'核对画面、配音、字幕、配乐和授权'))+'</span></div>'+
  '<div class="planList">'+visual+voice+planItem('字幕',t?'烧录 '+t.segments.length+' 句并导出 SRT':'等待生成配音','字幕时间和文字以当前草稿为准','')+music+cover+right+'</div>'+
  '<p class="sub">成片会用当前授权配音重新合成音轨，不使用 Vidu 返回文件自带的音轨；不自动替换旧试片，也不会代你点平台发布。</p></div>'
}
async function loadVisualChoice(){
 if(page!==7||!p)return
 const key=p.id+'|'+previewKey()+'|'+(p.lipRoute||'')
 if(visualKey===key&&visualChecked)return
 visualKey=key;visualChoice=null;visualChecked=false
 try{
  const all=await api.shelf(),t=p.trials?.[p.chosen]
  if(!p||page!==7||visualKey!==key)return
  visualChoice=all.find(x=>x.project===p.id&&x.source==='original'&&x.scope==='full'&&x.sameAudio&&x.draft===p.chosen&&Math.abs(Number(x.seconds)-Number(t?.seconds))<.02&&x.mode===(t?.voiceMode))||null
 }catch{visualChoice=null}
 if(!p||page!==7||visualKey!==key)return
 visualChecked=true
 const box=$('#visualPlan')
 if(box&&!task&&!p.preview?.visual)box.outerHTML=composition()
 if(visualChoice&&p.preview&&p.preview.visual?.source!=='original'&&!task){render();return}
}
function publish(){
 const v=p.preview,mustVisual=p.lipRoute==='original'||!!visualChoice
 const staleVisual=!!v&&mustVisual&&v.visual?.source!=='original'
 const ready=v&&!staleVisual&&!v.previewOnly&&v.snapshot===previewKey()&&validTrial()&&ok('voice')&&ok('avatar')
 const visualReady=v?.visual?.source==='original'
 const previewLabel=ready?'重新制作'+(visualReady?'成片预览':'试片预览'):(p.lipRoute==='original'?'生成成片预览':'生成试片预览')
 return '<div class="card"><div class="choice">'+btn('portrait','竖屏　1080 × 1920',p.landscape?'':'sel')+btn('landscape','横屏　1920 × 1080',p.landscape?'sel':'')+'</div>'+
 composition()+
 (ready&&visualReady?note('当前成片已接入云端原视频对口型整稿，并重新使用当前授权配音、字幕、配乐和封面。请完整播放核对嘴型、眼神、手势和身体动作。',true):
  ready?note('当前预览使用原录像画面并明确标注未对口型。请重新制作成片预览。'):'')+
  (ready?'<div class="screen"><video controls preload="metadata" id="film" src="material://'+esc(v.token)+'/asset"></video><div><h3>封面 · '+v.seconds.toFixed(1)+' 秒</h3><img class="preview" alt="导出封面" src="material://'+esc(v.coverToken)+'/asset"></div></div>':v?note(staleVisual?'当前预览仍是原录像画面，不是云端原视频口型成片。请重新制作成片预览。':'内容已改动，请重新制作预览。'):'')+
  '<div class="row wrap gap">'+btn('movie-preview',previewLabel,ready?'':'primary')+(ready?btn('movie-export','导出 MP4 和发布包','primary')+(v.folder?btn('movie-open','打开发布包'):''):'')+'</div>'+progressBox()+'<div id="error"></div>'+(ready&&v.folder?note('已导出到 '+v.folder,true):'')+'</div>'+
 '<div class="card"><h3>'+esc(p.platform)+' · 发布信息</h3><p class="gap" style="white-space:pre-wrap;overflow-wrap:anywhere">'+(esc(info())||'请在第 6 步补全标题、话题和简介。')+'</p><div class="row wrap gap">'+btn('copy','复制发布信息')+btn('movie-platform','打开'+esc(p.platform)+'发布页')+'<p>手动选择文件，由你确认发布。</p></div></div>'
}
async function makeMovie(action,b){
 const original=action==='original10'||action==='originalFull'
 const cloud=original||action==='cloud5'||action==='cloudFull'
 const digital=action.startsWith('hey')
 const lip=digital||cloud||action==='lip'||action==='lipCPU'
 if(!canOpen(lip?5:7)||!save())return
 if(action==='preview'&&!validTrial())return fail('请先到第 3 步为当前稿配音。')
 task=action;b.disabled=true
 if(lip&&$('#lipError'))$('#lipError').innerHTML=''
 if(digital)showJob(action==='heyImport'?'请选择评测包返回的视频…':'正在核对授权与评测素材…')
 else if(original)showJob('正在核对录像与配音时长…')
 else if(lip)showJob(cloud?'正在本机选图，需确认上传和费用…':'正在查找清楚的正脸片段…')
  if(action==='preview'||action==='export')showJob(action==='preview'?(visualChoice?'正在合成云端原视频口型画面、当前配音、字幕和配乐…':'正在检查授权和素材…'):'正在打包…')
 let r
 try{r=await api.movie(p.id,action)}finally{b.disabled=false;task=false;showJob('')}
 if(r.error){
  fail(r.error)
  if(lip&&$('#lipError')){$('#lipError').innerHTML=note(r.error);$('#lipError').scrollIntoView({block:'nearest'});$('#error').innerHTML=''}
  return
 }
 if(r.aborted)return
 if(r.bundle){
  save('HeyGem · 创建离线评测包 '+r.bundle.split(/[\\/]/).pop())
  const receipt=$('#heyReceipt')
  receipt.innerHTML=note('已创建独立评测包，尚未生成影片。'+r.bundle,true)
  receipt.scrollIntoView({block:'nearest'})
  return
 }
  if(lip&&!digital&&r.previewOnly)p.lipPreview=r
 if(action==='preview')p.preview=r
 if(action==='export')p.preview.folder=r.folder
  message='';save(({original10:'完成云端原视频对口型短片',originalFull:'完成云端原视频对口型整稿',hey10:'HeyGem · 生成短片',heyFull:'HeyGem · 生成整稿',heyImport:'HeyGem · 取回评测片',cloud5:'完成 Vidu 短片',cloudFull:'完成 Vidu 整稿',lip:'完成个人对口型预览',lipCPU:'处理器完成个人对口型预览',preview:r.visual?.source==='original'?'生成成片预览，已接入口型画面、当前配音、字幕、配乐和封面':'生成试片预览，已烧录字幕，未对口型',export:'导出 MP4 和发布包 · '+(r.folder||''),open:'打开发布包',platform:'打开发布页，需本人确认'})[action]);render()
 if(lip){$('.lip')?.scrollIntoView({block:'start'});toast((original?'云端原视频对口型':digital?'HeyGem 评测片':cloud?'Vidu S3 云端口型':'本机口型')+'已保存到「我的试片」')}
 if(action==='export')toast('已导出，点“打开发布包”查看全部文件。')
}
function info(){return [p.title,p.topics,p.intro].filter(Boolean).join('\n')}
function render(){
 $('#reading')?.pause()
 dismiss()
 badge()
 $('nav').innerHTML=titles.map((v,i)=>i?btn('go'+i,icon(i)+v+(i===page?'<i></i>':''),i===page?'on':''):'').join('')
 $('#crumb').textContent=page?p.name+'　/　'+p.platform:'制作工作台'
 $('#saved').textContent=dirty?'保存失败，请检查 D 盘':p?'✓  已保存到本机':'仅在本机保存'
 const sub=['','先选一种取稿方式，核对文字后再继续。','选中要用的草稿，随时都能返回修改。','使用本人的声音，或已获得明确授权的录音。','使用本人出镜或已取得肖像授权的视频。','合成前，先逐项检查素材和授权。','准备好视频的背景音乐、封面和发布信息。','由你确认内容并在平台上发布。']
 main.innerHTML=page?`<article><div class="kicker">第 ${page} 步　/　共 7 步</div><h1>${titles[page]}</h1><p>${sub[page]}</p>${[null,source,rewrite,()=>talent('voice'),()=>talent('avatar'),compose,pack,publish][page]()}<div class="end">${btn(page===1?'library':'back',page===1?'我的项目':'← 上一步')}${page<7?btn('next',titles[page+1]+icon('next'),'primary'):btn('log','查看操作记录')}</div></article>`:start()
 main.scrollTop=0;update()
 if(page===5){clips.load();checkHey()}
 if(page===6&&$('audio'))$('audio').volume=p.volume/100
 if(page===7)loadVisualChoice()
}
function update(){
 if(!page)return
 if($('#count')){
 const s=page===1?p.text:p.drafts[p.chosen],n=s.replace(/[\s\p{P}]/gu,'').length
 $('#count').textContent=`${n} 字  ·  约 ${Math.ceil(n/4)} 秒`
 if($('#warnings')){
 const trial=page===2&&p.trials?.[p.chosen]
 if(trial&&trial.script===s&&trial.source===p.text)$('#count').textContent=n+' 字  ·  试读 '+trial.seconds.toFixed(1)+' 秒'
 const hits=['第一名','全网最低','百分百','绝对','保证有效','根治','包治','最强','稳赚','永久有效','100%'].filter(v=>s.includes(v))
 const target=Number(p.target)*(p.unit==='秒'?4:1)
 $('#warnings').textContent=[hits.length?'建议核对用词「'+hits.join('」「')+'」，仅供参考。':'',target<=0?'请填写大于零的目标长度。':(p.unit==='秒'&&trial&&trial.script===s&&trial.source===p.text)?'':n&&Math.abs(n-target)>target*.1?'和目标长度相差超过 10%，估时按每秒 4 字计算。':'',p.base!==p.text?'原文已经修改，旧草稿仍保留，请重新核对。':''].filter(Boolean).join('\n')
 }
 }
}
async function create(){
 if(locked())return
 task='defaults'
 let defaults
 try{defaults=await api.defaults()}catch{defaults={}}finally{task=false}
 const name=$('#name').value.trim()||'新口播 '+(state.projects.length+1)
 p={...maxLip,id:crypto.randomUUID(),name,platform,tab:0,link:'',text:'',base:'',drafts:['',''],chosen:0,style:'知识讲解',unit:'秒',target:30,volume:12,rights:{},logs:[],previous:[],title:'',topics:'',intro:'',page:1}
 for(const k of ['voice','avatar'])if(defaults[k]){p[k]=defaults[k].media;p.rights[k]=defaults[k].right}
 const used=Object.keys(defaults).map(k=>types[k]).join('和')
 state.projects.unshift(p);state.current=p.id;save('新建项目 · '+platform+(used?' · 已沿用授权'+used:''));go(1)
 if(used)toast('已从本机带入'+used+'，无需重复选择。')
}
function revoke(k){
 const r=p.rights[k];if(!r)return
 if(!r.inherited&&['avatar','voice'].includes(k))for(const q of state.projects){
  const prev=q.rights?.[k]
  if(prev?.originProject===p.id&&prev.originToken===r.key&&prev.at===r.at){delete q.rights[k];q.logs.unshift({at:new Date().toLocaleString('zh-CN'),event:'原项目已撤销'+types[k]+'授权'})}
 }
 if(p.captionResult?.kind===k){delete p.captionResult;$('#captionExport')?.remove()}
 delete p.rights[k];save('撤销授权 · '+types[k])
}
function permit(k,box){
 dismiss()
 if(!token(k)){box.checked=false;fail('请先填写或选择'+types[k]+'。');return}
 if(!box.checked){revoke(k);if(page===3||page===4)render();toast('授权已撤销');return}
 p.rights[k]={key:token(k),at:new Date().toISOString()}
 save('已确认授权 · '+types[k]+(p[k]?.name?' · '+p[k].name:''))
 if($('#error'))$('#error').innerHTML=''
 message=''
 if(page===3||page===4)render()
}
function next(){
 if(page===1){
 if(!ok('text'))return fail('请先填写文案并确认文案使用权。')
 if(!p.drafts.some(s=>s)){p.base=p.text;p.drafts[0]=p.text;p.draftInfo={label:'原文'}}
 save('确认原稿')
 }
 if(page===2){
 if(!ok('text')||!p.drafts[p.chosen].trim())return fail('请先确认原文授权，并填好选中的草稿。')
 if(!(Number(p.target)>0))return fail('目标长度须大于零。')
 const suggested=p.recommend?.[p.chosen]
 if(suggested&&p.base===p.text)for(const key of ['title','topics','intro'])if(!p[key].trim())p[key]=suggested[key]
 p.base=p.text;save('确认草稿 '+(p.chosen?'B':'A'))
 }
 if(page===3&&!ok('voice'))return fail('请先选择声音样本并确认克隆授权。')
 if(page===4&&(!ok('voice')||!ok('avatar')))return fail(missingAvatar())
 if(page===6&&((p.music&&!ok('music'))||(p.cover&&!ok('cover'))))return fail('请确认音乐和封面授权，或取消选择。')
 go(page+1)
}
function setText(s){
 if(p.text&&p.text!==s)p.previous.unshift(p.text)
 revoke('text');p.text=s
}
async function transcribe(mode){
 if(!ok('source'))return fail('请先确认原片使用权。')
 if(task)return
 const prev=p.text,key=p.source.token
 task=true;message='正在用本机识别，请稍候。';render()
 let r
 try{r=await api.transcribe(p.id,key,mode)}finally{task=false}
 if(!ok('source')||p.source.token!==key){message='已撤回，未采用识别结果。';save(message)}
 else if(r.error){message=r.error;save('提取失败 · '+message)}
 else{
 if(prev===p.text){setText(r.text);message='提取完成，请核对下方文案并确认使用权。'}
 else{p.previous.unshift(r.text);message='你正在编辑。新识别的文字已保留在“找回旧稿”。'}
 p.raw=r.text;keepCaptions('source',r);save('本机提取成功 · '+p.source.name)
 }
 render()
}
function place(k,f){
 if(!f)return
 if(f.error)return fail(f.error)
 if(k==='voice'&&(f.seconds<30||f.seconds>120.5))return fail('声音样本需 30 秒至 2 分钟。当前 '+f.seconds.toFixed(1)+' 秒。')
 if(k==='avatar'&&(f.seconds<60||f.seconds>181))return fail('人物视频需 1 至 3 分钟。当前 '+f.seconds.toFixed(1)+' 秒。')
 if(k==='music')delete p.musicMeta
 if(k==='cover')delete p.coverMeta
 revoke(k);p[k]=f;save('已选择'+types[k]+' · '+f.name);message='';render()
}
const autoLabels={meta:'正在用当前模型生成标题、话题、简介、封面文案和配乐检索词…',music:'正在检索许可配乐、下载并校验音频…',cover:'正在从授权录像选帧并制作自动封面…'}
const autoDone={meta:'已生成标题、话题、简介、封面文案和配乐检索词',music:'已联网找到并保存许可配乐，请核对来源后手动确认授权',cover:'已制作自动封面，请查看画面后手动确认授权'}
let autoCancel=false
function packStatus(text,good=false){
 const box=$('#packStatus')
 if(!box)return
 box.hidden=!text;box.textContent=text;box.className='notice'+(good?' good':'')
}
function keepOldMeta(next){
 const old={title:p.title,topics:p.topics,intro:p.intro,at:new Date().toISOString()}
 if([old.title,old.topics,old.intro].some(Boolean)&&[old.title,old.topics,old.intro].join('\n')!==[next.title,next.topics,next.intro].join('\n')){
  p.metaHistory??=[]
  p.metaHistory.unshift(old);p.metaHistory=p.metaHistory.slice(0,10)
 }
}
async function autoMaterials(kind){
 if(task)return toast('请等待当前任务完成，或先取消。')
 if(!ok('text')||!p.drafts?.[p.chosen]?.trim())return fail('请先确认原文授权，并为当前稿选好要发布的版本。')
 if(!save())return
 autoCancel=false;task='publish'
 const kinds=kind==='autoPack'?['meta','music','cover']:kind==='autoMeta'?['meta']:kind==='autoMusic'?['music']:['cover']
 let last='',errors=[],stopped=false
 try{
  for(const item of kinds){
   if(autoCancel){stopped=true;break}
   const status=autoLabels[item]
   showJob(status);packStatus(status)
   const data=item==='music'?{query:p.musicQuery||p.autoInfo?.musicQuery||''}:{}
   const r=await api.publish(p.id,item,data).catch(()=>({ok:false,message:'本机素材任务没有完成，请重试。'}))
   if(!r.ok){
    errors.push(r.message||'这一步没有完成，请重试。')
    if(autoCancel||/取消|未发送/.test(r.message||'')){stopped=true;break}
    continue
   }
   if(item==='meta'){
    keepOldMeta(r.data)
    p.autoInfo={...r.data,at:new Date().toISOString()}
    p.title=r.data.title;p.topics=r.data.topics;p.intro=r.data.intro;p.musicQuery=r.data.musicQuery
   }else if(item==='music'){
    revoke('music');p.music=r.media;p.musicMeta=r.meta
   }else{
    revoke('cover');p.cover=r.media;p.coverMeta=r.meta
   }
   last=autoDone[item]
   save('自动发布素材 · '+autoDone[item])
   render()
   if(!autoCancel){showJob(status);packStatus(status)}
  }
 }catch{
  errors.push('自动准备中断，已完成的结果仍保留。')
 }finally{
  task=false;showJob('')
 }
 if(stopped&&!errors.length)errors.push('已取消本次素材任务。')
 message=errors.length?(last?last+'；'+errors.join('；'):errors.join('；')):(last||'没有可处理的素材。')
 if(last)save('自动发布素材 · '+(errors.length?'部分完成':'完成'))
 render()
 toast(errors.length?(last?'已完成部分自动素材，另有未完成项。':'自动素材生成未完成，请查看原因。'):'自动素材已准备，请核对内容并手动确认授权。')
}
async function record(k){
 if(locked())return
 requesting=true
 const video=k==='avatar',max=video?180:120,min=video?60:30
 let stream
 try{
 stream=await navigator.mediaDevices.getUserMedia({video:video?{width:{ideal:1280},height:{ideal:720}}:false,audio:true})
 const r=new MediaRecorder(stream,{mimeType:video?'video/webm;codecs=vp8,opus':'audio/webm;codecs=opus',videoBitsPerSecond:3200000})
 const pieces=[]
 recording=r;$('#capture').innerHTML=`${video?'<video id="cam" autoplay muted></video>':''}<div class="row gap"><span id="seconds">准备录制</span><button class="dangerbutton" disabled data-a="stop">停止并保留</button>${btn('cancel','放弃录制')}</div>`
 if(video)$('#cam').srcObject=stream
 r.ondataavailable=e=>pieces.push(e.data)
 r.onstop=async()=>{
 clearInterval(r.timer);stream.getTracks().forEach(t=>t.stop())
 try{
 if(r.abort){toast('已放弃本次录制');return}
 if(performance.now()-r.t0<min*1000){fail('录制过短，请至少录 '+min+' 秒。');return}
 const buffer=await new Blob(pieces).arrayBuffer()
 place(k,await api.record(k,new Uint8Array(buffer),Math.min(max,(performance.now()-r.t0)/1000)))
 }catch{fail('录制保存失败，请检查本机空间。')}
 finally{recording=null;render()}
 }
 r.start(500);r.t0=performance.now()
 r.timer=setInterval(()=>{const t=Math.floor((performance.now()-r.t0)/1000);$('#seconds').textContent='录制 '+t+' 秒'+(t<min?' · 还需 '+(min-t)+' 秒':' · 可以保存');$('[data-a=stop]').disabled=t<min;if(t>=max&&r.state==='recording')r.stop()},250)
 }catch{stream?.getTracks().forEach(t=>t.stop());recording=null;fail('无法开始录制，请检查设备是否被占用、是否允许访问。也可直接选择文件。')}
 finally{requesting=false}
}
function library(){modal('我的项目',state.projects.map((x,i)=>btn('open'+i,`${esc(x.name)}<p>${x.platform}　·　${titles[x.page]}　·　${esc(x.changed)}</p>`,'entry')).join('')||'<p class="gap">还没有项目。点左上角“新建项目”开始。</p>')}
let proposal
async function teamBoard(){
 const rows=await api.team()
 if(dlg.open)dlg.close()
 modal('团队进度',`<p class="gap">来自共享进度表，只有 Codex 复验后才标为通过。</p>`+rows.map(r=>`<div class="event"><div class="row"><strong>${esc(r.who)} · ${esc(r.id)}</strong><div class="spacer"></div><strong>${esc(r.status)}</strong></div><p>${esc(r.role)}　${esc(r.task)}</p><p style="overflow-wrap:anywhere">${esc(r.session)}</p><p>${r.previous?'上次记录　'+esc(r.previous):''}</p><div class="gap">${esc(r.detail||'派单文件已准备好，还没有收到签收记录。')}</div></div>`).join('')+(rows.length?'':note('暂时读不到共享文件，请检查 D 盘。'))+btn('team','重新读取','primary gap'))
}
async function request(action){
 if(!save())return
 const id=p.id,input=JSON.stringify([p.text,p.style,p.target,p.unit,p.link,p.platform])
 let r
 const linkButton=action==='link'&&$('[data-a=extract]')
 if(linkButton){task=true;linkButton.disabled=true;linkButton.textContent='正在读取…';$('#error').innerHTML=note('正在检查公开字幕。读取视频并识别可能需要几分钟。',true)}
 if(action==='rewrite'){
  task='rewrite'
  $('[data-a=rewrite]').disabled=true
  $('#error').innerHTML=note(engineName()+' 正在生成两版，请稍候。',true)+btn('cancelRewrite','取消改写','flat')
 }
 try{r=await api.relay(id,action)}
 finally{if(action==='rewrite'){task=false;$('[data-a=rewrite]').disabled=false;$('#error').innerHTML=''}if(linkButton){task=false;linkButton.disabled=false;linkButton.textContent='提取文案';$('#error').innerHTML=''}}
 if(id!==p.id||input!==JSON.stringify([p.text,p.style,p.target,p.unit,p.link,p.platform]))return toast('输入有变化，请重新操作。')
 if(action==='link'){
  if(!p.link.trim())return fail('请先粘贴链接，或上传视频、手动粘贴文案。')
  if(!ok('link'))return fail('请先确认这条公开链接的内容使用权。')
  if(r.ok&&r.data?.text){
   p.platform=r.data.platform;p.originalUrl=r.data.url;setText(r.data.text);keepCaptions('link',r.data)
   message='提取完成 · '+r.data.source+'。请核对文案并确认使用权。'
   save(message);return render()
  }
  if(r.code==='NO_TRANSCRIPT'){
   p.platform=r.data.platform;p.originalUrl=r.data.url;save('识别到'+p.platform+'链接');render()
   return fail('已识别'+p.platform+'链接。'+r.message+'未能核实画面字幕。可在“本地视频提取”中识别画面或按人声生成字幕。')
  }
  return fail((r.message||'未识别链接，请重新粘贴。')+'也可上传视频或手动粘贴文案。')
 }
 if(!ok('text')||!r.ok)return fail(r.message||'请重新确认原文授权。')
 proposal={action,id,original:p.text,...r.data}
 if(action==='clean'){
  if(p.text===r.data.text)return toast('当前文案无需整理。')
  return modal('核对整理后的文案',`${r.data.warning?note(r.data.warning):''}<div class="event" style="white-space:pre-wrap">${esc(r.data.text)}</div><p>采用后保留旧稿，并需重新确认新文案的使用权。</p>${btn('useClean','采用整理稿','primary gap')}`)
 }
 modal('两版改写草稿',`<p>${esc(r.data.engine||'规则整理 · 无模型')}${r.data.cleaned?' · 已整理字幕片段':''}。请核对事实与时长。</p>`+r.data.variants.map((v,i)=>`<div class="event"><h3>${i?'B':'A'} · ${esc(v.title)}</h3><div class="sub">${v.chars} 字 · 约 ${v.estimatedSeconds} 秒</div><div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(v.text)}</div><p>${esc(v.topics.join(' '))}</p><p>${esc(v.intro)}</p>${[v.note,...v.warnings.map(x=>x.message)].filter(Boolean).map(s=>note(s)).join('')}</div>`).join('')+`<div class="adopt"><p class="gap">旧稿可从“历史草稿”找回，发布信息不会被替换。</p>`+btn('usePair','采用两版，继续编辑','primary wide')+'</div>')
}
function applyProposal(a){
 if(!proposal||proposal.id!==p.id||proposal.original!==p.text||!ok('text'))return toast('原稿已变化，请重新生成。')
 dlg.close()
 if(a==='useClean'){setText(proposal.text);message='整理完成，请重新确认文案授权。';save('采用整理稿，已保留旧稿')}
 else{
  archivePair()
  p.draftInfo={style:p.style,at:Date.now(),engine:proposal.engine||'规则整理'}
  p.drafts=proposal.variants.map(v=>v.text)
  p.recommend=proposal.variants.map(v=>({title:v.title,topics:v.topics.join(' '),intro:v.intro}))
  p.base=p.text;p.chosen=0;message='';save('采用两版离线草稿')
 }
 proposal=null;render()
}
function archivePair(){
 p.history??=[]
 if(!p.drafts.some(s=>s.trim()))return
 const info=p.draftInfo||{label:'手动编辑'}
 const draftInfo=info.label==='原文'&&p.drafts.some(t=>t&&t!==p.base)?{label:'手动编辑'}:info
 p.history.unshift({drafts:[...p.drafts],chosen:p.chosen,base:p.base,recommend:p.recommend,draftInfo,savedAt:Date.now()})
}
function showHistory(){
 const cards=p.history.map((h,i)=>{
  const info=h.draftInfo||{},when=info.at||h.savedAt
  const time=when?(info.at?'采用于 ':'存于 ')+new Date(when).toLocaleString('zh-CN',{hour12:false}):''
  const versions=h.drafts.map((text,k)=>{
   if(!text?.trim())return ''
   const letter=k?'B':'A',n=text.replace(/[\s\p{P}]/gu,'').length
   const selected=h.chosen===k
   const action=selected?'returnPair'+i:'choosePair'+i+'-'+k
   return '<section class="variant"><div class="row"><strong>'+letter+' 稿</strong>'+(selected?'<span class="lastChoice">当时选中</span>':'')+'<div class="spacer"></div><small>'+n+' 字</small></div><div class="draftCopy">'+esc(text)+'</div><div class="row">'+btn('expandDraft','展开全文','flat moreDraft')+'<div class="spacer"></div>'+btn(action,'恢复 '+letter+' 稿','restoreDraft')+'</div></section>'
  }).join('')
  return '<section class="pastGroup"><div class="row wrap"><h3>'+esc(info.style||info.label||'旧稿 · 风格未记录')+'</h3><small>第 '+(p.history.length-i)+' 组</small><div class="spacer"></div><small>'+esc(time)+'</small></div><div class="variants">'+versions+'</div></section>'
 }).join('')
 modal('历史草稿','<div class="pastList"><p>最近保存的排在前面。恢复时会取回同组草稿，并选中你点击的版本。当前草稿会自动保留。</p>'+cards+'</div>')
 dlg.scrollTop=0
 dlg.querySelectorAll('.draftCopy').forEach(el=>{if(el.scrollHeight<=el.clientHeight+1)el.nextElementSibling.querySelector('.moreDraft').hidden=true})
}
function restorePair(index,choice){
 const old=p.history[index],chosen=choice??old?.chosen
 if(!old?.drafts[chosen]?.trim())return
 archivePair()
 Object.assign(p,{drafts:[...old.drafts],chosen,base:old.base,recommend:old.recommend,draftInfo:old.draftInfo})
 if(old.draftInfo?.style)p.style=old.draftInfo.style
 dlg.close()
 const label=(old.draftInfo?.style||old.draftInfo?.label||'历史草稿')+' · '+(chosen?'B':'A')+' 稿'
 if(save('已恢复 '+label)){render();toast('已恢复 '+label)}else render()
}
function missingAvatar(){
 if(!p.avatar)return '尚未载入人物视频。请先上传 1 至 3 分钟的视频，或录满 60 秒再停止。'
 if(!ok('avatar'))return '请勾选本页的肖像授权。'
 return '请返回第 3 步，选择声音样本并确认声音授权。'
}

dlg.addEventListener('close',()=>$('#shelfFilm')?.pause())
async function act(a,b){
 if(a==='cancelRewrite'&&task==='rewrite')return api.relay(p.id,'cancelRewrite')
 if(a==='runtimeSettings'&&!locked())return runtimeSettings()
 if(['saveRuntime','saveViduKey','clearViduKey'].includes(a))return saveRuntime(a)
 if(a==='settings110'&&!locked())return modelSettings()
 if(['newProvider','copyProvider','listModels','probeModel','saveEngine'].includes(a))return configureModel(a)
 if(['autoPack','autoMeta','autoMusic','autoCover'].includes(a))return autoMaterials(a)
 if(a==='review'&&!locked()){
  $('#shelfFilm')?.pause()
  if(await api.review())dlg.close()
  else toast('这台电脑还没有本轮的对照样片。')
  return
 }
 if(a==='shelf'&&!locked())return clips.shelf()
 if(a.startsWith('filter-')&&!locked())return clips.shelf(a.slice(7))
 if(a.startsWith('watch-'))return clips.pick(a.slice(6),true)
 if(a==='stopJob'){
  if(task==='publish'){
   autoCancel=true
   const r=await api.publish(p.id,'cancel')
   if(r?.error)toast(r.error)
   return
  }
  const r=task==='clone'?await api.trial(p.id,'cancel'):await api.movie(p.id,'cancel')
  if(r?.error)toast(r.error);return
 }
 if(a==='team'&&!locked())return teamBoard()
 if(a==='useClean'||a==='usePair')return applyProposal(a)
 if(a==='past'&&!locked())return showHistory()
 if(a==='expandDraft'){
  const expanded=b.closest('.variant').classList.toggle('expanded')
  b.textContent=expanded?'收起全文':'展开全文'
  return
 }
 if(a.startsWith('choosePair'))return restorePair(...a.slice(10).split('-').map(Number))
 if(a.startsWith('returnPair'))return restorePair(Number(a.slice(10)))
 if(a==='applyMeta'){
  const item=p.recommend[p.chosen];let count=0
  for(const k of ['title','topics','intro'])if(!p[k].trim()){p[k]=item[k];count++}
  save('发布信息补全 '+count+' 项');return toast(count?'已填入 '+count+' 项，到第 6 步查看。':'已有发布信息，已保留。')
 }
 if(a==='sound'){state.sound=!state.sound;badge();save();return}
 if(a==='close')return dlg.close()
 if(a==='log')return modal('操作记录',p?.logs.map(l=>`<div class="event"><p>${esc(l.at)}</p>${esc(l.event)}</div>`).join('')||'<p>建好项目后，操作记录会显示在这里。</p>')
 if(a==='stop'||a==='cancel'){if(recording?.state==='recording'){recording.abort=a==='cancel';recording.stop()}return}
 if(locked())return
 if(a==='maxLip'){Object.assign(p,maxLip);save('本机口型 · 最高档');render();return}
 if(a==='checkHey')return checkHey()
 if(a==='heyFolder'){if(!await api.heyFolder())toast('还没有评测包，或目录暂时无法打开。');return}
 if(['route-local','route-hybrid','route-cloud','route-hey','route-original'].includes(a)){
  p.heyMode=a==='route-hey'
  if(!p.heyMode)p.lipRoute=a.slice(6)
  save();render();$('.lip')?.scrollIntoView({block:'start'});return
 }
 if(a.startsWith('movie-'))return makeMovie(a.slice(6),b)
 if(a==='cloneVoice'){document.querySelectorAll('audio').forEach(a=>a.pause());return trialAction('clone',b)}
 if(a==='makeTrial')$('#reading')?.pause()
 if(a==='makeTrial'||a==='exportTrial')return trialAction(a==='makeTrial'?'make':'export',b)
 if(a.startsWith('listen'))return playLine(Number(a.slice(6)))
 if(a==='new'){platform=platforms[0];return go(0)}
 if(a==='library')return library()
 if(a.startsWith('open')){dlg.close();p=state.projects[+a.slice(4)];state.current=p.id;save('重新打开项目');return go([5,7].includes(p.page)&&(!ok('voice')||!ok('avatar'))?(!ok('voice')?3:4):p.page)}
 if(a.startsWith('platform')){platform=platforms[+a.slice(-1)];document.querySelectorAll('.choice button').forEach(x=>x.classList.toggle('sel',x===b));return}
 if(a==='create')return create()
 if(a.startsWith('go')){
 const n=+a.slice(2)
 if(n===2&&page===1)return next()
 return go(n)
}
 if(a==='back'){
 if(page===6&&(!ok('voice')||!ok('avatar')))return go(ok('voice')?4:3)
 if(page===3&&!ok('text'))return go(1)
 return go(page-1)
 }
 if(a==='next')return next()
 if(a.startsWith('tab')){p.tab=+a.slice(-1);message='';save();return render()}
 if(a==='importText')return $('#txtFile').click()
 if(a==='extract')return request('link')
 if(a==='clean'||a==='rewrite')return request(a)
 if(a.startsWith('pick-')){const k=a.slice(5);const f=await api.pick(k);return place(k,f)}
 if(['asr','speech','screen'].includes(a))return transcribe(a==='asr'?'auto':a)
 if(a==='saveSrt'){
  const r=await api.exportSubtitle(p.id)
  if(r.error)return fail(r.error)
  message='字幕已保存到 '+r.file;render();return
 }
 if(a==='history')return modal('找回旧稿',p.previous.map((v,i)=>btn('restore'+i,esc(v.slice(0,120)),'entry')).join(''))
 if(a.startsWith('restore')){dlg.close();setText(p.previous[+a.slice(7)]);save('取回旧稿');return render()}
 if(a.startsWith('draft')){p.chosen=+a.slice(-1);save();return render()}
 if(a==='useSource'){
 if(p.drafts[p.chosen]&&p.drafts[p.chosen]!==p.text)return toast('此处已有草稿。请先选择一份空稿。')
 p.drafts[p.chosen]=p.text;p.base=p.text;save('填入原文');return render()
 }
 if(a.startsWith('rec-'))return record(a.slice(4))
 if(a.startsWith('remove-')){
  const k=a.slice(7);revoke(k);p[k]=null
  if(k==='music')delete p.musicMeta
  if(k==='cover')delete p.coverMeta
  save('取消选择'+types[k]);return render()
 }
 if(a==='portrait'||a==='landscape'){p.landscape=a==='landscape';save('已保存导出方向');return render()}
 if(a==='copy'){if(!info().trim())return fail('请先填写发布信息。');if(await api.copy(info())){save('已复制发布信息');toast('已复制发布信息')}else fail('复制未成功，请检查剪贴板。')}
}
function clickSound(){
 try{ctx??=new AudioContext();if(ctx.state==='suspended')ctx.resume()
 const g=ctx.createGain(),o=ctx.createOscillator(),t=ctx.currentTime
 o.type='sine';o.frequency.setValueAtTime(810,t);o.frequency.exponentialRampToValueAtTime(420,t+.05)
 g.gain.setValueAtTime(.035,t);g.gain.exponentialRampToValueAtTime(.0001,t+.065)
 o.connect(g);g.connect(ctx.destination);o.start();o.stop(t+.07)}catch{}
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return
 if(state.sound&&b.id!=='sound')clickSound()
 act(b.dataset.a||b.id,b).catch(()=>{task=false;fail('当前操作未完成，请检查素材或设备后重试。')})
})
document.addEventListener('change',async e=>{
 if(e.target.id!=='txtFile'||!e.target.files?.length||locked())return
 const f=e.target.files[0],id=p.id,prev=p.text
 e.target.value=''
 const isSub=/\.(srt|vtt)$/i.test(f.name)
 if(!isSub&&!/\.txt$/i.test(f.name)||f.size>(isSub?262144:64000))return fail('请选择 UTF-8 的 TXT 文案或 256 KB 以内的 SRT、VTT 字幕。')
 try{
  let s=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer()).trim(),sub
  if(isSub){sub=await api.captions(s);if(!sub.ok)return fail(sub.message);s=sub.text}
  if(id!==p?.id||page!==1||prev!==p.text)return toast('当前项目有变化，请重新选择。')
  if(!s||s.length>6000||s.includes('\0'))return fail('请选择有内容的 TXT 文案，最多 6000 字。')
  setText(s);p.segments=sub?.segments||[];message='提取完成 · '+(sub?'读取到 '+sub.segments.length+' 段字幕。':'本机导入的文案。')+'请核对文字并确认授权。'
  save('导入本机文案 · '+f.name);render()
 }catch{fail('文件读不出来，请另存为 UTF-8 文本或手动粘贴。')}
})
document.addEventListener('input',e=>{
 const b=e.target,k=b.dataset.key
 if(b.dataset.right){if(task){b.checked=ok(b.dataset.right);toast('请先取消当前任务再更改授权。');return}return permit(b.dataset.right,b)}
 if(b.dataset.cue!==undefined){p.trials[p.chosen].segments[+b.dataset.cue].text=b.value;$('#lipResults')?.replaceChildren('字幕已改动，已生成的视频可在「我的试片」查看。');save();return}
 if(!k||!p)return
 if(task==='rewrite'&&['style','unit','target'].includes(k)){b.value=p[k];return toast('请先取消改写。')}
 if(k.startsWith('lip')&&task){b.value=p[k]||b.options[0].value;return toast('请等待口型任务完成。')}
 if(k==='voiceMode'&&task){b.value=p.voiceMode||'natural';return toast('请先取消正在制作的配音。')}
 if(k==='text'||k==='link'){revoke(k);const box=$('[data-right="'+k+'"]');if(box)box.checked=false}
 if(k==='draft'){$('#reading')?.pause();p.drafts[p.chosen]=b.value;$('#trial').innerHTML=trialPanel()}
 else p[k]=b.value
 if(k==='volume'){$('#vol').textContent=p.volume+'%';if($('audio'))$('audio').volume=p.volume/100}
 save();update()
})
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='name')create()})
document.addEventListener('error',e=>{if(['AUDIO','VIDEO','IMG'].includes(e.target.tagName))toast('预览失败，请检查源文件或换用兼容格式。')},true)
window.addEventListener('beforeunload',e=>{if(task){e.preventDefault();e.returnValue=false;toast('请等待任务完成或先取消。');return}if(recording){e.preventDefault();e.returnValue=false;toast('录制尚未结束，请先停止或放弃。');return}if(dirty&&!save()){e.preventDefault();e.returnValue=false;toast('项目未保存，请检查磁盘空间。')}})
if(p&&!p.lipPreset112){
 Object.assign(p,maxLip)
 save('本机口型已设为最高档 · 原试片保留')
}
if(p&&[5,7].includes(page)&&(!ok('voice')||!ok('avatar')))page=!ok('voice')?3:4
render()
