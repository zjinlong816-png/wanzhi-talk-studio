"""Synthetic tests for signal handling, timing and privacy gates."""
import sys,unittest,tempfile
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'app'))
import prosody as q
import lip_preview as lp
import local_voice as lv
from read_aloud import split
lp.load_runtime()
np=q.np
def tone(t,hz=220):
    return (.3*np.sin(np.arange(int(t*q.RATE))*2*np.pi*hz/q.RATE)).astype('f')
class Quality(unittest.TestCase):
    def test_select_whole_phrase(self):
        x=np.r_[tone(1,0),tone(5),tone(.65,0),tone(6),tone(1,0)]
        options=q.references(x)
        self.assertEqual(len(options),2)
        for a,b in options:
            self.assertLess(float(abs(x[a:b][:900]).max()),.0001)
            self.assertLess(float(abs(x[a:b][-900:]).max()),.0001)
    def test_no_voice(self):
        with self.assertRaises(ValueError):q.references(tone(5,0))
    def test_ambiguous_prompt_fallback(self):
        with tempfile.TemporaryDirectory(dir=ROOT/'testdata') as temp:
            folder=Path(temp)
            with patch.object(q,'recognize',side_effect=['今天我们一起学习拍摄。','明天再学习拍摄。']):
                self.assertEqual(q.reference_text(tone(8),0,4*q.RATE,folder/'test.wav',folder),'')
    def test_no_asr(self):
        with patch.object(q,'recognize',side_effect=OSError('synthetic')):
            self.assertEqual(q.reference_text(tone(8),0,4*q.RATE,None,None),'')
    def test_guard(self):
        with self.assertRaises(ValueError):lv.clone({'authorized':False},None)
        self.assertFalse(q.use_prompt('这是很长很长的一句讲话。','好。'))
        self.assertFalse(q.use_prompt('今天一起学习口播。','Some English words'))
        self.assertTrue(q.use_prompt('这是一段本机生成的声音。','怎么保留自然停顿？'))
    def test_number(self):
        self.assertEqual(split('先看10:30，再算12.50元。真的？'),['先看10:30，再算12.50元。','真的？'])
    def test_pauses_and_timeline(self):
        lines=['你听清了吗？”','现在，','继续。']
        self.assertGreater(q.gap_ms(lines[0]),q.gap_ms(lines[1]))
        x=np.r_[tone(.42,0),tone(.8),tone(.56,0)]
        pcm,cues=q.compose([x]*3,lines,q.RATE)
        self.assertEqual(cues[0]['startMs'],0)
        self.assertEqual(cues[-1]['endMs'],round(len(pcm)/16))
        self.assertEqual([x['startMs'] for x in cues[1:]],[x['endMs'] for x in cues[:-1]])
        pauses=[round((b-a)/16) for a,b in q.runs(abs(pcm)<.00001) if b-a>160]
        self.assertEqual(pauses,[80,340,135,130])
        self.assertEqual(np.count_nonzero(pcm),3*np.count_nonzero(x))
    def test_overwrite(self):
        with tempfile.TemporaryDirectory(dir=ROOT/'testdata') as temp:
            path=Path(temp)/'test.wav'
            q.save_wav(path,tone(.2))
            with self.assertRaises(FileExistsError):q.save_wav(path,tone(.5))
    def test_quiet_frame_guard(self):
        self.assertEqual(lp.quiet_frames(np.r_[tone(.08),tone(.16,0),tone(.08)],8).tolist(),[False,False,False,True,True,False,False,False])
    def test_smoothing_no_offset(self):
        center=np.full((3,96,96),.5,dtype='f')
        for quiet in [True,False]:
            out=lp.smooth_patch(center-.1,center,center+.1,quiet)
            self.assertEqual(out.dtype,center.dtype)
            np.testing.assert_allclose(out,center)
        self.assertLess(lp.smooth_patch(center,center+.1,center,True).mean(),lp.smooth_patch(center,center+.1,center,False).mean())
    def test_follow_motion(self):
        # A known step in head motion should not be mistaken for detector noise.
        a=np.random.default_rng(42).integers(0,255,(240,240),dtype='uint8')
        tracker=lp.Tracker(240,240)
        tracker.last_gray=a
        tracker.previous=np.array([40,20,160,185,75,90,151,90,110,120,88,164,132,164],dtype='f')
        pred=tracker.predict(np.roll(a,3,axis=1))
        self.assertAlmostEqual(float(pred[8]-tracker.previous[8]),3,delta=.45)
    def test_time_limit(self):
        with self.assertRaises(ValueError):q.compose([tone(1)]*260,['测试。']*260,q.RATE)
if __name__=='__main__':unittest.main(verbosity=2)