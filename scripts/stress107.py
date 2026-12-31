"""Offline DirectML stress, synthetic input only. No clocks or system settings changed."""
from pathlib import Path
import sys,time,json,tempfile,subprocess,contextlib,io
from unittest.mock import patch
from lip_test import lip,marker,np,ROOT
folder=Path(tempfile.mkdtemp(dir=ROOT/'testdata',prefix='stress107-'))
lip.check_hd();lip.GRID=256;lip.FPS=60;lip.BATCH=1
model=lip.Model('hd',False)
assert model.gpu
feed={x.name:np.random.default_rng(7).random(x.shape,dtype='f') for x in model.session.get_inputs()}
print('DirectML',[(k,v.shape) for k,v in feed.items()],flush=True)
model.infer(feed);t=time.perf_counter()
for i in range(360):
    result=model.infer(feed)
    assert result.shape==(1,3,256,256) and np.isfinite(result).all() and model.gpu
print('360 GPU forwards fps',360/(time.perf_counter()-t),flush=True)
del model
wav=folder/'test.wav';lip.run(lip.tool('ffmpeg','-n','-f','lavfi','-i','sine=frequency=420:sample_rate=24000:duration=1',wav))
for w in [1920,3840,7680]:
    h=w*9//16;source=folder/f'{w}.mp4';dest=folder/f'out{w}.mp4'
    lip.run(lip.tool('ffmpeg','-n','-f','lavfi','-i',f'color=teal:s={w}x{h}:r=5:d=2','-threads',4,'-preset','ultrafast','-c:v','libx264',source))
    def mock(tracker,frame,i):
        pts=marker(tracker,frame,i)*(h/200);pts[::2]+=w/4;pts[2]=96*h/200;return pts
    t=time.perf_counter()
    with patch.object(lip.Tracker,'locate',mock),contextlib.redirect_stdout(io.StringIO()):
        r=lip.render(source,wav,dest)
    print(json.dumps(r),round(time.perf_counter()-t,2),flush=True)
    assert r['device']=='DirectML' and r['frames']==60
    subprocess.run(lip.tool('ffmpeg','-xerror','-i',dest,'-f','null','-'),check=True)
