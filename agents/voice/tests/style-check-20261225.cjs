const voice = require('../index.cjs');
(async () => {
  const text = '先把手机固定在桌面上，别用手举着。晚上光线不够的时候，把台灯放到正前方，亮度调到 60% 左右。距离保持 1 米，画面就不会晃。这套设置对新手最友好，绝对有效。';
  const r = await voice.run({action:'rewrite',authorized:true,platform:'小红书',style:'短句',text,target:{unit:'字',value:120}});
  if (!r.ok) { console.log(JSON.stringify(r, null, 2)); return; }
  for (const style of ['短句','带货种草','个人观点']) {
    const res = await voice.run({action:'rewrite',authorized:true,platform:'小红书',style,text,target:{unit:'字',value:120}});
    console.log('=== ' + style + ' ===');
    for (const v of res.data.variants) {
      console.log('[' + v.id + '] ' + v.text);
      console.log('  标题: ' + v.title);
      console.log('  简介: ' + v.intro.replace(/\n/g,' / '));
      console.log('  话题: ' + v.topics.join(' ') + ' | ' + v.chars + '字 ' + v.estimatedSeconds + '秒');
      console.log('  提醒: ' + v.warnings.map(w => w.code + ':' + (w.term || w.message.slice(0,18))).join(' ; '));
    }
  }
})();
