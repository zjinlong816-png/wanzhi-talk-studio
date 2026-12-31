from view import *
import base64,json

out=root/'evidence'/'V1.17'/Path(sys.argv[1]).name/test
out.mkdir(parents=True,exist_ok=False)
checks=[];errors=[]
def ok(name,cond):
    assert cond,name
    checks.append(name);print('OK',name,flush=True)
def hit(key):p.locator('[data-a="'+key+'"]').click()
def state():return p.evaluate('studio.read()')
def wait(expr,ms=180000):
    until=time.monotonic()+ms/1000
    while time.monotonic()<until:
        if p.evaluate(expr):return
        p.wait_for_timeout(120)
    raise AssertionError(expr)

with sync_playwright() as pw:
    p,b,proc=launch(pw)
    p.on('pageerror',lambda err:errors.append(str(err)))
    try:
        ok('EXE版本','V1.17' in p.inner_text('.version'))
        hit('create');p.locator('#text').wait_for()
        p.fill('#text','先看清楚，再按步骤操作。第一步打开相机，第二步检查画面。保持稳定，别让手指挡住镜头。')
        p.locator('[data-right=text]').check()
        hit('next');hit('next')
        for kind,fn,seconds in [('voice','sample.wav',35),('avatar','avatar.mp4',62)]:
            data=base64.b64encode((root/'testdata'/fn).read_bytes()).decode('ascii')
            p.evaluate('''async ([kind,data,seconds])=>{const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));const media=await studio.record(kind,bytes,seconds);if(media.error)throw Error(media.error);place(kind,media)}''',[kind,data,seconds])
            p.locator('[data-right='+kind+']').check()
            if kind=='voice':hit('next')
        hit('next');hit('next')
        ok('进入第6步',p.locator('[data-a=autoPack]').count()==1)
        ok('三类独立按钮齐全',all(p.locator('[data-a="'+x+'"]').count()==1 for x in ['autoMeta','autoMusic','autoCover']))
        ok('保留手工入口',all(p.locator('[data-a="'+x+'"]').count()==1 for x in ['pick-music','pick-cover']))
        hit('settings110');p.select_option('#engineChoice','rules');hit('saveEngine');wait("!document.querySelector('dialog').open")
        ok('显示当前模型','规则整理' in p.inner_text('.autoPack'))
        hit('autoPack');wait("task==='publish'",5000);wait("!task",180000)
        item=state()['projects'][0]
        ok('一键生成发布信息',bool(item.get('title') and item.get('topics') and item.get('intro') and item.get('autoInfo')))
        ok('元数据标明规则引擎','规则整理' in item['autoInfo']['engine'])
        ok('联网配乐已保存且有许可来源',bool(item.get('music') and item.get('musicMeta') and item['musicMeta']['license'] in ('CC0','PDM','CC BY 3.0','CC BY 4.0','CC BY-SA 3.0','CC BY-SA 4.0')))
        ok('自动封面已保存且尺寸正确',bool(item.get('cover') and item.get('coverMeta') and item['coverMeta']['width']==1080 and item['coverMeta']['height']==1920))
        ok('自动素材不代勾授权','music' not in item.get('rights',{}) and 'cover' not in item.get('rights',{}))
        ok('界面保留未勾选授权框',p.locator('[data-right=music]').count()==1 and p.locator('[data-right=cover]').count()==1 and not p.is_checked('[data-right=music]') and not p.is_checked('[data-right=cover]'))
        source_text=p.inner_text('.sourceMeta')
        ok('界面显示曲目许可与署名','自动检索配乐' in source_text and item['musicMeta']['licenseName'] in source_text and item['musicMeta']['artist'] in source_text)
        ok('封面可在工坊预览',p.locator('img.preview').evaluate('el=>el.complete&&el.naturalWidth>0'))
        ok('字段已回填',p.input_value('#title')==item['title'] and p.input_value('#topics')==item['topics'] and p.input_value('#intro')==item['intro'] and p.input_value('#musicQuery')==item['musicQuery'])
        ok('无界面脚本异常',not errors)
        p.screenshot(path=out/'一键发布素材.png',scale='css')
        (out/'应用验收.json').write_text(json.dumps(dict(build=sys.argv[1],fixture=test,passed=checks,project=item['id'],music=item['musicMeta'],cover=item['coverMeta']),ensure_ascii=False,indent=2),encoding='utf8')
    except Exception:
        print('ERROR',errors,p.inner_text('body')[-700:]);p.screenshot(path=out/'排错.png',scale='css');raise
    finally:
        if proc.poll() is None:close(p,b,proc)
