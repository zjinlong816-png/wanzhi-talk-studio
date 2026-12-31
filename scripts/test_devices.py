from view import *
with sync_playwright() as pw:
    p,b,proc=launch(pw,['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
    def hit(a):
        p.locator('[data-a="'+a+'"]').click()
    try:
        try:
            hit('create');hit('go3');hit('rec-voice')
            p.locator('#seconds').wait_for()
            p.wait_for_timeout(30500)
            hit('stop')
            p.locator('[data-right="voice"]').wait_for(timeout=9000)
            print('PASS fake audio 30s',flush=True)
            hit('go4');hit('rec-avatar')
            p.locator('#seconds').wait_for()
            p.wait_for_timeout(61000)
            hit('stop')
            p.locator('[data-right="avatar"]').wait_for(timeout=10000)
            print('PASS fake video 61s',flush=True)
            p.wait_for_timeout(1200)
            print(p.inner_text('main'))
            assert p.evaluate("document.querySelector('video').videoWidth>0")
            (root/'evidence'/'模拟设备.txt').write_text('通过。使用 Chromium 虚拟设备，未访问真人摄像头及麦克风。录音 30.5 秒、录像 61 秒，均保存为 WebM 并显示授权选项，视频解码后宽度大于零。'+test,encoding='utf-8')
        except:
            print(p.inner_text('main'))
            if p.locator('[data-a=cancel]').count():hit('cancel')
            raise
    finally:
        close(p,b,proc)
