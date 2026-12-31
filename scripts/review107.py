"""Isolated app only, using synthetic testdata."""
from view import *
import sqlite3,hashlib
subprocess.run(['node','--no-warnings',str(root/'scripts/review-fixture.cjs'),test],check=True)
base=root/'testdata'/test
out=root/'evidence'/'V1.07'/Path(sys.argv[1]).name/test
out.mkdir(parents=True,exist_ok=False)
checks=[]
def ok(k,cond):
    assert cond,k
    print(k,flush=True)
    checks.append(k)
def wait(expr):
    until=time.monotonic()+9
    while time.monotonic()<until:
        if p.evaluate(expr):return
        p.wait_for_timeout(80)
    raise AssertionError(expr)
def body():
    with sqlite3.connect(base/'studio.sqlite') as db:return db.execute('select body from workspace').fetchone()[0]
with sync_playwright() as pw:
    initial=body()
    p,b,proc=launch(pw,['--review-v104'])
    try:
        p.locator('audio').wait_for()
        ok('首次隐藏答案',p.inner_text('#answer')=='' and '试听 B' in p.inner_text('#choices'))
        p.locator('audio').evaluate('x=>x.muted=true')
        p.click('#choices button:last-child')
        wait('document.querySelector("audio").currentTime>.15')
        ok('第二条可播放',p.locator('audio').evaluate('x=>!x.paused'))
        p.click('#reveal')
        ok('揭晓读法','语气参考一' in p.inner_text('#answer'))
        p.click('#films')
        p.locator('video').wait_for()
        wait('document.querySelector("video").readyState>=2')
        p.locator('video').evaluate('x=>{x.currentTime=1.42;x.playbackRate=.5}')
        wait('document.querySelector("video").currentTime>1 && !document.querySelector("video").seeking')
        print('before',p.locator('video').evaluate('x=>[x.currentTime,x.duration,x.playbackRate,x.readyState,x.seekable.length]'))
        p.click('#choices button:last-child')
        wait('document.querySelector("video").readyState>=2 && document.querySelector("video").currentTime>1')
        ok('新旧切换保留进度速度和暂停状态',p.locator('video').evaluate('x=>x.paused&&Math.abs(x.currentTime-1.42)<.08&&x.playbackRate===.5'))
        p.click('#groups button:last-child')
        wait('document.querySelector("video").readyState>=2')
        ok('三条可选，切片回到开头',p.locator('#groups button').count()==3 and p.locator('video').evaluate('x=>x.currentTime===0'))
        p.click('#sounds')
        ok('来回切换无答案泄漏',not p.inner_text('#answer'))
        ok('原库未写入',body()==initial)
        p.locator('audio').evaluate('x=>{x.muted=true;x.play()}')
        with sqlite3.connect(base/'studio.sqlite') as db:
            workspace=json.loads(initial)
            del workspace['projects'][0]['rights']['voice']
            db.execute('update workspace set body=?',(json.dumps(workspace),))
        p.locator('#warning').wait_for()
        ok('试听途中撤权即停止',p.locator('audio').evaluate('x=>x.paused&&!x.getAttribute("src")') and not p.locator('#panel').is_visible())
    except Exception:
        if p.locator('video').count():print('after',p.locator('video').evaluate('x=>[x.currentTime,x.duration,x.playbackRate,x.readyState,x.seekable.length,x.error?.message]'))
        print('test',test,p.inner_text('body')[:180])
        raise
    finally:close(p,b,proc)
    (out/'盲听验收.json').write_text(json.dumps(checks,ensure_ascii=False,indent=2),'utf8')

