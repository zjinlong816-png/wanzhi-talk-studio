from pathlib import Path
import sys,os,re,json
from urllib.parse import urlsplit
from public_captions import check,Unavailable,allowed_address
import socket

def public_video(url,dest):
    from playwright.sync_api import sync_playwright
    check(url,'抖音')
    os.environ['TEMP']=os.environ['TMP']=str(dest.parent)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='msedge',headless=True,downloads_path=str(dest.parent))
        try:
            page=browser.new_page(**pw.devices['Pixel 5'],accept_downloads=False,service_workers='block')
            def guard(route):
                req=route.request
                try:
                    if req.is_navigation_request() and req.frame==page.main_frame:check(req.url,'抖音')
                    u=urlsplit(req.url)
                    if u.scheme!='https' or u.port not in (443,None) or not u.hostname or not all(allowed_address(a[4][0]) for a in socket.getaddrinfo(u.hostname,443,type=socket.SOCK_STREAM)):
                        return route.abort()
                except Exception:return route.abort()
                return route.continue_()
            page.route('**/*',guard)
            page.goto(url,wait_until='domcontentloaded',timeout=30000)
            v=page.locator('video')
            v.wait_for(timeout=12000)
            final=check(page.url,'抖音')
            if not re.fullmatch(r'/(?:share/)?video/\d+/?',final.path) or v.count()!=1:raise Unavailable('未定位到单条公开视频。')
            if re.search('请先登录|登录后查看|安全验证|验证码',page.locator('body').inner_text()):raise Unavailable('平台要求登录或验证，已停止读取。')
            src=v.evaluate('v=>v.currentSrc||v.src')
            check(src,'抖音')
            for _ in range(5):
                host=urlsplit(src)
                if host.scheme!='https' or host.username or host.port not in (443,None) or not host.hostname or not host.hostname.endswith(('.douyin.com','.iesdouyin.com','.douyinvod.com','.zjcdn.com','.bytecdn.cn','.douyinpic.com')):raise Unavailable('非平台公开播放地址。')
                if not all(allowed_address(a[4][0]) for a in socket.getaddrinfo(host.hostname,443,type=socket.SOCK_STREAM)):raise Unavailable('地址不在公开范围。')
                response=page.request.get(src,timeout=45000,max_redirects=0,headers={'Range':'bytes=0-'})
                if response.status not in (301,302,303,307,308):break
                src=response.headers.get('location','')
            if response.status not in (200,206) or response.headers.get('content-type','').split(';')[0]!='video/mp4':raise Unavailable('未取得可读的公开原片。')
            size=int(response.headers.get('content-length','0'))
            if not 0<size<=150*1024*1024:raise Unavailable('公开原片大小未知或超过 150 MB。')
            if response.status==206 and response.headers.get('content-range')!=f'bytes 0-{size-1}/{size}':raise Unavailable('平台仅提供了部分画面。')
            data=response.body()
            if len(data)!=size or data[4:8]!=b'ftyp':raise Unavailable('公开原片未完整读取。')
            with dest.open('xb') as f:f.write(data)
        finally:browser.close()

if __name__=='__main__':
    try:
        public_video(json.load(sys.stdin)['url'],Path(sys.argv[1]))
        print(json.dumps({'ok':True}))
    except Unavailable as e:print(json.dumps({'error':str(e)}))
    except Exception:print(json.dumps({'error':'未能完整读取公开分享视频。'}))
