"""Exercise the packaged application using an isolated media table and test fixtures."""
from view import *
import sqlite3
base=root/'testdata'/test
base.mkdir()
def ff(file,*args):
 subprocess.run(['ffmpeg','-v','error','-n',*map(str,args),str(file)],check=True)
voice=Path(sys.argv[2])
image=Path(sys.argv[3])
blank=base/'blank.mp4';spoken=base/'spoken.mp4';screen=base/'screen.mp4'
ff(blank,'-f','lavfi','-i','color=c=teal:s=640x360:r=10:d=6','-an')
ff(spoken,'-i',blank,'-i',voice,'-t','5.45','-c:v','copy','-c:a','aac')
ff(screen,'-loop','1','-i',image,'-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-an','-t','1.6','-r','5','-pix_fmt','yuv420p')
embedded=base/'track.mkv'
sub=base/'sub.srt';sub.write_text('1\n00:00:00,000 --> 00:00:01,600\n内嵌字幕测试。\n',encoding='utf8')
ff(embedded,'-i',blank,'-i',sub,'-c','copy')
def wait(expr,timeout=10000):
 end=time.monotonic()+timeout/1000
 while time.monotonic()<end:
  if p.evaluate(expr):return
  p.wait_for_timeout(120)
 raise AssertionError(p.inner_text('#error'))
def hit(k):p.locator('[data-a="'+k+'"]').click()
def source(file):
 key=str(uuid.uuid4());st=file.stat()
 with sqlite3.connect(base/'studio.sqlite') as db:
  db.execute('insert into media values(?,?,?,?,?)',(key,'source',str(file),st.st_size,float(subprocess.check_output(['node','-e',"console.log(require('fs').statSync(process.argv[1]).mtimeMs)",str(file)]))))
 p.evaluate('f=>place("source",f)',dict(token=key,name=file.name))
def check(k,expect,action='asr'):
 p.check('[data-right=source]');hit(action)
 wait('!task',timeout=120000)
 msg=p.inner_text('#error')
 print(k,msg[:60],p.input_value('#text')[:28],flush=True)
 assert expect in p.input_value('#text') and '提取完成' in msg
 hit('saveSrt');wait("document.querySelector('#error').innerText.includes('已保存')")
 f=max((base/'原片字幕').glob('*.srt'),key=lambda f:f.stat().st_mtime_ns)
 result=p.evaluate('s=>studio.captions(s)',f.read_text(encoding='utf-8-sig'))
 assert result['ok'] and result['text']==p.input_value('#text')
with sync_playwright() as pw:
 p,b,proc=launch(pw)
 try:
  hit('create');hit('tab1');source(embedded)
  hit('asr');assert '使用权' in p.inner_text('#error')
  check('字幕轨','内嵌字幕测试')
  source(screen);check('无音轨画面','完了那我这件白衣服直接废了')
  source(spoken);check('无字幕语音','学拍视频')
  before=p.input_value('#text')
  source(blank);p.check('[data-right=source]');hit('asr');wait('!task',timeout=40000)
  print('空片',p.inner_text('#error'),flush=True)
  assert '未能识别' in p.inner_text('#error') and before==p.input_value('#text')
  print('PASS')
 finally:close(p,b,proc)
