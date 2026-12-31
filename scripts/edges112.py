import sys,importlib.util
from pathlib import Path
root=Path(__file__).resolve().parents[1]
def load(file):
 spec=importlib.util.spec_from_file_location('lip',file)
 lp=importlib.util.module_from_spec(spec)
 spec.loader.exec_module(lp)
 lp.load_runtime()
 lp.GRID=256
 return lp
def measure(lp):
 np=lp.np
 a=np.full((3,256,256),.25,'f')
 b=a.copy(); b[:,175:195,125:145]=.85
 moving=lp.smooth_patch(a,b,b,False)
 frame=np.full((256,256,3),64,'uint8')
 lp.blend(frame,b,(np.eye(2,3),128,177,256,256))
 return [round(float(abs(moving[:,175:195,125:145]-.85).mean()*255),3),int(frame.max())-217,64-int(frame.min())]
old=measure(load(root/'release/V1.11-final/resources/app/lip_preview.py'))
new=measure(load(root/'release/V1.12-final/resources/app/lip_preview.py'))
print('Synthetic moving edge: temporal error, bright halo, dark halo (0-255)',old,new)
assert all(x>y for x,y in zip(old,new))
