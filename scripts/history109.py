from view import *
out=root/'evidence'/'V1.09'
def hit(k):p.locator('[data-a="'+k+'"]').click()
def state():return p.evaluate('studio.read().projects[0]')
def check(name,cond):
 assert cond,name
 print('OK',name,flush=True)
with sync_playwright() as pw:
 p,b,proc=launch(pw)
 try:
  hit('create');hit('tab2')
  p.fill('#text','今天教大家用手机拍一条清楚的口播视频。先把手机放稳，面对窗户站好。镜头要和眼睛一样高，光线要均匀。录制前关掉风扇，听听房间里有没有杂音。录完以后再听一遍，看看画面有没有抖动。')
  p.check('[data-right=text]');hit('next')
  for style in ['知识讲解','带货种草','个人观点']:
   p.select_option('#style',style);hit('rewrite');hit('usePair');hit('draft1')
  latest=state()['drafts'];prior=state()['history'][0]['drafts']
  hit('past');p.wait_for_timeout(400)
  cards=p.locator('.pastGroup')
  check('三组风格及原文',cards.locator('h3').all_inner_texts()==['带货种草','知识讲解','原文'])
  check('双稿和单稿',cards.locator('.variant').count()==5)
  check('当时选中B',cards.first.locator('.variant').nth(1).locator('.lastChoice').count()==1)
  check('不横向溢出',p.locator('dialog').evaluate('d=>d.scrollWidth<=d.clientWidth'))
  p.screenshot(path=out/'历史草稿.png',scale='css')
  v=cards.first.locator('.variant').first
  v.locator('.moreDraft').click()
  check('展开A全文',v.locator('.draftCopy').text_content()==prior[0] and '收起' in v.inner_text())
  hit('choosePair0-0')
  check('恢复A及原风格',p.input_value('#draft')==prior[0] and p.input_value('#style')=='带货种草')
  check('保留同组B及新稿',state()['drafts'][1]==prior[1] and state()['history'][0]['drafts']==latest)
  close(p,b,proc);p,b,proc=launch(pw)
  check('重启仍选A',state()['chosen']==0 and p.input_value('#draft')==prior[0])
  hit('past');hit('returnPair0')
  check('恢复新稿B',p.input_value('#draft')==latest[1] and p.input_value('#style')=='个人观点')
  hit('past');hit('choosePair0-1')
  check('切换至非默认B',p.input_value('#draft')==prior[1])
 finally:close(p,b,proc)
