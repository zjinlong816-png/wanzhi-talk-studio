"""Read explicit public transcript fields or HTML5 subtitle tracks. No device cookies, credentials, scripts or private APIs."""
import json,re,socket,ssl,http.client,sys,ipaddress,html
from html.parser import HTMLParser
from urllib.parse import urljoin,urlsplit,quote
HOSTS={
    '抖音':{'douyin.com','www.douyin.com','v.douyin.com','iesdouyin.com','www.iesdouyin.com','m.douyin.com'},
    '快手':{'kuaishou.com','www.kuaishou.com','v.kuaishou.com','m.kuaishou.com','www.gifshow.com','gifshow.com'},
    '小红书':{'xiaohongshu.com','www.xiaohongshu.com','xhslink.com','www.xhslink.com','m.xiaohongshu.com'}
}
class Unavailable(Exception):pass
def check(url,platform):
    if not isinstance(url,str) or len(url)>4096 or re.search(r'[\x00-\x20\\]',url):raise Unavailable('链接格式不正确。')
    try:
        u=urlsplit(url)
        if u.scheme!='https' or u.hostname not in HOSTS.get(platform,()) or u.username is not None or u.password is not None or u.port not in (443,None):
            raise Unavailable('链接或跳转地址超出当前平台的公开 HTTPS 范围。')
        return u
    except ValueError:raise Unavailable('链接地址无效。')
def allowed_address(ip):
    # Local DNS can use the 198.18/15 virtual mapping. Only the exact validated
    # HTTPS hosts above can reach this branch; TLS still verifies that host.
    addr=ipaddress.ip_address(ip)
    return (addr.is_global and not addr.is_multicast) or addr in ipaddress.ip_network("198.18.0.0/15")
def fetch(url,platform):
    u=check(url,platform)
    addresses=socket.getaddrinfo(u.hostname,443,type=socket.SOCK_STREAM)
    if not addresses or any(not allowed_address(a[4][0]) for a in addresses):
        raise Unavailable('无法确认这是公开站点。')
    family,kind,proto,_,addr=addresses[0]
    ctx=ssl.create_default_context()
    conn=http.client.HTTPSConnection(u.hostname,443,timeout=5,context=ctx)
    try:
        with socket.socket(family,kind,proto) as sock:
            sock.settimeout(5)
            sock.connect(addr)
            conn.sock=ctx.wrap_socket(sock,server_hostname=u.hostname)
            target=quote(u.path or '/',safe='/%:@!$&()*+,;=-._~')+('?'+quote(u.query,safe='/%:@!$&()*+,;=-._~?') if u.query else '')
            conn.request('GET',target,headers={'User-Agent':'WanzhiTalkStudio/1.03','Accept':'text/html,text/vtt,application/ld+json,application/json,text/plain','Accept-Encoding':'identity'})
            r=conn.getresponse()
            if r.status in (301,302,303,307,308):return r.status,r.getheader('Location',''),''
            if r.status in (401,403,429):raise Unavailable('平台要求登录、验证或限制访问，已停止读取。')
            if r.status!=200:raise Unavailable('分享页无法访问（HTTP %d）。'%r.status)
            mime=r.headers.get_content_type()
            if mime not in ('text/html','text/vtt','text/plain','application/json','application/ld+json','application/x-subrip'):
                raise Unavailable('页面没有可直接读取的字幕。')
            body=r.read(3_000_001)
            if len(body)>3_000_000:raise Unavailable('页面或字幕过大，已停止读取。')
            return 200,mime,body.decode('utf-8-sig',errors='replace')
    finally:conn.close()
def read(url,platform,request):
    for _ in range(5):
        check(url,platform)
        status,mime,body=request(url,platform)
        if status==200:return url,mime,body
        if not mime:break
        url=urljoin(url,mime)
    raise Unavailable('分享页多次跳转，请重新复制视频链接。')
class Page(HTMLParser):
    def __init__(self):
        super().__init__();self.collect=False;self.obj=[];self.tracks=[];self.videos=0;self.in_video=False
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=='video':self.videos+=1;self.in_video=True
        if tag=='script' and (a.get('type') or '').lower().split(';')[0]=='application/ld+json':
            self.collect=True;self.obj.append('')
        if tag=='track' and self.in_video and a.get('kind') in ('captions','subtitles') and a.get('src'):
            self.tracks.append(((a.get('srclang') or '').lower().startswith('zh'),a['src']))
    def handle_data(self,s):
        if self.collect:self.obj[-1]+=s
    def handle_endtag(self,tag):
        if tag=='script':self.collect=False
        if tag=='video':self.in_video=False
def transcripts(obj):
    if isinstance(obj,list):
        for item in obj:yield from transcripts(item)
    elif isinstance(obj,dict):
        t=obj.get('@type',[])
        if isinstance(t,str):t=[t]
        if isinstance(t,list) and any(x in t for x in ('VideoObject','https://schema.org/VideoObject')):
            s=obj.get('transcript')
            if isinstance(s,str) and s.strip():yield s.strip()
        for k in ('@graph','mainEntity','video'):yield from transcripts(obj.get(k))
def cues(s):
    out=[]
    for block in re.split(r'\n[ \t]*\n',s.replace('\r','')):
        lines=block.strip().split('\n')
        for i,line in enumerate(lines[:2]):
            if re.fullmatch(r'(?:\d{2,}:)?\d\d:\d\d[.,]\d{3}\s+-->\s+(?:\d{2,}:)?\d\d:\d\d[.,]\d{3}(?:\s+.*)?',line.strip()):
                val=html.unescape(re.sub(r'<[^>]{1,120}>','',' '.join(lines[i+1:]))).strip()
                if val and (not out or val!=out[-1]):out.append(val)
                break
    return '\n'.join(out)
def extract(url,platform,request=fetch):
    final,mime,body=read(url,platform,request)
    page=Page()
    if mime in ('application/json','application/ld+json'):page.obj=[body]
    elif mime=='text/html':page.feed(body)
    else:raise Unavailable('分享链接没有返回视频页面。')
    values=set()
    for item in page.obj:
        try:values.update(transcripts(json.loads(item)))
        except ValueError:continue
    if len(values)>1 or page.videos>1:raise Unavailable('页面包含多条视频，无法确认目标。请换单条视频链接。')
    if values:text=next(iter(values));source='网页公开逐字稿'
    elif page.tracks:
        track=max(page.tracks,key=lambda x:x[0])[1]
        _,_,data=read(urljoin(final,track),platform,request)
        text=cues(data);source='网页公开字幕'
    elif re.search('验证码|安全验证|请先登录|登录后查看|captcha',body,re.I):
        raise Unavailable('页面提示登录或验证，已停止读取。')
    else:raise Unavailable('分享页未提供可直接读取的公开逐字稿或字幕。')
    if not text.strip():raise Unavailable('公开字幕是空的或格式不支持。')
    if len(text)>6000:raise Unavailable('字幕超过 6000 字，请截取片段。')
    return {'ok':True,'text':text,'source':source}
if __name__=='__main__':
    try:
        data=json.load(sys.stdin)
        if data.get('authorized') is not True:raise Unavailable('未确认链接使用权。')
        res=extract(data['url'],data['platform'])
    except Unavailable as e:res={'ok':False,'message':str(e)}
    except (TimeoutError,socket.timeout):res={'ok':False,'message':'平台响应超时。'}
    except Exception:res={'ok':False,'message':'连接失败或分享页面格式不支持。'}
    print(json.dumps(res))
