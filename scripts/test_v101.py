from view import *
out=root/'evidence'/'V1.01'
checks=[]
errors=[]
def ok(s,yes):
    assert yes,s
    checks.append(s)
def hit(key):
    p.locator('[data-a="'+key+'"]').click()
def snap(name):
    p.wait_for_timeout(360)
    p.screenshot(path=out/(name+'.png'),scale='css')
def right(k):p.locator('[data-right="'+k+'"]').check()
def start():
    global p,b,proc
    p,b,proc=launch(pw)
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.set_default_timeout(4500)
with sync_playwright() as pw:
    start()
    try:
        ok('正式包版本', 'V1.01' in p.inner_text('.version'))
        p.click('#team')
        p.get_by_text('重新读取').wait_for()
        ok('两方工单编号及原会话',all(t in p.inner_text('dialog') for t in ['WB-02A','DB-01R1','38461952315997442','ec095181']))
        snap('团队进度')
        hit('close')
        hit('create')
        p.fill('#link','看看 https://xhslink.com/a')
        hit('extract')
        ok('链接授权拦截','使用权' in p.inner_text('#error'))
        right('link');hit('extract')
        p.locator('#error').get_by_text('已识别小红书',exact=False).wait_for()
        ok('实际模块识别和兜底','在线取稿尚未接入' in p.inner_text('#error'))
        hit('tab2')
        p.fill('#text','10:30 开始上课，下午结束。先打开抖音再点击发布。第一步抬起相机，第二步保持水平，不要乱动。')
        right('text');hit('clean')
        p.locator('dialog').get_by_text('采用整理稿').wait_for()
        ok('清理保留时间和操作句','10:30' in p.inner_text('dialog') and '打开抖音' in p.inner_text('dialog'))
        hit('useClean')
        ok('改稿需重新授权',not p.locator('[data-right=text]').is_checked())
        right('text');hit('next')
        p.fill('#draft','正在编辑的自定义文字')
        hit('rewrite')
        p.locator('dialog').get_by_text('采用两版，继续编辑').wait_for()
        ok('预览未覆盖原稿',p.input_value('#draft')=='正在编辑的自定义文字')
        snap('离线改写')
        hit('usePair')
        d1=p.input_value('#draft');hit('draft1');d2=p.input_value('#draft')
        ok('两稿不同，均保留时间和否定',d1!=d2 and all('10:30' in d and '不要乱动' in d for d in [d1,d2]))
        hit('applyMeta');hit('go6')
        ok('发布三字段可填',all(p.input_value('#'+k) for k in ['topics','intro','title']))
        p.fill('#title','自己填写的标题')
        hit('go2');hit('applyMeta');hit('go6')
        ok('发布信息不覆盖手填',p.input_value('#title')=='自己填写的标题')
        hit('go2');hit('past');hit('returnPair0')
        ok('取回旧稿',p.input_value('#draft')=='正在编辑的自定义文字')
        hit('go4')
        ok('无素材也能看见肖像授权且不能勾选',p.locator('.rightsBox input').is_disabled() and '肖像授权' in p.inner_text('.rightsBox'))
        hit('next')
        ok('明确提示缺少视频','60 秒' in p.inner_text('#error'))
        snap('肖像授权')
        close(p,b,proc);start()
        ok('重启回读第4步','人物形象' in p.inner_text('h1'))
        hit('go2');hit('past');hit('returnPair0')
        ok('重启后回读两版',p.input_value('#draft')==d2)
        ok('无脚本异常',not errors)
        print(len(checks),checks)
        (out/'桌面复验.json').write_text(json.dumps({'build':sys.argv[1],'passed':checks,'fixture':test},ensure_ascii=False,indent=2),encoding='utf8')
    except Exception:
        print(checks,errors,p.inner_text('body')[-600:])
        raise
    finally:
        if proc.poll() is None:close(p,b,proc)
