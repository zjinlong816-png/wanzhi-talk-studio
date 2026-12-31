const voice = require('../index.cjs');
(async () => {
  const text = '早上10:30开会。先读第3页，再看第二页，费用是12.50元，不要重复缴费。';
  for (const style of ['短句','知识讲解','带货种草','个人观点']) {
    const r = await voice.run({action:'rewrite',authorized:true,platform:'抖音',style,text,target:{unit:'秒',value:30}});
    console.log('=== ' + style + ' ===');
    for (const v of r.data.variants) {
      console.log('[' + v.id + '] ' + v.text);
      console.log('  标题: ' + v.title + ' | 简介: ' + v.intro);
      console.log('  字数 ' + v.chars + ' 估时 ' + v.estimatedSeconds + 's 提醒 ' + v.warnings.map(w=>w.code).join(','));
    }
  }
})();
