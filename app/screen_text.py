"""Read visible subtitle lines locally. Time boundaries are sampled estimates."""
from pathlib import Path
import sys,json,re,cv2,numpy as np,subprocess
from difflib import SequenceMatcher
base=Path(__file__).resolve().parent
sys.path.insert(0,str((base if (base/'models/ocr108').exists() else base.parent)/'models/ocr108'))
from rapidocr_onnxruntime import RapidOCR

def line(frame,ocr):
    h,w=frame.shape[:2]
    items,_=ocr(frame,use_cls=False)
    found=[]
    for box,text,score in items or []:
        x,y=np.mean(box,axis=0)
        height=np.ptp(np.array(box)[:,1])
        if score<.68 or abs(x/w-.5)>.29 or height<h*.042 or re.search(r'AI生成|音号|号[:：]\s*\d{6,}|^抖音$|@',text,re.I):continue
        if not re.search(r'[\w]',text):continue
        found.append((height*score*(1-abs(x/w-.5)),y,text,score,height,x))
    if not found:return '',0
    # A tall box on the first row must not exclude the third line. Measure
    # interline spacing between neighbours, keeping one common text column.
    found.sort(key=lambda f:f[1])
    best=max(found,key=lambda f:f[0])
    anchor=found.index(best)
    rows=[best]
    for step in (-1,1):
        prev=best
        for i in range(anchor+step,len(found) if step>0 else -1,step):
            f=found[i]
            gap=abs(f[1]-prev[1])/max(prev[4],f[4])
            if gap>1.65:break
            if gap<.55 or abs(f[5]-best[5])>w*.16:continue
            if min(f[4],best[4])<.65*max(f[4],best[4]):continue
            rows.append(f)
            prev=f
    return ''.join(f[2] for f in sorted(rows,key=lambda x:x[1])),float(np.mean([f[3] for f in rows]))

def extract(file,duration,full=False):
    ocr=RapidOCR(intra_op_num_threads=4,inter_op_num_threads=1,det_limit_side_len=640,det_limit_type='max')
    cap=cv2.VideoCapture(file,cv2.CAP_FFMPEG)
    if not cap.isOpened():raise ValueError('video')
    fps=cap.get(cv2.CAP_PROP_FPS) or 25
    out=[];i=0;at=0;last=0
    while at<duration and cap.grab():
        i+=1
        if (i-1)/fps+.001<at/1000:continue
        good,img=cap.retrieve()
        if not good:raise ValueError('frame')
        h,w=img.shape[:2]
        if not full:img=img[int(h*.46):int(h*.97)]
        if w>1000:img=cv2.resize(img,(1000,round(img.shape[0]*1000/w)),interpolation=cv2.INTER_AREA)
        s,conf=line(img,ocr)
        end=min(at+400,duration)
        if duration-at<=3000 and re.match(r"^抖音搜索",s):s=""
        if s:
            if out and at-out[-1]['endMs']<=800 and SequenceMatcher(None,s,out[-1]['text']).ratio()>=.88:
                out[-1]['endMs']=end
                if conf>last:out[-1]['text']=s;last=conf
            else:
                out.append(dict(startMs=at,endMs=end,text=s));last=conf
        at=end
    cap.release()
    if duration-at>800:raise ValueError('incomplete')
    return out
if __name__=='__main__':
    print(json.dumps(extract(sys.argv[1],int(sys.argv[2]),'--full' in sys.argv)))
