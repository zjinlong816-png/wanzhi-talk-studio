"""Choose a sharp, single frontal frame locally. Never send a frame to any service."""
import argparse, sys
from pathlib import Path
import lip_preview as lp

def select(video,output):
    lp.load_runtime()
    w,h,_=lp.picture_info(video)
    tracker=lp.Tracker(w,h)
    cv,np=lp.cv2,lp.np
    best=None
    with lp.pipe(lp.tool('ffmpeg','-nostdin',*lp.media_input(video),'-t','38','-an','-vf','fps=3','-pix_fmt','bgr24','-f','rawvideo','pipe:1')) as reader:
        for i in range(114):
            data=reader.read(w*h*3)
            if not data:break
            frame=np.frombuffer(data,np.uint8).reshape(h,w,3)
            tracker.previous=None
            try:x,y,fw,fh,lx,ly,rx,ry,nx,ny,ax,ay,bx,by=tracker.locate(frame,i)
            except lp.PreviewError:continue
            if x<0 or y<0 or x+fw>w or y+fh>h:continue
            face=frame[int(y):int(y+fh),int(x):int(x+fw)]
            yaw=abs(nx-(lx+rx)/2)/fw
            roll=abs(ry-ly)/fw
            if yaw>.12 or roll>.09:continue
            sharp=cv.Laplacian(cv.cvtColor(face,cv.COLOR_BGR2GRAY),cv.CV_32F).var()
            score=float(np.log1p(sharp)-6*yaw-5*roll)
            if best is None or score>best[0]:best=(score,frame,i)
    if not best:raise ValueError('没有清楚的单人正脸')
    ok,encoded=cv.imencode('.jpg',best[1],[cv.IMWRITE_JPEG_QUALITY,96])
    if not ok:raise ValueError()
    with output.open('xb') as f:f.write(encoded)
    print(round(best[2]/3,3))

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('video',type=Path)
    p.add_argument('output',type=Path)
    args=p.parse_args()
    select(args.video,args.output)