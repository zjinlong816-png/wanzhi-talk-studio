from playwright.sync_api import sync_playwright
from pathlib import Path
import os,time,subprocess,sys,uuid,urllib.request,json
root=Path(__file__).resolve().parents[1]
test='test-'+uuid.uuid4().hex[:8]
def launch(pw,extra=None):
    exe=next((root/sys.argv[1]).glob('*.exe'))
    env=dict(os.environ,TALK_TEST_ID=test,TEMP=str(root/'testdata'),TMP=str(root/'testdata'))
    proc=subprocess.Popen([str(exe),'--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--lang=zh-CN']+(extra or []),cwd=exe.parent,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    profile='profile-review-v104' if '--review-v104' in (extra or []) else 'profile'
    f=root/'testdata'/test/profile/'DevToolsActivePort'
    for _ in range(120):
        try:
            port=f.read_text().splitlines()[0]
            urllib.request.urlopen(f'http://127.0.0.1:{port}/json/version',timeout=.25)
            break
        except Exception:time.sleep(.12)
    b=pw.chromium.connect_over_cdp('http://127.0.0.1:'+port,timeout=5000)
    for _ in range(40):
        if b.contexts and b.contexts[0].pages:break
        time.sleep(.15)
    p=b.contexts[0].pages[0]
    p.set_default_timeout(4500)
    p.wait_for_load_state('domcontentloaded')
    p.wait_for_timeout(650)
    p.on('pageerror',lambda e: print('JS ERROR',e))
    return p,b,proc
def close(p,b,proc):
    p.close()
    proc.wait(7)
if __name__=='__main__':
    with sync_playwright() as pw:
        p,b,proc=launch(pw)
        print(p.title(),p.locator('body').inner_text()[:350])
        p.screenshot(path=root/'evidence'/'first.png')
        close(p,b,proc)
