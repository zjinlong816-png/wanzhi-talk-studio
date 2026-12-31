"""Network-free fixtures. These tests make no claim of live subtitle availability."""
import sys,unittest,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'app'))
from public_captions import extract,Unavailable,check,allowed_address
from read_aloud import split
link='https://v.douyin.com/abc/'
def html(body):
    return lambda *_:(200,'text/html',body)
def structured(t):
    return '<script type="application/ld+json">'+json.dumps({'@type':'VideoObject','transcript':t})+'</script>'
class Tests(unittest.TestCase):
    def test_platforms(self):
        for u,p in [(link,'抖音'),('https://xhslink.com/x','小红书'),('https://v.kuaishou.com/x','快手')]:
            self.assertEqual('文章',extract(u,p,html(structured('文章')))['text'])
    def test_title_only(self):
        with self.assertRaises(Unavailable):extract(link,'抖音',html('<title>这是标题</title><h1>热门视频</h1>'))
    def test_login(self):
        with self.assertRaisesRegex(Unavailable,'验证'):extract(link,'抖音',html('请先登录'))
    def test_offsite(self):
        with self.assertRaises(Unavailable):extract(link,'抖音',lambda *_:(302,'https://www.douyin.com.fake.example/',''))
    def test_redirect_loop(self):
        with self.assertRaises(Unavailable):extract(link,'抖音',lambda *_:(302,'/again',''))
    def test_wrong_protocol(self):
        for u in ['http://v.douyin.com','https://v.douyin.com:444/','https://n@v.douyin.com/','https://xhslink.com/x']:
            with self.assertRaises(Unavailable):check(u,'抖音')
    def test_private(self):
        for addr in ['127.0.0.1','10.0.0.1','::1','169.254.169.254']:self.assertFalse(allowed_address(addr))
    def test_track(self):
        def fake(u,p):
            if u==link:return html('<video><track kind="subtitles" src="/a.vtt" srclang="zh"></video>')()
            self.assertEqual(u,'https://v.douyin.com/a.vtt')
            return 200,'text/vtt','WEBVTT\n\n00:01.000 --> 00:04.220\n<b>请保留</b>\n\n2\n00:00:04,300 --> 00:00:05,000\n10:30'
        self.assertEqual(extract(link,'抖音',fake)['text'],'请保留\n10:30')
    def test_ambiguity(self):
        with self.assertRaises(Unavailable):extract(link,'抖音',html(structured('测试稿')+structured('其他稿')))
    def test_number(self):
        self.assertEqual(split('先看10:30。再看1,200.50元！'),['先看10:30。','再看1,200.50元！'])
    def test_limit(self):
        with self.assertRaises(Unavailable):extract(link,'抖音',html(structured('测'*6001)))
if __name__=='__main__':unittest.main(verbosity=2)

