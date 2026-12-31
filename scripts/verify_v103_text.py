from view import *
inputs=root/'evidence'/'V1.02'
out=root/'evidence'/'V1.03'/Path(sys.argv[1]).name/'文案回归'
out.mkdir(parents=True,exist_ok=True)
checks=[]
errors=[]
def ok(s,yes):
    assert yes,s
    checks.append(s)
def audio_until(expr,timeout=18):
    until=time.monotonic()+timeout
    while time.monotonic()<until:
        if p.locator('#reading').evaluate('a=>'+expr):return
        p.wait_for_timeout(80)
    raise AssertionError('播放器未达到预期 '+expr)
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
        ok('正式包版本', 'V1.03' in p.inner_text('.version'))
        p.click('#team')
        p.get_by_text('重新读取').wait_for()
        ok('两方工单编号及原会话',all(t in p.inner_text('dialog') for t in ['WB-02B','DB-01R2','WB-02A','DB-01R1','38461952315997442','ec095181']))
        snap('团队进度')
        hit('close')
        hit('create')
        p.fill('#link',(inputs/'分享输入.txt').read_text(encoding='utf-8-sig').strip())
        hit('extract')
        ok('链接授权拦截','使用权' in p.inner_text('#error'))
        right('link');hit('extract')
        p.locator('#error').get_by_text('已识别抖音',exact=False).wait_for(timeout=28500)
        err=p.inner_text('#error')
        print(err,flush=True)
        ok('抖音真链接未用标题冒充口播，显示两个兜底',not p.input_value('#text') and all(x in err for x in ('上传视频提取','手动粘贴文案')))
        snap('抖音真链接')
        hit('tab2')
        p.fill('#text','[00:01.20] 10:30 开始上课，下午结束。先打开抖音再点击发布。第一步抬起相机，第二步保持水平，不要乱动。')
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
        hit('go1');hit('tab2')
        source=inputs/'请允许一切发生-画面字幕整理稿.txt'
        with p.expect_file_chooser() as picker:hit('importText')
        picker.value.set_files(str(source))
        p.locator('#error').get_by_text('本机导入',exact=False).wait_for()
        ok('导入整理稿后重新要求授权',p.input_value('#text')==source.read_text(encoding='utf-8-sig').strip() and not p.locator('[data-right=text]').is_checked())
        right('text');hit('next');hit('rewrite')
        p.locator('dialog').get_by_text('采用两版，继续编辑').wait_for()
        ok('画面整理稿有两版提案',p.locator('dialog .event').count()==2)
        (out/'画面稿-改写预览.txt').write_text(p.inner_text('dialog'),encoding='utf8')
        hit('usePair')
        ok('四句话未被误编成六点','第六' not in p.input_value('#draft') and '4句话' in p.input_value('#draft'))
        hit('makeTrial')
        p.locator('#reading').wait_for(timeout=18000)
        audio_until('a.duration>0')
        cnt=p.locator('[data-cue]').count()
        ok('试读成功并拆句',cnt>2)
        p.locator('#reading').evaluate('el=>el.muted=true')
        hit('listen1')
        audio_until('!a.paused')
        audio_until('a.paused')
        ok('播放选中句后自动暂停',p.locator('#reading').evaluate('a=>a.currentTime>0 && a.currentTime<a.duration'))
        snap('试读和字幕')
        before=p.input_value('#draft')
        hit('exportTrial')
        p.locator('#toast').get_by_text('已导出到',exact=False).wait_for()
        clean=next((root/'testdata'/test/'试读导出').iterdir())
        ok('试读导出原始字幕无测试替换',p.input_value('[data-cue="0"]') in (clean/'逐句字幕.srt').read_text(encoding='utf-8-sig'))
        p.fill('[data-cue="0"]','校对后的第一句。')
        hit('exportTrial')
        p.locator('#toast').get_by_text('已导出到',exact=False).wait_for()
        for _ in range(50):
            choices=[x for x in clean.parent.iterdir() if x!=clean and (x/'逐句字幕.srt').exists()]
            if choices:break
            p.wait_for_timeout(80)
        target=choices[0]
        srt=(target/'逐句字幕.srt').read_text(encoding='utf-8-sig')
        ok('字幕修订和文案分开', '校对后的第一句。' in srt and (target/'试读文案.txt').read_text(encoding='utf8')==before)
        import wave,re
        with wave.open(str(target/'系统试读.wav')) as wav:duration=wav.getnframes()/wav.getframerate()
        ok('30秒目标偏差在一成以内',27<=duration<=33)
        def time_ms(t):
            h,m,s,ms=map(int,re.split('[:,]',t))
            return ((h*60+m)*60+s)*1000+ms
        pairs=[tuple(map(time_ms,l.split(' --> '))) for l in srt.splitlines() if ' --> ' in l]
        ok('字幕无缝衔接到 WAV 末尾',len(pairs)==cnt and pairs[0][0]==0 and all(a<b and (i==0 or a==pairs[i-1][1]) for i,(a,b) in enumerate(pairs)) and abs(pairs[-1][1]-duration*1000)<1)
        p.fill('#draft',before+'改')
        ok('改稿停用旧音频和导出',not p.locator('#reading').count() and not p.locator('[data-a=exportTrial]').count())
        p.fill('#draft',before)
        close(p,b,proc);start()
        ok('重启回读试读和改字',p.input_value('[data-cue="0"]')=='校对后的第一句。' and p.locator('#reading').count()==1)
        hit('next');hit('next')
        ok('系统试读不会替代声音授权','声音与配音' in p.inner_text('h1') and '授权' in p.inner_text('#error'))
        print('export',target,'seconds',duration,'cues',cnt)
        ok('无脚本异常',not errors)
        print(len(checks),checks)
        (out/'桌面复验.json').write_text(json.dumps({'build':sys.argv[1],'passed':checks,'fixture':test,'clean':str(clean),'seconds':duration,'cues':cnt,'link_result':err},ensure_ascii=False,indent=2),encoding='utf8')
    except Exception:
        print(checks,errors,p.inner_text('body')[-600:])
        raise
    finally:
        if proc.poll() is None:close(p,b,proc)
