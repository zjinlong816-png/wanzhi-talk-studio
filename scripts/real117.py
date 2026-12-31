from playwright.sync_api import sync_playwright
from pathlib import Path
import json,os,shutil,subprocess,sys,time,urllib.request

root=Path(__file__).resolve().parents[1]
release=(root/sys.argv[1]).resolve()
exe=next(release.glob('*.exe'))
cover_only='--cover-only' in sys.argv
out=root/'evidence'/'V1.17'/('real-sample-final' if cover_only else 'real-sample')
out.mkdir(parents=True,exist_ok=True)
port='9337'

def wait_page(p,expr,ms=600000):
    deadline=time.monotonic()+ms/1000
    while time.monotonic()<deadline:
        if p.evaluate(expr):return
        p.wait_for_timeout(160)
    raise AssertionError(expr)

env=os.environ.copy()
env.pop('ELECTRON_RUN_AS_NODE',None)
stdout=(out/'v117.out.log').open('wb')
stderr=(out/'v117.err.log').open('wb')
proc=subprocess.Popen([str(exe),'--remote-debugging-port='+port,'--remote-debugging-address=127.0.0.1','--lang=zh-CN'],cwd=exe.parent,env=env,stdout=stdout,stderr=stderr)
for _ in range(160):
    try:
        urllib.request.urlopen('http://127.0.0.1:'+port+'/json/version',timeout=.25)
        break
    except Exception:
        if proc.poll() is not None:raise RuntimeError('V1.17 启动失败')
        time.sleep(.15)
else:raise RuntimeError('未连接到 V1.17 调试端口')

with sync_playwright() as pw:
    browser=pw.chromium.connect_over_cdp('http://127.0.0.1:'+port,timeout=8000)
    for _ in range(40):
        if browser.contexts and browser.contexts[0].pages:break
        time.sleep(.15)
    p=browser.contexts[0].pages[0]
    p.set_default_timeout(15000)
    p.wait_for_load_state('domcontentloaded')
    p.wait_for_timeout(800)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    assert 'V1.17' in p.inner_text('.version')
    assert '示例项目' in p.inner_text('#crumb')
    if p.inner_text('h1')!='音乐与封面':
        p.locator('nav [data-a="go6"]').click()
        wait_page(p,"document.querySelector('h1')?.innerText==='音乐与封面'",15000)
    before=p.evaluate('studio.read()')
    project=before['projects'][next(i for i,x in enumerate(before['projects']) if x['id']==before['current'])]
    assert project['name']=='示例项目'
    if cover_only:
        assert project.get('title') and project.get('music') and project.get('musicMeta')
    engine=p.inner_text('.autoPack .sub')
    assert 'Qwen3 4B' in engine,engine

    actions=[('autoCover','封面')] if cover_only else [('autoMeta','元数据'),('autoMusic','配乐'),('autoCover','封面')]
    for action,label in actions:
        p.locator('[data-a="'+action+'"]').click()
        wait_page(p,"task==='publish'",5000)
        wait_page(p,'!task',600000)
        current=p.evaluate('studio.read()')
        item=current['projects'][next(i for i,x in enumerate(current['projects']) if x['id']==current['current'])]
        if action=='autoMeta':
            assert item.get('title') and item.get('topics') and item.get('intro') and item.get('autoInfo'),item.get('autoInfo')
            assert 'Qwen3 4B' in item['autoInfo'].get('engine',''),item.get('autoInfo')
        elif action=='autoMusic':
            assert item.get('music') and item.get('musicMeta'),item.get('musicMeta')
            assert item['musicMeta']['license'] in ('CC0','PDM','CC BY 3.0','CC BY 4.0','CC BY-SA 3.0','CC BY-SA 4.0')
            assert 'music' not in item.get('rights',{})
        else:
            assert item.get('cover') and item.get('coverMeta'),item.get('coverMeta')
            assert item['coverMeta']['width']==1080 and item['coverMeta']['height']==1920
            assert 'cover' not in item.get('rights',{})
        print('OK',label,action,flush=True)

    wait_page(p,"document.querySelector('audio')?.duration>0",30000)
    wait_page(p,"document.querySelector('img.preview')?.complete&&document.querySelector('img.preview')?.naturalWidth>0",30000)
    item=p.evaluate('studio.read()')['projects'][next(i for i,x in enumerate(p.evaluate('studio.read()')['projects']) if x['id']==p.evaluate('studio.read()')['current'])]
    music=item['musicMeta'];cover=item['coverMeta']
    cover_source=Path(cover['folder'])/'自动封面.jpg'
    assert cover_source.is_file() and cover_source.stat().st_size>10000
    shutil.copy2(cover_source,out/'示例项目-自动封面.jpg')
    p.screenshot(path=out/'示例项目-第6步.png',scale='css')
    result={
      'ok':True,'release':str(exe),'pid':proc.pid,'project':item['name'],'engine':item['autoInfo']['engine'],'mode':'仅用最终版重做封面，沿用已生成元数据与配乐' if cover_only else '完整自动生成',
      'meta':{k:item[k] for k in ('title','topics','intro','musicQuery')},
      'coverCopy':{k:item['autoInfo'].get(k) for k in ('coverHeadline','coverSubtext','coverTag')},
      'music':music,'cover':cover,'musicRightsAutoChecked':'music' in item.get('rights',{}),
      'coverRightsAutoChecked':'cover' in item.get('rights',{}),'coverSource':str(cover_source),
      'screenshot':str(out/'示例项目-第6步.png'),'rendererErrors':errors
    }
    assert not errors,errors
    (out/'实测结果.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
    print(json.dumps(result,ensure_ascii=False,indent=2),flush=True)
