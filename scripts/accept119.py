from pathlib import Path
import json, os, shutil, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright

exe=Path(sys.argv[1]).resolve()
out=Path(sys.argv[2]).resolve()
if out.exists():shutil.rmtree(out)
data=out/'data';config=out/'config';evidence=out/'evidence'
data.mkdir(parents=True);config.mkdir(parents=True);evidence.mkdir(parents=True)
env=dict(os.environ,TALK_DATA_ROOT=str(data),TALK_CONFIG_ROOT=str(config),TEMP=str(out),TMP=str(out))
proc=subprocess.Popen([str(exe),'--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--lang=zh-CN'],
                      cwd=exe.parent,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
port_file=data/'profile'/'DevToolsActivePort'
for _ in range(150):
    if port_file.exists():break
    if proc.poll() is not None:raise RuntimeError('installed app exited early')
    time.sleep(.1)
if not port_file.exists():raise RuntimeError('remote debugging port was not created')
port=port_file.read_text(encoding='utf8').splitlines()[0]
for _ in range(40):
    try:urllib.request.urlopen(f'http://127.0.0.1:{port}/json/version',timeout=.3);break
    except Exception:time.sleep(.1)
errors=[]
with sync_playwright() as pw:
    browser=pw.chromium.connect_over_cdp(f'http://127.0.0.1:{port}',timeout=8000)
    page=browser.contexts[0].pages[0]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.wait_for_load_state('domcontentloaded')
    page.wait_for_timeout(800)
    body=page.locator('body').inner_text()
    assert '开始一条新口播' in body and 'V1.19' in body
    page.locator('[data-a="runtimeSettings"]').click()
    page.wait_for_selector('#runtimePanel')
    assert '云端原视频对口型认证' in page.locator('#runtimePanel').inner_text()
    fake_root=str(out/'optional-model')
    page.locator('#rtVoiceRoot').fill(fake_root)
    page.locator('[data-a="saveRuntime"]').click()
    page.wait_for_function("document.querySelector('#runtimeStatus').textContent.includes('已保存')")
    secret='test-only-key-1234567890abcdef'
    page.locator('#viduKey').fill(secret)
    page.locator('[data-a="saveViduKey"]').click()
    page.wait_for_function("document.querySelector('#cloudKeyStatus').textContent.includes('已加密保存')")
    page.screenshot(path=str(evidence/'接口与组件.png'))
    page.locator('[data-a="close"]').click()
    page.wait_for_timeout(250)
    browser.close()
proc.wait(10)
if proc.poll() is None:proc.terminate();proc.wait(5)
assert not errors,errors
assert (data/'studio.sqlite').exists()
runtime_config=json.loads((config/'runtime.json').read_text(encoding='utf8'))
assert runtime_config.get('localVoiceRoot')==fake_root
assert secret not in (config/'runtime.json').read_text(encoding='utf8')
database=b''.join(path.read_bytes() for path in data.glob('studio.sqlite*'))
assert secret.encode() not in database,'cloud key leaked as plaintext'
print(json.dumps({'ok':True,'exe':str(exe),'evidence':str(evidence),'config':runtime_config},ensure_ascii=False))
