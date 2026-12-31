"""Run an explicitly supplied authorized Douyin URL via stdin. Never log the URL."""
from view import *
out=root/'evidence'/'V1.08'/test
out.mkdir()
url=sys.stdin.read().strip()
assert url.startswith('https://v.douyin.com/')
def hit(k):p.locator('[data-a="'+k+'"]').click()
with sync_playwright() as pw:
 p,b,proc=launch(pw)
 try:
  hit('create');p.fill('#link',url);p.check('[data-right=link]');hit('extract')
  for i in range(600):
   p.wait_for_timeout(1000)
   if not p.evaluate('!!task'):break
   if i%20==0:print(p.inner_text('#error')[:80],flush=True)
  print(p.inner_text('#error')[:100],flush=True)
  txt=p.input_value('#text')
  assert txt.count('完了那我这件白衣服直接废了')==1
  assert '抖音搜索' not in txt and '音号' not in txt and '还有啥搞不定的印子' in txt and not p.is_checked('[data-right=text]')
  hit('saveSrt');p.wait_for_timeout(450)
  f=next((root/'testdata'/test/'原片字幕').glob('*.srt'))
  result=p.evaluate('s=>studio.captions(s)',f.read_text(encoding='utf-8-sig'))
  assert result['ok'] and result['text']==txt
  print('SRT',len(result['segments']),f,flush=True)
  close(p,b,proc);p,b,proc=launch(pw)
  assert p.input_value('#text')==txt and p.locator('#captionExport').count()==1
  p.uncheck('[data-right=link]')
  assert p.locator('#captionExport').count()==0 and p.evaluate('studio.exportSubtitle(p.id)').get('error')
  print('OK restart/revoke')
 finally:
  if proc.poll() is None:close(p,b,proc)
