from view import *
import sqlite3,shutil,hashlib,subprocess
base=root/'testdata'/test
out=root/'evidence'/'V1.07'/Path(sys.argv[1]).name
out=out/test
out.mkdir(parents=True,exist_ok=False)
checks=[];errors=[]
def ok(name,cond):
    assert cond,name
    checks.append(name);print('OK',name,flush=True)
def start():
    global p,b,proc
    p,b,proc=launch(pw)
    p.on('pageerror',lambda err:errors.append(str(err)))
def hit(k):p.locator('[data-a="'+k+'"]').click()
def snap(k):p.screenshot(path=out/(k+'.png'),scale='css')
def state():return p.evaluate('studio.read()')
def auth(k):p.locator('[data-right='+k+']').check()
def wait(expr,ms=15000):
    until=time.monotonic()+ms/1000
    while time.monotonic()<until:
        if p.evaluate(expr):return
        p.wait_for_timeout(100)
    raise AssertionError(expr)
def pick(path):
    with p.expect_file_chooser() as ch:hit('importText')
    ch.value.set_files(str(path))
def sha(file):return hashlib.sha256(file.read_bytes()).hexdigest()
with sync_playwright() as pw:
    start()
    try:
        ok('EXE版本','V1.07' in p.inner_text('.version'))
        p.click('#team');p.get_by_text('重新读取').wait_for()
        ok('三方工单',all(x in p.inner_text('dialog') for x in ('WB-04','DB-03','CD-08')));hit('close')
        p.click('#shelf');p.get_by_text('我的试片',exact=True).last.wait_for();p.locator('dialog .gap').first.wait_for()
        ok('空试片列表有引导','第 5 步' in p.inner_text('dialog'));hit('close')
        hit('create');p.locator('#link').wait_for();hit('go7');ok('禁止跨步导出',p.inner_text('h1')=='提取文案')
        hit('go4');ok('空肖像授权不可勾选',p.locator('.rightsBox input').is_disabled());hit('go1')
        bad=base/'bad.srt';bad.write_text('1\n00:00:00,000 --> 00:00:02,500\n第一句\n\n2\n00:00:02,500 --> broken\n第二句',encoding='utf8')
        pick(bad);wait("document.querySelector('#error').innerText.includes('时间行')")
        ok('损坏字幕整份拒绝',not p.input_value('#text'))
        sub=base/'ok.vtt';sub.write_text('WEBVTT\n\n00:00.000 --> 00:02.300\n<b>今天十点开会。</b>\n\n00:02.300 --> 00:05.000\n时间不要改。',encoding='utf-8-sig')
        pick(sub);wait("document.querySelector('#text').value.includes('不要')")
        ok('字幕导入和授权分离',p.input_value('#text')=='今天十点开会。\n时间不要改。' and not p.is_checked('[data-right=text]'))
        auth('text');hit('next');hit('next');hit('cloneVoice');ok('无授权不能配音','授权' in p.inner_text('#error'))
        # Exercise the same record IPC as a captured recording with local synthetic fixtures.
        for kind,fn,sec in [('voice','sample.wav',35),('avatar','avatar.mp4',62)]:
            import base64
            blob=base64.b64encode((root/'testdata'/fn).read_bytes()).decode('ascii')
            p.evaluate('''async ([kind,data,seconds])=>{const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));const media=await studio.record(kind,bytes,seconds);if(media.error)throw Error(media.error);place(kind,media)}''',[kind,blob,sec]);auth(kind)
            if kind=='voice':hit('go7');ok('单独声音授权拦截',p.inner_text('h1')=='声音与配音');hit('next')
        tagged=base/'移动后的个人预览.mp4'
        subprocess.run(['ffmpeg','-v','error','-nostdin','-n','-i',str(root/'testdata'/'avatar.mp4'),'-t','1.4','-c','copy','-metadata','comment=AI 对口型 · 仅个人非商业预览 · 不可发布',str(tagged)],check=True)
        rejected=p.evaluate("async data=>studio.record('avatar',Uint8Array.from(atob(data),c=>c.charCodeAt(0)),62)",base64.b64encode(tagged.read_bytes()).decode('ascii'))
        ok('移动后仍拒绝把个人试片当原录像','个人对口型' in rejected.get('error',''))
        srcs=[(f,sha(f)) for f in (base/'recordings').iterdir()];a=p.evaluate('studio.defaults()')
        ok('独立保存两份授权素材',len(a)==2 and len(list((base/'本人素材库').iterdir()))==2 and all(sha(f)==h for f,h in srcs))
        snap('肖像授权');close(p,b,proc)
        for f,_ in srcs:f.rename(f.with_suffix('.relocated'))
        # Add a pair of short synthetic videos to the isolated profile for playback and revocation tests.
        with sqlite3.connect(base/'studio.sqlite') as db:
            pr=json.loads(db.execute('SELECT body FROM workspace WHERE id=1').fetchone()[0])['projects'][0]
            for i in range(2):
                token='movie-test-'+str(i);asset=base/'个人预览'/token/'仅个人预览.mp4'
                asset.parent.mkdir(parents=True);shutil.copyfile(tagged,asset)
                stamp=float(subprocess.check_output(['node','-e',"console.log(require('fs').statSync(process.argv[1]).mtimeMs)",str(asset)]))
                db.execute('INSERT INTO media VALUES(?,?,?,?,?)',(token,'movie',str(asset),asset.stat().st_size,stamp))
                db.execute('INSERT INTO local_previews VALUES(?,?)',(token,json.dumps(dict(project=pr['id'],voice=pr['rights']['voice'],avatar=pr['rights']['avatar'],title='色块测试'+str(i),seconds=1.4))))
        start();ok('重启及原件移走后仍可播放',p.inner_text('h1')=='人物形象' and p.evaluate("document.querySelector('video').duration>60"))
        p.click('#shelf');wait("document.querySelector('#shelfFilm')?.duration>0")
        ok('试片列表和非商业提醒',p.locator('dialog .entry').count()==2 and '不可发布' in p.inner_text('dialog'))
        hit('watch-movie-test-0');wait("document.querySelector('#shelfFilm').currentTime>0");ok('切换并播放个人试片','movie-test-0' in p.locator('#shelfFilm').get_attribute('src'));hit('close')
        p.click('#new');hit('create');p.locator('#text').wait_for()
        new=state()['projects'][0];ok('新项目自动沿用双授权',all(new['rights'][k]['inherited'] and new[k]['token']==a[k]['media']['token'] for k in ('avatar','voice')))
        p.fill('#text','先看清楚，再按步骤操作。第一步打开相机。第二步检查画面，保持画面稳定，别让手指挡住镜头。');auth('text');hit('next');hit('rewrite');hit('usePair');hit('applyMeta');p.fill('#draft','先看清楚，再按步骤操作。');hit('next');snap('声音复用')
        ok('显示复用提示','沿用' in p.inner_text('.rightsBox'))
        ok('第 3 步默认语气参考一且保留旧读法',p.input_value('#voiceMode')=='natural' and p.locator('#voiceMode option').count()==3)
        p.select_option('#voiceMode','steady');close(p,b,proc);start()
        ok('切换语气并重启回读',p.input_value('#voiceMode')=='steady')
        p.select_option('#voiceMode','natural')
        hit('cloneVoice');p.locator('[data-a=stopJob]').wait_for();p.wait_for_timeout(420);hit('stopJob');wait("document.querySelector('#error').innerText.includes('已取消')")
        ok('取消本机克隆保留草稿',bool(state()['projects'][0]['drafts'][0]))
        if '--clone' in sys.argv:
            hit('cloneVoice');wait("!task",480000)
            ok('EXE克隆全链路真实模型',state()['projects'][0]['trials']['0']['cloned'] and p.locator('#reading').count())
            ok('配音记录与所选读法一致',state()['projects'][0]['trials']['0']['voiceMode']=='natural')
            hit('next');hit('next')
            def has(k):return p.locator('[data-a="'+k+'"]').count()==1
            ok('组合默认高清30帧',has('movie-lip') and has('movie-cloud5') and p.input_value('#lipGrid')=='256' and p.input_value('#lipFps')=='30')
            hit('route-local');ok('本地隐藏上传',not has('movie-cloud5') and not has('movie-cloudFull'))
            ok('默认长边 1920',p.input_value('#lipEdge')=='1920')
            ok('本地模式主进程拒绝云端','切换口型方案' in p.evaluate("studio.movie(p.id,'cloud5')")['error'])
            p.select_option('#lipEdge','7680');p.select_option('#lipGrid','96');p.select_option('#lipFps','25');p.select_option('#lipDevice','cpu')
            hit('route-cloud');ok('云端隐藏本地',has('movie-cloud5') and not has('movie-lip'))
            close(p,b,proc);start();ok('重启回读云端',has('movie-cloud5') and not has('movie-lip'))
            ok('云端短片按有效秒数估价',p.evaluate('document.querySelector("[data-a=movie-cloud5]").innerText.includes((Math.ceil(Math.min(5,p.trials[p.chosen].seconds))*.03).toFixed(2))'))
            ok('云端模式拒绝本机','切换口型方案' in p.evaluate("studio.movie(p.id,'lip')")['error'])
            hit('route-hybrid');ok('重启回读8K上限',p.input_value('#lipEdge')=='7680');ok('保留本地设置',[p.input_value('#lip'+k) for k in ['Grid','Fps','Device']]==['96','25','cpu'])
            p.select_option('#lipGrid','256');p.select_option('#lipFps','60');p.select_option('#lipDevice','auto');snap('组合方案')
            hit('movie-lip');wait("document.querySelector('#error').innerText.includes('正脸')",60000)
            ok('无脸视频不能生成口型',not p.locator('#lipFilm').count());hit('go3')
        else:
            hit('go2');hit('makeTrial');p.locator('#reading').wait_for(timeout=30000);hit('next')
        hit('next');snap('肖像复用');hit('next');p.fill('[data-cue="0"]','这是一句校对字幕。');hit('next');p.fill('#title','一条口播的练习');hit('next');snap('导出前')
        hit('movie-preview');wait("document.querySelector('#film')||document.querySelector('#error').innerText",60000)
        wait("document.querySelector('#film')?.duration>0 && document.querySelector('img.preview')?.naturalWidth>0")
        ok('可播放的成片与封面',p.evaluate("document.querySelector('#film').videoWidth===1080 && document.querySelector('#film').videoHeight===1920"));snap('竖屏视频')
        hit('movie-export');p.locator('[data-a=movie-open]').wait_for(timeout=30000)
        folder=Path(state()['projects'][0]['preview']['folder']);files=set(x.name for x in folder.iterdir());ok('发布包七项齐全',files==set('试片.mp4 封面.jpg 逐句字幕.srt 标题.txt 话题.txt 简介.txt 发布信息.txt'.split()))
        ok('保留字幕改字及标题', '校对字幕' in (folder/'逐句字幕.srt').read_text(encoding='utf-8-sig') and '一条口播' in (folder/'发布信息.txt').read_text(encoding='utf-8-sig'))
        original=sha(folder/'试片.mp4');hit('movie-open');wait('!task');hit('movie-platform');wait('!task');close(p,b,proc);start()
        ok('重启回读预览和发布包',p.locator('#film').count() and p.locator('[data-a=movie-open]').count());hit('landscape')
        ok('换方向停用旧预览',not p.locator('#film').count());hit('movie-preview');wait("document.querySelector('#film')?.videoWidth===1920",60000)
        ok('横屏试片',p.evaluate("document.querySelector('#film').videoHeight===1080"));snap('横屏视频')
        hit('movie-export');p.locator('[data-a=movie-open]').wait_for(timeout=30000);wide=Path(state()['projects'][0]['preview']['folder'])
        ok('再次导出不覆盖',wide!=folder and sha(folder/'试片.mp4')==original)
        p.click('#library');hit('open1');hit('go4');p.uncheck('[data-right=avatar]');p.click('#library');hit('open0')
        ok('原授权撤回联动当前项目',p.inner_text('h1')=='人物形象' and not p.is_checked('[data-right=avatar]'))
        ok('主进程阻止撤权后导出','肖像' in p.evaluate("studio.movie(p.id,'export')")['error'])
        ok('撤权不删除已存副本',len(list((base/'本人素材库').iterdir()))==2 and 'avatar' not in p.evaluate('studio.defaults()'))
        ok('撤权后关联的试片不再展示',p.evaluate('studio.shelf()')==[])
        ok('无界面异常',not errors)
        (out/'应用验收.json').write_text(json.dumps(dict(build=sys.argv[1],passed=checks,fixture=test,vertical=str(folder),wide=str(wide)),ensure_ascii=False,indent=2),encoding='utf8')
    except Exception:
        print('ERROR',errors,p.inner_text('body')[-450:]);snap('排错');raise
    finally:
        if proc.poll() is None:close(p,b,proc)
