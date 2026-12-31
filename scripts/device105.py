"""Compare actual ONNX providers using identical local inputs and no files as output."""
import sys, argparse
from voice_ab import gate
import lip_preview as lp
lp.load_runtime()
np=lp.np
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--personal',required=True,action='store_true')
parser.parse_args()
g=gate()
w,h,_=lp.picture_info(g['media']['avatar'])
r=lp.run(lp.tool('ffmpeg','-ss',10.25,*lp.media_input(g['media']['avatar']),'-frames:v',24,'-pix_fmt','bgr24','-f','rawvideo','pipe:1'))
tracker=lp.Tracker(w,h)
faces=np.stack([lp.prepare_face(im,tracker.locate(im,i))[0] for i,im in enumerate(np.frombuffer(r,'uint8').reshape(-1,h,w,3))])
pcm=lp.read_audio(g['waves'][1])[:24*640]
def infer(cpu):
    feats=lp.speech_vectors(pcm,24,cpu)
    model=lp.Model('talk',cpu)
    key=next(x.name for x in model.session.get_inputs() if x.name!='target')
    out=np.concatenate([model.infer({'target':faces[i:i+6],key:feats[i:i+6]}) for i in range(0,24,6)])
    print('GPU',model.gpu,out.shape)
    return out[:,:,54:90,20:76]
a=infer(True)
b=infer(False)
assert gate()==g
print('absolute difference 0-255 mean, p99, max',np.mean(abs(a-b))*255,np.percentile(abs(a-b)*255,99),np.max(abs(a-b))*255)